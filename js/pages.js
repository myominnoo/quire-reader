// Shows a PDF's pages as they were designed: one or two at a time, fitted to the window or zoomed in.
// Offers the same methods and events as Reader, so notes, Ask AI and the slider work the same way on both.
import { el } from './dom.js';
import { COLORS, sentences } from './reader.js';
import { textLayer, tidy } from './pdf.js';
import { calm, GLIDE } from '../lib/shared-ui/js/index.js';
import { Fold, sheet } from './turn.js';
import { Roll } from './roll.js';
const wait = ms => new Promise(ok => setTimeout(ok, ms)), between = (a, x, b) => Math.max(a, Math.min(b, x));
export const ZOOM = 5;

export class Pages extends EventTarget {
  constructor(stage) {
    super();
    Object.assign(this, {
      stage,
      doc: document,
      job: 0,
      index: 0,
      page: 0,
      pages: 1,
      cols: 1,
      leaves: [],
      kept: new Map(),
      counted: true,
      count: { toc: [] }
    });
    this.box = el('div', '');
    this.box.id = 'pages';
    this.box.hidden = true;
    stage.append(this.box);
    new ResizeObserver(() => {
      clearTimeout(this.rt);
      this.rt = setTimeout(() => this.relayout(), 120);
    }).observe(stage);
    this.bind();
  }
  emit(name, detail) { return this.dispatchEvent(new CustomEvent(name, { detail, cancelable: true })); }
  async open(book, settings, pos) {
    this.clear();
    this.book = book;
    this.settings = settings;
    this.box.hidden = false;
    this.stage.classList.add('fixed');
    await this.show(pos?.i || 0, pos || {});
  }
  // Frees the drawn pages once they are out of sight.
  clear() {
    this.finish();
    this.roll?.close();
    this.roll = null;
    this.job++;
    clearTimeout(this.pre);
    this.kept.forEach(l => l.drop());
    this.kept.clear();
    this.leaves = [];
    this.spread = this.flow = null;
    this.goal = null;
    this.box.replaceChildren();
    CSS.highlights?.clear();
  }
  retire() {
    this.clear();
    this.shown = null;
    this.box.hidden = true;
    this.stage.classList.remove('fixed');
  }

  /* Which pages are side by side. With two, the first page stands alone, as a cover does. */
  get last() { return this.roll ? this.pair(this.index).at(-1) : this.leaves.at(-1)?.i ?? this.index; }
  pair(i) {
    i = between(0, i, this.book.total - 1);
    if (this.cols === 1 || !i) return [i];
    const a = i % 2 ? i : i - 1;
    return [a, a + 1].filter(n => n < this.book.total);
  }
  room() {
    const c = getComputedStyle(this.box), n = k => parseFloat(c['padding' + k]);
    return { w: this.box.clientWidth - n('Left') - n('Right'), h: this.box.clientHeight - n('Top') - n('Bottom') };
  }
  scale(leaves) {
    const { w, h } = this.room(), gap = 2 * (leaves.length - 1), wide = (w - gap) / leaves.reduce((n, l) => n + l.w, 0);
    return Math.max(
      .05,
      this.settings.fit === 'width' ? wide : Math.min(wide, h / Math.max(...leaves.map(l => l.h)))
    ) * (this.settings.zoom || 1);
  }

  /* One page: the picture, the words over it, and its links. */
  leaf(i) {
    if (!this.kept.has(i)) {
      const made = this.make(i, this.book);
      this.kept.set(i, Object.assign(made, { drop: () => made.then(l => l.drop(), () => {}) }));
      made.then(l => { made.got = l; }, () => this.kept.delete(i));
    }
    return this.kept.get(i);
  }
  async make(i, book) {
    const { page, content, text, blocks } = await book.sheet(i), base = page.getViewport({ scale: 1 });
    const box = el('div', 'leaf'), words = el('div', 'words'), end = el('div', 'end');
    box.dataset.i = i;
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', `Page ${book.pageName(i)}`);
    const layer = textLayer({ textContentSource: content, container: words, viewport: base });
    await layer.render();
    // Line breaks count as one character, so places in the page's text and on the screen agree.
    words.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
    words.append(end);
    if (book.lang || content.lang) words.lang = book.lang || content.lang;
    box.append(words);
    for (const a of await book.links(page).catch(() => [])) {
      const [x1, y1] = base.convertToViewportPoint(a.rect[0], a.rect[1]),
        [x2, y2] = base.convertToViewportPoint(a.rect[2], a.rect[3]),
        b = el('button', 'jump');
      b.setAttribute('aria-label', a.url ? `Link to ${a.url}` : 'Link in this book');
      if (a.url) b.title = a.url;
      Object.assign(b.style, {
        left: Math.min(x1, x2) / base.width * 100 + '%',
        top: Math.min(y1, y2) / base.height * 100 + '%',
        width: Math.abs(x2 - x1) / base.width * 100 + '%',
        height: Math.abs(y2 - y1) / base.height * 100 + '%'
      });
      b.onclick = e => {
        e.stopPropagation();
        this.follow(a);
      };
      box.append(b);
    }
    const l = {
      i,
      box,
      words,
      text,
      blocks,
      w: base.width,
      h: base.height,
      lang: words.lang,
      drawn: 0,
      size(scale) {
        Object.assign(
          box.style,
          { width: Math.round(base.width * scale) + 'px', height: Math.round(base.height * scale) + 'px' }
        );
        box.style.setProperty('--total-scale-factor', scale);
      },
      // Draws the page. While a new size is drawn, the old picture stays, stretched to fit.
      draw(scale) {
        const sharp = scale * Math.min(
          devicePixelRatio || 1,
          Math.sqrt(16e6 / (base.width * base.height * scale * scale))
        );
        if (Math.abs(l.drawn - sharp) < 1e-4) return l.done;
        l.task?.cancel();
        l.drawn = sharp;
        const viewport = page.getViewport({ scale: sharp }),
          canvas = Object.assign(
            document.createElement('canvas'),
            { width: Math.round(viewport.width), height: Math.round(viewport.height) }
          ),
          old = l.canvas;
        const task = l.task = page.render({ canvas, viewport });
        const put = () => {
          if (l.canvas && l.canvas !== canvas) {
            l.canvas.replaceWith(canvas);
            l.canvas.width = 0;
          } else if (!l.canvas) box.prepend(canvas);
          l.canvas = canvas;
        };
        if (!old) put();
        return l.done = task.promise.then(
          () => {
            if (l.task === task) {
              l.task = null;
              put();
            }
          },
          e => {
            if (e.name !== 'RenderingCancelledException') {
              console.error(e);
              if (l.task === task) l.task = null;
            }
          }
        );
      },
      drop() {
        l.task?.cancel();
        if (l.canvas) l.canvas.width = 0;
        box.remove();
        try { page.cleanup(); } catch {}
      }
    };
    return l;
  }

  // at: { c: character offset } | { y: how far down, 0 to 1 } | { end }. from: the side a turned page comes from.
  // turned: the page is turned like paper when that is the reader's choice; the slider always slides.
  async show(i, at = {}, from = 0, patience = 450, turned = false) {
    if (this.settings.scroll === 'on') return this.unroll(i, at);
    const job = ++this.job, book = this.book;
    this.measure();
    const want = this.pair(i),
      same = this.shown === book && this.spread && want.join() === this.leaves.map(l => l.i).join();
    this.goal = want[0];
    if (!same) {
      const slow = setTimeout(() => { if (job === this.job && this.shown !== book) this.emit('loading'); }, 60);
      let leaves;
      try { leaves = await Promise.all(want.map(n => this.leaf(n))); } finally { clearTimeout(slow); }
      if (job !== this.job) return;
      const scale = this.scale(leaves);
      leaves.forEach(l => l.size(scale));
      await Promise.race([Promise.all(leaves.map(l => l.draw(scale))), wait(patience)]);
      if (job !== this.job) return;
      this.place(leaves, from, turned);
    }
    this.shown = book;
    this.fit();
    const { box } = this;
    box.scrollTop = at.end ? box.scrollHeight : at.y ? at.y * box.scrollHeight : 0;
    if (!same) box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
    if (at.c != null) this.reveal(at.i ?? i, at.c);
    this.anchor = null;
    this.emit('moved');
    this.prepare();
  }
  measure() { this.cols = this.settings.view === 'double' && this.stage.clientWidth >= 700 ? 2 : 1; }
  // Continuous scrolling: the same pages in one column (roll.js).
  async unroll(i, at) {
    const job = ++this.job, book = this.book, { box } = this;
    let { roll } = this;
    if (!roll) {
      this.measure();
      const first = await this.leaf(between(0, i, book.total - 1));
      if (job !== this.job) return;
      roll = this.roll = new Roll(this);
      roll.learn(first);
      this.spread = this.flow = roll.el;
      this.leaves = [];
      this.pan = this.tall = true;
      box.classList.add('pan', 'rolls');
      box.replaceChildren(roll.el);
      roll.arrange();
      roll.lay();
    }
    this.shown = book;
    const n = roll.go(i, at);
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
    await Promise.race([roll.load(n), wait(1500)]);
    if (job !== this.job) return;
    // The page's real size is known now.
    if (at.c != null) {
      const l = this.at(at.i ?? i), r = l && this.rects(l, at.c, at.c + 1)[0];
      if (r) box.scrollTop += r.top - box.getBoundingClientRect().top - box.clientHeight * .3;
    } else roll.go(i, at);
    roll.state = null;
    roll.tick();
    this.anchor = null;
    this.emit('moved');
  }

  /* Turning, with pictures of the pages. The real ones wait, unseen, until the paper lies flat. */
  get folds() { return this.settings.turn !== 'slide' && !calm() && !this.pan && !this.roll; }
  picture(l) {
    const b = el('div', 'leaf'), { width, height } = l.box.style;
    Object.assign(b.style, { width, height });
    if (l.canvas?.width) {
      const c = Object.assign(document.createElement('canvas'), { width: l.canvas.width, height: l.canvas.height });
      c.getContext('2d').drawImage(l.canvas, 0, 0);
      b.append(c);
    }
    if (l.box.isConnected && this.every) {
      const o = l.box.getBoundingClientRect();
      for (const m of this.every) if (m.i === l.i) for (const r of this.rects(l, m.s, m.e)) {
        const e = el('i', 'tint ' + (m.color || ''));
        Object.assign(
          e.style,
          { left: r.left - o.left + 'px', top: r.top - o.top + 'px', width: r.width + 'px', height: r.height + 'px' }
        );
        b.append(e);
      }
    }
    return b;
  }
  // before and after: the pages on show with the paper unturned and turned.
  layOut(before, after) {
    const two = this.cols === 2,
      all = [...before, ...after],
      px = (l, k) => parseFloat(l.box.style[k]),
      w = Math.max(...all.map(l => px(l, 'width'))),
      H = Math.max(...all.map(l => px(l, 'height'))),
      W = two ? 2 * w + 2 : w;
    const right = l => !(l.i % 2),
      put = (s, list) => {
        for (const l of list) {
          const b = this.picture(l);
          Object.assign(b.style, {
            position: 'absolute',
            top: (H - px(l, 'height')) / 2 + 'px',
            left: (two ? right(l) ? w + 2 : w - px(l, 'width') : (w - px(l, 'width')) / 2) + 'px'
          });
          s.in.append(b);
        }
        return s;
      };
    const front = put(sheet(), before),
      under = put(sheet(), two ? after.filter(right) : after),
      back = sheet(two ? '' : 'verso');
    if (two) put(back, after.filter(l => !right(l)));
    const hold = el('div', 'folding'), root = el('div', two ? 'book' : 'book one');
    Object.assign(root.style, { width: W + 'px', height: H + 'px' });
    root.append(under.out, front.out, back.out);
    hold.append(root);
    // A cover, or a last page, lies in the middle by itself; the book moves over as it opens.
    const off = list => !two || list.length > 1 ? 0 : right(list[0]) ? -(w + 2) / 2 : (w + 2) / 2;
    return {
      hold,
      span: two ? W / 2 : W,
      fold: new Fold({ root, front, back, under, width: W, span: two ? W / 2 : W, drift: [off(before), off(after)] })
    };
  }
  lift(dir, leaves) {
    const t = this.layOut(...dir > 0 ? [this.leaves, leaves] : [leaves, this.leaves]);
    t.dir = dir;
    t.key = leaves.map(l => l.i).join();
    t.fold.at(dir > 0 ? 0 : 1);
    return t;
  }
  finish(which) {
    const t = this.turned || this.held;
    if (!t || which && which !== t) return;
    this.turned = this.held = null;
    t.fold.remove();
    t.hold.remove();
    if (this.spread) this.spread.style.visibility = '';
    this.stage.classList.remove('turning');
  }
  run(t, to) {
    this.held = null;
    this.turned = t;
    t.fold.go(to).then(ok => ok && this.finish(t));
  }
  place(leaves, from, turned) {
    if (this.turned) this.finish();
    const paper = turned && from && this.folds && !this.pulled && this.spread?.childElementCount,
      key = leaves.map(l => l.i).join(),
      ready = paper && this.held?.key === key ? this.held : null;
    if (this.held && !ready) this.finish();
    if (paper) {
      const was = this.leaves, prior = this.spread, next = el('div', 'spread');
      next.style.visibility = 'hidden';
      next.append(...leaves.map(l => l.box));
      this.box.append(next);
      const t = ready || this.lift(from, leaves);
      if (!ready) this.box.append(t.hold);
      this.spread = this.flow = next;
      this.leaves = leaves;
      this.index = leaves[0].i;
      prior.remove();
      this.stage.classList.add('turning');
      this.run(t, from > 0 ? 1 : 0);
      return was;
    }
    const old = this.spread, by = this.pulled || 0;
    this.pulled = 0;
    const next = el('div', 'spread');
    next.append(...leaves.map(l => l.box));
    this.spread = this.flow = next;
    this.leaves = leaves;
    this.index = leaves[0].i;
    this.box.querySelectorAll('.leaving').forEach(e => e.remove());
    this.box.append(next);
    if (!old) return;
    // Whole pages slide past each other. Zoomed in, the new page only drifts into place.
    if (!from || calm() || this.pan || !old.childElementCount) {
      old.remove();
      if (from && !calm()) next.animate(
        { transform: [`translateX(${from * 36}px)`, 'none'], opacity: [.3, 1] },
        { duration: 380, easing: GLIDE }
      );
      return;
    }
    const far = this.box.clientWidth, time = { duration: 440, easing: GLIDE };
    old.classList.add('leaving');
    old.style.transform = '';
    old.animate(
      { transform: [`translateX(${by}px)`, `translateX(${-from * far}px)`] },
      { ...time, fill: 'forwards' }
    ).finished.catch(() => {}).then(() => old.remove());
    next.animate({ transform: [`translateX(${from * far + by}px)`, 'none'] }, time);
  }
  // Sizes the pages for the space there is, then draws them sharply.
  fit(later = 0) {
    const { leaves, box } = this, scale = this.scale(leaves);
    if (!leaves.length) return;
    leaves.forEach(l => l.size(scale));
    this.now = scale;
    const { w, h } = this.room(),
      high = Math.max(...leaves.map(l => l.h)) * scale,
      wide = leaves.reduce((n, l) => n + l.w, 0) * scale + 2 * (leaves.length - 1);
    this.tall = high > h + 1;
    this.broad = wide > w + 1;
    this.pan = this.tall || this.broad;
    box.classList.toggle('pan', this.pan);
    this.stage.style.setProperty('--edge', Math.max(0, (box.clientWidth - wide) / 2 - 34) + 'px');
    clearTimeout(this.dt);
    const draw = () => leaves.forEach(l => l.draw(scale));
    if (later) this.dt = setTimeout(draw, later);
    else draw();
  }
  // Gets the pages on both sides ready, so turning is immediate, and lets go of those far away.
  prepare() {
    clearTimeout(this.pre);
    if (this.roll) return;
    const job = this.job, book = this.book;
    this.pre = setTimeout(async () => {
      await Promise.all(this.leaves.map(l => l.done));
      for (const i of [this.last + 1, this.index - 1]) {
        if (job !== this.job || i < 0 || i >= book.total) continue;
        try {
          const ls = await Promise.all(this.pair(i).map(n => this.leaf(n)));
          if (job !== this.job) return;
          const s = this.scale(ls);
          ls.forEach(l => l.size(s));
          await Promise.all(ls.map(l => l.draw(s)));
        } catch (e) { if (this.book === book && job === this.job) console.error(e); }
      }
      if (job !== this.job) return;
      for (const [i, l] of this.kept) if (i < this.index - 3 || i > this.last + 3) {
        this.kept.delete(i);
        l.drop();
      }
    }, 80);
  }
  relayout() {
    if (!this.spread || !this.stage.clientWidth || this.shown !== this.book) return;
    this.finish();
    const box = this.box,
      { roll, cols } = this,
      f = this.focus || [box.clientWidth / 2, roll ? 0 : box.clientHeight / 2];
    this.focus = null;
    this.anchor = true;
    this.measure();
    if (!!roll !== (this.settings.scroll === 'on') || roll && cols !== this.cols) {
      const now = this.cols;
      this.cols = cols;
      const at = this.position();
      this.cols = now;
      this.clear();
      box.classList.remove('pan', 'rolls');
      return void this.show(at.i, at).catch(console.error);
    }
    if (roll) {
      roll.hold(() => roll.lay(), f);
      roll.redraw();
      roll.state = null;
      roll.tick();
      this.emit('moved');
      this.anchor = null;
      return;
    }
    if (
      this.pair(this.index).join() !== this.leaves.map(l => l.i).join()
    ) return void this.show(this.index, this.position());
    // The point in the middle, or under the fingers, stays where it is.
    const before = this.leaves[0].box.getBoundingClientRect(),
      k = this.now,
      o = box.getBoundingClientRect(),
      x = (f[0] + o.left - before.left) / k,
      y = (f[1] + o.top - before.top) / k;
    this.fit(140);
    const now = this.leaves[0].box.getBoundingClientRect();
    box.scrollLeft += now.left + x * this.now - f[0] - o.left;
    box.scrollTop += now.top + y * this.now - f[1] - o.top;
    this.emit('moved');
    this.anchor = null;
    this.prepare();
  }
  apply(settings) {
    const { zoom, fit, view, scroll } = this.settings || {};
    this.settings = settings;
    if (
      zoom !== settings.zoom || fit !== settings.fit || view !== settings.view || scroll !== settings.scroll
    ) this.relayout();
  }
  zoomTo(z, at) {
    if (this.locked) return;
    z = Math.round(between(1, z, ZOOM) * 100) / 100;
    if (z === this.settings.zoom) return;
    this.focus = at;
    this.emit('zoom', z);
  }

  /* Moving about */
  get atStart() { return this.roll ? this.roll.top : !this.index; }
  get atEnd() { return this.roll ? this.roll.bottom : this.last >= this.book.total - 1; }
  turn(dir, at = {}) {
    if (!this.flow) return;
    if (this.roll) return this.roll.step(dir, !calm());
    // Counts from the page being fetched, so quick presses are not lost.
    const from = this.pair(this.goal ?? this.index), to = dir > 0 ? from.at(-1) + 1 : from[0] - 1;
    if (to < 0 || to >= this.book.total) return;
    this.show(to, at, dir, 450, true).catch(e => { if (this.shown === this.book) console.error(e); });
  }
  // Space and Page Down: the rest of a tall page first, then the next one.
  forth(dir) {
    const b = this.box, room = dir > 0 ? b.scrollHeight - b.clientHeight - b.scrollTop : b.scrollTop;
    if (this.tall && room > 4) this.scroll(dir * (b.clientHeight - 130));
    else if (!this.roll) this.turn(dir, dir < 0 ? { end: true } : {});
  }
  scroll(by) { this.box.scrollBy({ top: by, behavior: calm() ? 'auto' : 'smooth' }); }
  pull(dx) {
    const dir = dx < 0 ? 1 : -1, end = dx > 0 ? this.atStart : this.atEnd;
    if (this.held && (end || this.held.dir !== dir)) this.finish();
    if (!end && this.folds && !this.pulled) {
      // Only when the next page is ready; otherwise the page slides with the finger.
      const leaves = this.held
        ? null
        : this.pair(dir > 0 ? this.last + 1 : this.index - 1).map(i => this.kept.get(i)?.got);
      if (this.held || leaves.every(l => l?.canvas && !l.task)) {
        if (!this.held) {
          this.finish();
          const t = this.lift(dir, leaves);
          this.held = t;
          this.box.append(t.hold);
          this.spread.style.visibility = 'hidden';
          this.stage.classList.add('turning');
        }
        const far = Math.min(1, Math.abs(dx) / 2 / this.held.span);
        this.held.fold.at(dir > 0 ? far : 1 - far);
        return;
      }
    }
    this.pulled = (dx > 0 ? this.atStart : this.atEnd) ? dx * .25 : dx;
    this.spread.style.transform = `translateX(${this.pulled}px)`;
  }
  settle() {
    if (this.held) return this.run(this.held, this.held.dir > 0 ? 0 : 1);
    const by = this.pulled;
    this.pulled = 0;
    if (!this.spread) return;
    this.spread.style.transform = '';
    if (by && !calm()) this.spread.animate(
      { transform: [`translateX(${by}px)`, 'none'] },
      { duration: 380, easing: GLIDE }
    );
  }
  // Follows the slider. Only the newest wish counts.
  browse(at) {
    if (this.roll) {
      this.roll.go(at.i);
      this.emit('moved');
      return Promise.resolve();
    }
    this.finish();
    this.wish = at;
    return this.chasing ? this.hop : this.hop = this.chase();
  }
  async chase() {
    const book = this.book;
    this.chasing = true;
    try {
      while (this.wish && this.shown === book) {
        const { i } = this.wish;
        this.wish = null;
        if (this.pair(i)[0] !== this.index) await this.show(i, {}, i > this.index ? 1 : -1, 160);
      }
    } finally { this.chasing = false; }
  }
  paint() { this.emit('moved'); }
  async follow(a) {
    if (this.locked) return;
    if (a.url) {
      if (/^(https?|mailto):/i.test(a.url)) window.open(a.url, '_blank', 'noopener');
      return;
    }
    const i = await this.book.target(a.dest);
    if (i < 0 || this.shown !== this.book) return;
    this.emit('jump', this.position());
    this.show(i, {}, Math.sign(i - this.index));
  }

  /* Page numbers, counted in steps of the slider: a page, or two facing ones. */
  sizes() {
    return this.cols === 1
      ? this.book.spine.map(() => 1)
      : this.book.spine.map((_, i) => !i || !(i % 2) || i === this.book.total - 1 ? 1 : 0);
  }
  here(sizes) { return sizes.slice(0, this.index).reduce((a, b) => a + b, 0); }
  locate(n, sizes) {
    let i = 0;
    while (i < sizes.length - 1 && n >= sizes[i]) n -= sizes[i++];
    return { i, p: 0, n: 1, frac: 0 };
  }
  name(n) {
    return this.cols === 1 || !n ? `${n + 1}` : [2 * n, 2 * n + 1].filter(p => p <= this.book.total).join('–');
  }
  whole() { return this.book.total; }
  // The latest contents entry up to page i. When several start on one page, the first of the highest level.
  entryAt({ i }) {
    const { toc } = this.book;
    let hit = -1;
    toc.forEach((t, k) => {
      const h = toc[hit];
      if (
        t.index >= 0 && t.index <= i && (!h || t.index > h.index || t.index === h.index && t.depth < h.depth)
      ) hit = k;
    });
    return hit;
  }
  tocIndex() { return this.entryAt({ i: this.last }); }
  position() {
    const b = this.box;
    if (this.roll) return this.roll.place();
    return { i: this.index, ...this.tall && b.scrollTop > 4 ? { y: b.scrollTop / b.scrollHeight } : {} };
  }
  progress() {
    if (this.roll?.bottom) return 1;
    return this.atStart && !this.atEnd ? 0 : (this.last + 1) / this.book.total;
  }

  /* Places in the text. Each page counts its own characters. */
  shows(i) { return this.leaves.some(l => l.i === i); }
  at(i) { return this.leaves.find(l => l.i === i); }
  offset(l, node, o) {
    const r = document.createRange();
    r.setStart(l.words, 0);
    r.setEnd(node, o);
    return Math.min(r.toString().length, l.text.length);
  }
  range(l, s, e) {
    const w = document.createTreeWalker(l.words, 4), r = document.createRange();
    let n, at = 0, begun;
    while ((n = w.nextNode())) {
      const end = at + n.data.length;
      if (!begun && s < end) {
        r.setStart(n, s - at);
        begun = true;
      }
      if (begun && e <= end) {
        r.setEnd(n, e - at);
        return r;
      }
      at = end;
    }
    return null;
  }
  rects(l, s, e) {
    return [...(this.range(l, s, e)?.getClientRects() || [])].filter(r => r.width > .5 && r.height > .5);
  }
  touches(l, s, e, x, y, slop) {
    return this.rects(l, s, e).some(
      r => x >= r.left - slop && x <= r.right + slop && y >= r.top - slop && y <= r.bottom + slop
    );
  }
  trim(l, s, e) {
    while (s < e && /\s/.test(l.text[s])) s++;
    while (e > s && /\s/.test(l.text[e - 1])) e--;
    return { i: l.i, s, e, quote: tidy(l.text.slice(s, e)) };
  }
  sentenceAt(l, x, y) {
    const c = document.caretPositionFromPoint?.(x, y) || document.caretRangeFromPoint?.(x, y),
      node = c?.offsetNode || c?.startContainer;
    if (node?.nodeType !== 3 || !l.words.contains(node)) return null;
    const at = this.offset(l, node, c.offset ?? c.startOffset);
    for (const [from, to] of l.blocks) {
      if (at < from || at > to) continue;
      for (const [s, e] of sentences(l.text.slice(from, to), l.lang)) {
        if (at < from + s || at > from + e) continue;
        const p = this.trim(l, from + s, from + e);
        if (p.quote && this.touches(l, p.s, p.e, x, y, 3)) return p;
      }
    }
    return null;
  }
  passage(s, i) {
    const l = this.at(i), b = l?.blocks.find(b => s >= b[0] && s < b[1]);
    return b ? tidy(l.text.slice(...b)).slice(0, 4000) : '';
  }
  pageText() {
    const on = this.pair(this.index);
    return this.leaves.filter(l => !this.roll || on.includes(l.i)).map(l => tidy(l.text)).join('\n\n');
  }
  setMarks(marks, active) {
    this.every = marks;
    this.marks = marks.filter(m => this.shows(m.i));
    const reg = CSS.highlights;
    if (!reg || !this.flow) return;
    reg.clear();
    const paint = (name, list, level) => {
      const rs = list.map(m => this.range(this.at(m.i), m.s, m.e)).filter(Boolean);
      if (rs.length) {
        const h = new Highlight(...rs);
        h.priority = level;
        reg.set(name, h);
      }
    };
    for (const c of COLORS) paint(
      'q-' + c,
      this.marks.filter(m => m.color === c && !(active && m.id === active.id)),
      0
    );
    paint('q-note', this.marks.filter(m => m.note), 1);
    if (active && this.shows(active.i)) paint('q-active', [active], 2);
  }
  // Where a passage sits, in window coordinates, as if the page had finished sliding.
  spot(s, e, i) {
    const l = this.at(i), rs = l ? this.rects(l, s, e) : [];
    if (!rs.length) return null;
    const now = l.box.getBoundingClientRect(),
      b = this.box.getBoundingClientRect(),
      dx = this.roll ? 0 : b.left + this.spread.offsetLeft + l.box.offsetLeft - this.box.scrollLeft - now.left;
    return {
      x: (Math.min(...rs.map(r => r.left)) + Math.max(...rs.map(r => r.right))) / 2 + dx,
      top: Math.min(...rs.map(r => r.top)),
      bottom: Math.max(...rs.map(r => r.bottom))
    };
  }
  // Scrolls a zoomed page until a passage is in view.
  reveal(i, s, e = s + 1) {
    const l = this.pan && this.at(i), r = l && this.rects(l, s, e)[0];
    if (!r) return;
    const b = this.box.getBoundingClientRect();
    if (r.top < b.top + 20 || r.bottom > b.bottom - 100) this.box.scrollTop += r.top - b.top - b.height * .3;
    if (r.left < b.left || r.right > b.right) this.box.scrollLeft += r.left - b.left - 24;
  }

  /* Mouse, trackpad and touch */
  tap(x, fx, fy) {
    if (!this.flow || !this.locked && !this.emit('tap')) return;
    if (fx != null && !this.locked) {
      const hit = this.marks?.find(m => this.touches(this.at(m.i), m.s, m.e, fx, fy, 2));
      if (hit) {
        this.emit('hit', hit.id);
        return;
      }
      if (this.marking) {
        const l = this.under(fx, fy), s = l && this.sentenceAt(l, fx, fy);
        if (s) this.emit('pick', s);
        return;
      }
    }
    const w = this.stage.clientWidth;
    if (this.roll) this.emit('middle');
    else if (x < w * .3) this.turn(-1);
    else if (x > w * .7) this.turn(1);
    else this.emit('middle');
  }
  under(x, y) {
    return this.leaves.find(l => {
      const r = l.box.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
  }
  bind() {
    const { box } = this, free = () => document.getSelection().isCollapsed;
    box.addEventListener(
      'click',
      e => { if (free()) this.tap(e.clientX - this.stage.getBoundingClientRect().left, e.clientX, e.clientY); }
    );
    for (
      const t of ['selectstart', 'contextmenu', 'dragstart']
    ) box.addEventListener(t, e => { if (this.locked) e.preventDefault(); });
    // Stops a selection from jumping to the rest of the page when the pointer leaves the words.
    box.addEventListener('pointerdown', e => e.target.closest('.words')?.classList.add('selecting'));
    addEventListener(
      'pointerup',
      () => box.querySelectorAll('.selecting').forEach(w => w.classList.remove('selecting'))
    );
    document.addEventListener('selectionchange', () => {
      clearTimeout(this.sel);
      if (!this.flow) return;
      this.sel = setTimeout(() => {
        const sel = document.getSelection();
        if (!this.flow || this.locked || sel.isCollapsed || !sel.toString().trim()) return;
        const r = sel.getRangeAt(0),
          l = this.leaves.find(
            l => r.intersectsNode(l.words) && (l.words.contains(r.startContainer) || l.words.contains(r.endContainer))
          );
        if (!l) return;
        // A selection that runs on to the facing page ends with this one.
        const p = this.trim(
          l,
          l.words.contains(r.startContainer) ? this.offset(l, r.startContainer, r.startOffset) : 0,
          l.words.contains(r.endContainer) ? this.offset(l, r.endContainer, r.endOffset) : l.text.length
        );
        if (p.quote) this.emit('pick', p);
      }, 300);
    });
    box.addEventListener('scroll', () => {
      cancelAnimationFrame(this.sf);
      this.sf = requestAnimationFrame(() => { if (this.flow) this.emit(this.roll?.tick() ? 'moved' : 'scrolled'); });
    }, { passive: true });

    let quiet = 0, moved = 0;
    box.addEventListener('wheel', e => {
      if (!this.flow) return;
      const o = box.getBoundingClientRect();
      if (e.ctrlKey) {
        e.preventDefault();
        this.zoomTo(
          this.settings.zoom * Math.exp(-between(-40, e.deltaY, 40) / 100),
          [e.clientX - o.left, e.clientY - o.top]
        );
        return;
      }
      if (this.roll) return;
      const down = Math.abs(e.deltaY) >= Math.abs(e.deltaX), delta = down ? e.deltaY : e.deltaX, now = Date.now();
      if (this.pan && (down ? this.tall : this.broad)) {
        const [at, end] = down
          ? [box.scrollTop, box.scrollHeight - box.clientHeight]
          : [box.scrollLeft, box.scrollWidth - box.clientWidth];
        // At the edge, a new push turns the page; the tail of the same one does not.
        const stuck = delta > 0 ? at >= end - 2 : at <= 2, tail = now - moved < 260;
        moved = now;
        if (!stuck || tail) return;
      }
      e.preventDefault();
      if (Math.abs(delta) < 12 || now < quiet) return;
      quiet = now + 380;
      this.turn(delta > 0 ? 1 : -1, delta < 0 && down && this.tall ? { end: true } : {});
    }, { passive: false });

    let x = null, y, began, pulling = false, pinch = null;
    const apart = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    box.addEventListener('touchstart', e => {
      if (!this.flow) return;
      if (pulling) this.settle();
      pulling = false;
      x = null;
      if (e.touches.length === 2) {
        const o = box.getBoundingClientRect(), t = e.touches;
        pinch = {
          d: apart(t),
          z: this.settings.zoom,
          at: [(t[0].clientX + t[1].clientX) / 2 - o.left, (t[0].clientY + t[1].clientY) / 2 - o.top]
        };
      } else if (e.touches.length === 1) {
        x = e.touches[0].clientX;
        y = e.touches[0].clientY;
        began = e.timeStamp;
      }
    }, { passive: true });
    box.addEventListener('touchmove', e => {
      if (pinch && e.touches.length === 2) {
        e.preventDefault();
        const z = pinch.z * apart(e.touches) / pinch.d, at = pinch.at;
        cancelAnimationFrame(this.pf);
        this.pf = requestAnimationFrame(() => { if (this.flow) this.zoomTo(z, at); });
        return;
      }
      if (x == null || !this.flow || this.roll || this.broad || !free()) return;
      const dx = e.touches[0].clientX - x, dy = e.touches[0].clientY - y;
      if (!pulling && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.5) pulling = true;
      if (pulling) {
        e.preventDefault();
        this.pull(dx);
      }
    }, { passive: false });
    const lift = e => {
      if (e.touches.length < 2) pinch = null;
      if (!pulling) return;
      pulling = false;
      const dx = e.changedTouches[0].clientX - x,
        quick = Math.abs(dx) / Math.max(1, e.timeStamp - began) > .3,
        ok = e.type === 'touchend' && Math.abs(dx) > (quick ? 24 : 70) && !(dx < 0 ? this.atEnd : this.atStart);
      if (ok) this.turn(dx < 0 ? 1 : -1);
      else this.settle();
    };
    box.addEventListener('touchend', lift);
    box.addEventListener('touchcancel', lift);
  }
}
