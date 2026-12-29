import { resolve } from './epub.js';
import { calm, GLIDE } from '../lib/shared-ui/js/index.js';
import { Fold, sheet } from './turn.js';
// Lays one chapter at a time out in CSS columns inside a script-free iframe.
const SHELL = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline'"><style id="book"></style><style id="user"></style></head><body></body></html>`;

export const COLORS = ['amber', 'moss', 'sky', 'rose'];
const ABBR = /(^|[\s(\u201c"])(mr|mrs|ms|dr|prof|st|sr|jr|vs|etc|e\.g|i\.e|cf|no|fig|vol|pp?|[A-Z])\.\s*$/i;
export function sentences(text, lang) {
  text = text.replace(/\s/g, ' '); // a line break in the file is not the end of a sentence
  let parts;
  try {
    parts = [...new Intl.Segmenter(lang || undefined, { granularity: 'sentence' }).segment(text)].map(x => x.segment);
  } catch { parts = text.match(/[^.!?\u3002]+[.!?\u3002]*["'\u201d\u2019)]*\s*/g) || [text]; }
  const out = [];
  let at = 0, join = false;
  for (const p of parts) {
    if (join) out.at(-1)[1] = at + p.length;
    else out.push([at, at + p.length]);
    at += p.length;
    join = ABBR.test(p);
  }
  return out;
}

export class Reader extends EventTarget {
  constructor(stage) {
    super();
    this.stage = stage;
    this.job = 0;
    this.page = 0;
    this.pages = 1;
    this.index = 0;
    this.frame = document.createElement('iframe');
    this.frame.title = 'Book page';
    this.ready = new Promise(ok => this.frame.addEventListener('load', ok, { once: true }));
    this.frame.srcdoc = SHELL;
    // The page is a sheet of paper as large as the stage, so all of it can be turned.
    this.main = sheet('main');
    this.main.in.append(this.frame);
    this.copies = [];
    stage.append(this.main.out);
    new ResizeObserver(() => {
      clearTimeout(this.rt);
      this.rt = setTimeout(() => this.relayout(), 120);
    }).observe(stage);
  }
  // count: what 'counted' reported for this book last time, if anything.
  async open(book, settings, pos, count) {
    await this.ready;
    this.frame.hidden = false;
    this.doc = this.frame.contentDocument;
    if (!this.bound) {
      this.bound = true;
      this.bind();
    }
    this.book = book;
    this.settings = settings;
    this.saved = count;
    this.count = null;
    await this.show(Math.min(pos?.i || 0, book.spine.length - 1), pos || {});
  }
  // Steps aside while a PDF is open.
  retire() {
    this.finish();
    this.job++;
    clearTimeout(this.mt);
    clearTimeout(this.ct);
    this.flow = this.shown = null;
    this.frame.hidden = true;
  }
  bind() {
    const d = this.doc;
    d.addEventListener('click', e => {
      const a = e.target.closest?.('a');
      if (a && !this.locked) {
        e.preventDefault();
        const href = a.getAttribute('href') || a.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        if (href) this.follow(href);
        return;
      }
      if (a) e.preventDefault();
      if (d.getSelection().isCollapsed) this.tap(e.clientX + this.frame.offsetLeft, e.clientX, e.clientY);
    });
    this.stage.addEventListener('click', e => {
      if (
        this.flow && (e.target === this.stage || e.target === this.main.in)
      ) this.tap(e.clientX - this.stage.getBoundingClientRect().left);
    });
    for (const t of [d, this.stage]) {
      // The page follows the finger, then turns or springs back.
      let x, y, began, pulling = false, wait = 0;
      t.addEventListener('touchstart', e => {
        if (pulling) this.release();
        pulling = false;
        began = e.timeStamp;
        x = e.touches.length === 1 ? e.touches[0].clientX : null;
        y = e.touches[0].clientY;
      }, { passive: true });
      t.addEventListener('touchmove', e => {
        if (x == null || !this.flow || !d.getSelection().isCollapsed) return;
        const dx = e.touches[0].clientX - x, dy = e.touches[0].clientY - y;
        if (!pulling && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.5) pulling = true;
        if (pulling) this.pull(dx);
      }, { passive: true });
      t.addEventListener('touchend', e => {
        if (!pulling) return;
        pulling = false;
        const dx = e.changedTouches[0].clientX - x,
          quick = Math.abs(dx) / Math.max(1, e.timeStamp - began) > .3,
          page = this.page;
        if (d.getSelection().isCollapsed && Math.abs(dx) > (quick ? 24 : 70)) this.turn(dx < 0 ? 1 : -1);
        if (page === this.page && !this.busy) this.release();
      }, { passive: true });
      t.addEventListener('touchcancel', () => {
        if (pulling) {
          pulling = false;
          this.release();
        }
      }, { passive: true });
      t.addEventListener('wheel', e => {
        if (e.ctrlKey && this.locked) e.preventDefault();
        if (e.ctrlKey || !this.flow) return;
        e.preventDefault();
        const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (Math.abs(delta) < 12 || Date.now() < wait) return;
        wait = Date.now() + 380;
        this.turn(delta > 0 ? 1 : -1);
      }, { passive: false });
    }
    d.addEventListener('selectionchange', () => {
      clearTimeout(this.sel);
      this.sel = setTimeout(() => {
        const sel = d.getSelection();
        if (!this.flow || this.locked || sel.isCollapsed || !sel.toString().trim()) return;
        const r = sel.getRangeAt(0);
        if (this.flow.contains(r.commonAncestorContainer)) this.emit(
          'pick',
          this.trim(this.offset(r.startContainer, r.startOffset), this.offset(r.endContainer, r.endOffset))
        );
      }, 300);
    });
    for (
      const t of ['selectstart', 'contextmenu', 'dragstart']
    ) d.addEventListener(t, e => { if (this.locked) e.preventDefault(); });
    d.addEventListener('pointermove', () => this.emit('stir'), { passive: true });
    d.addEventListener('pointerdown', () => this.emit('stir'), { passive: true });
    d.addEventListener('keydown', e => this.dispatchEvent(new CustomEvent('key', { detail: e })));
  }
  emit(name, detail) { return this.dispatchEvent(new CustomEvent(name, { detail, cancelable: true })); }
  tap(x, fx, fy) {
    if (!this.locked && !this.emit('tap')) return;
    if (fx != null && !this.locked) {
      const hit = this.marks?.find(m => this.touches(m.s, m.e, fx, fy, 2));
      if (hit) {
        this.emit('hit', hit.id);
        return;
      }
      if (this.marking) {
        const s = this.sentenceAt(fx, fy);
        if (s) this.emit('pick', s);
        return;
      }
    }
    const w = this.stage.clientWidth;
    if (x < w * .3) this.turn(-1);
    else if (x > w * .7) this.turn(1);
    else this.dispatchEvent(new Event('middle'));
  }
  follow(href) {
    if (/^[a-z][a-z\d+.-]*:/i.test(href)) {
      if (/^(https?|mailto):/i.test(href)) window.open(href, '_blank', 'noopener');
      return;
    }
    const r = resolve(href, this.book.spine[this.index].path), i = this.book.indexOf(r.path);
    if (i < 0) return;
    this.dispatchEvent(new CustomEvent('jump', { detail: this.position() }));
    this.show(i, { hash: r.hash });
  }
  // at: { c: character offset } | { hash } | { end } | { frac }
  // quiet: a turning page covers the change of chapter, so nothing needs to fade.
  async show(i, at = {}, quiet = false) {
    const job = ++this.job;
    if (!quiet) this.finish();
    if (i !== this.index || this.shown !== this.book) {
      if (!quiet) this.dispatchEvent(new Event('loading'));
      // The old page fades before the new one takes its place.
      const fade = !quiet && this.shown === this.book && !calm() ? new Promise(ok => setTimeout(ok, 110)) : null;
      const ch = await this.book.chapter(i);
      await fade;
      if (job !== this.job) return;
      const d = this.doc;
      this.flow = this.fill(d, ch);
      this.stamp = {};
      this.index = i;
      this.shown = this.book;
      this.page = 0;
      this.layout();
      await Promise.race([
        Promise.all([d.fonts.ready, ...[...d.images].map(m => m.decode().catch(() => {}))]),
        new Promise(r => setTimeout(r, 2500))
      ]);
      if (job !== this.job) return;
    }
    this.layout();
    if (at.end) this.page = this.pages - 1;
    else if (at.p != null && at.n === this.pages) this.page = at.p;
    else if (at.frac != null) this.page = Math.floor(at.frac * this.pages);
    else if (at.hash) {
      const el = this.doc.getElementById(at.hash) || this.doc.getElementsByName(at.hash)[0];
      this.page = el ? this.pageOf(el) : 0;
    } else this.page = at.c ? this.pageAtChar(at.c) : 0;
    this.paint();
  }
  fill(d, ch) {
    const flow = d.createElement('div');
    flow.id = 'quire-flow';
    flow.append(...[...ch.body.childNodes].map(n => d.adoptNode(n)));
    for (const a of [...d.body.attributes]) d.body.removeAttribute(a.name);
    for (
      const n of ['class', 'id', 'dir', 'style']
    ) if (ch.body.hasAttribute(n)) d.body.setAttribute(n, ch.body.getAttribute(n));
    d.documentElement.lang = this.book.lang;
    d.getElementById('book').textContent = ch.css;
    d.body.replaceChildren(flow);
    return flow;
  }

  /* Page numbers. Every chapter is laid out once, out of sight, for the current text size and page shape. */
  tally(h) {
    const s = this.settings,
      key = [
        this.step,
        this.cols,
        h,
        s.size,
        s.leading,
        s.font,
        ...s.edge && s.edge !== 'normal' ? [s.edge] : []
      ].join();
    if (this.count?.key !== key) {
      const old = this.saved;
      this.count = old?.key === key && old.pages.length === this.book.spine.length
        ? { key, pages: [...old.pages], toc: [...old.toc] }
        : { key, pages: [], toc: [] };
      clearTimeout(this.ct);
      if (!this.counted) this.ct = setTimeout(() => this.countPages().catch(console.error), 900);
    }
    this.count.pages[this.index] = this.pages;
  }
  async countPages() {
    const { book, count } = this, now = () => this.shown === book && this.count === count;
    if (!this.spare) {
      const f = this.spare = document.createElement('iframe');
      f.setAttribute('aria-hidden', 'true');
      f.tabIndex = -1;
      f.srcdoc = SHELL;
      f.style.cssText = 'position:fixed;left:0;top:0;border:0;visibility:hidden;pointer-events:none;z-index:-1';
      this.spareReady = new Promise(ok => f.addEventListener('load', ok, { once: true }));
      document.body.append(f);
    }
    await this.spareReady;
    const d = this.spare.contentDocument;
    for (let i = 0; i < book.spine.length; i++) {
      const heads = book.toc.map((t, k) => ({ t, k })).filter(x => x.t.index === i && x.t.hash);
      if (count.pages[i] && !heads.length) continue;
      await new Promise(
        ok => window.requestIdleCallback ? requestIdleCallback(ok, { timeout: 120 }) : setTimeout(ok, 30)
      );
      if (!now()) return;
      try {
        const ch = await book.chapter(i);
        if (!now()) return;
        Object.assign(this.spare.style, { width: this.frame.style.width, height: this.frame.style.height });
        d.getElementById('user').textContent = this.css;
        const flow = this.fill(d, ch);
        flow.scrollWidth;
        await Promise.race([
          Promise.all(
            [d.fonts.ready, ...[...d.images].map(m => m.complete || new Promise(ok => m.onload = m.onerror = ok))]
          ),
          new Promise(ok => setTimeout(ok, 2500))
        ]);
        if (!now()) return;
        if (i !== this.index) count.pages[i] = this.measure(flow);
        const left = flow.getBoundingClientRect().left;
        for (const { t, k } of heads) {
          const r = d.getElementById(t.hash)?.getBoundingClientRect();
          count.toc[k] = r ? Math.max(0, Math.floor((r.left - left + 2) / this.step)) : 0;
        }
      } catch (e) {
        if (!now()) return;
        console.error(e);
        count.pages[i] ||= 1;
      }
    }
    d.body.replaceChildren();
    this.dispatchEvent(new CustomEvent('counted', { detail: count }));
  }
  measure(flow) { return Math.max(1, Math.ceil((flow.scrollWidth + this.gap - 2) / this.step)); }
  get counted() {
    const p = this.count?.pages;
    return !!p && p.length === this.book.spine.length && !p.includes(undefined);
  }
  // Pages in each chapter. Chapters not counted yet are judged by their length.
  sizes() {
    const { spine } = this.book, got = this.count.pages;
    let n = 0, len = 0;
    got.forEach((p, i) => {
      n += p;
      len += spine[i].size;
    });
    return spine.map((x, i) => got[i] || Math.max(1, Math.round(x.size * n / len)));
  }
  here(sizes) { return sizes.slice(0, this.index).reduce((a, b) => a + b, 0) + this.page; }
  // What a step of the slider is called, and how many pages the book has in all.
  name(n) { return this.cols === 2 ? `${2 * n + 1}–${2 * n + 2}` : `${n + 1}`; }
  whole(steps) { return steps * this.cols; }
  // The chapter, and the page within it, of the nth page in the book.
  locate(n, sizes) {
    let i = 0;
    while (i < sizes.length - 1 && n >= sizes[i]) n -= sizes[i++];
    return { i, p: n, n: sizes[i], frac: Math.min(.9999, (n + .5) / sizes[i]) };
  }
  // The contents entry a page belongs to, or -1.
  entryAt({ i, p }) {
    return this.book.toc.findLastIndex(
      (t, k) => t.index >= 0 && (t.index < i || t.index === i && (t.hash ? this.count.toc[k] ?? Infinity : 0) <= p)
    );
  }
  // Slides towards a page while the slider moves. Only the newest wish counts, so a fast drag never queues chapters.
  browse(at) {
    this.finish();
    this.wish = at;
    return this.chasing ? this.hop : this.hop = this.chase();
  }
  async chase() {
    const book = this.book;
    this.chasing = true;
    try {
      while (this.wish && this.shown === book) {
        const at = this.wish;
        this.wish = null;
        if (at.i === this.index) {
          this.anchor = null;
          this.page = this.clamp(at.n === this.pages ? at.p : Math.floor(at.frac * this.pages));
          this.settle(true, 0, .34);
          continue;
        }
        const dir = at.i > this.index ? 1 : -1;
        this.busy = true;
        try { await this.show(at.i, at); } finally { this.busy = false; }
        if (this.index !== at.i) return;
        this.enter(dir, 90);
      }
    } finally { this.chasing = false; }
  }
  enter(dir, by = 36) {
    if (!calm()) this.frame.animate(
      { transform: [`translateX(${dir * by}px)`, 'none'] },
      { duration: 420, easing: GLIDE }
    );
  }

  /* Text positions: offsets count characters through the chapter's text nodes. */
  get text() { return this.flow.textContent; }
  offset(node, o) {
    const r = this.doc.createRange();
    r.setStart(this.flow, 0);
    r.setEnd(node, o);
    return r.toString().length;
  }
  range(s, e, flow = this.flow) {
    const doc = flow.ownerDocument, w = doc.createTreeWalker(flow, 4), r = doc.createRange();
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
  trim(s, e) {
    const t = this.text;
    while (s < e && /\s/.test(t[s])) s++;
    while (e > s && /\s/.test(t[e - 1])) e--;
    return { i: this.index, s, e, quote: t.slice(s, e).replace(/\s+/g, ' ') };
  }
  touches(s, e, x, y, slop) {
    return [...(this.range(s, e)?.getClientRects() || [])].some(
      r => x >= r.left - slop && x <= r.right + slop && y >= r.top - slop && y <= r.bottom + slop
    );
  }
  block(node) {
    let el = node.nodeType === 1 ? node : node.parentElement;
    while (el !== this.flow && /^(inline|contents|ruby)/.test(getComputedStyle(el).display)) el = el.parentElement;
    return el;
  }
  sentenceAt(x, y) {
    const d = this.doc, c = d.caretPositionFromPoint?.(x, y) || d.caretRangeFromPoint?.(x, y);
    const node = c?.offsetNode || c?.startContainer;
    if (!node || node.nodeType !== 3 || !this.flow.contains(node)) return null;
    const at = this.offset(node, c.offset ?? c.startOffset), el = this.block(node);
    const base = this.offset(el, 0);
    for (const [s, e] of sentences(el.textContent, this.book.lang)) {
      if (at > base + e) continue;
      if (at === base + e && !this.touches(base + s, base + e, x, y, 1)) continue;
      const p = this.trim(base + s, base + e);
      return p.quote && this.touches(p.s, p.e, x, y, 14) ? p : null;
    }
    return null;
  }
  passage(s) {
    const r = this.range(s, s + 1);
    return r ? this.block(r.startContainer).textContent.replace(/\s+/g, ' ').trim().slice(0, 4000) : '';
  }
  pageText() {
    return this.text.slice(this.charAtPage(), this.page + 1 < this.pages ? this.charAtPage(this.page + 1) : undefined)
      .replace(/\s+/g, ' ')
      .trim();
  }
  // Paints with the CSS Highlight API, so the book's own markup is never touched.
  setMarks(marks, active) {
    this.marks = marks.filter(m => m.i === this.index);
    if (!this.flow) return;
    this.active = active;
    this.tint(this.frame, this.flow);
    for (const c of this.copies) if (this.good(c)) this.tintCopy(c);
  }
  // Only when something changed: finding the places again takes time in a long chapter.
  tintCopy(c) {
    const key = JSON.stringify(this.marks.map(m => [m.s, m.e, m.color, !!m.note]));
    if (c.tint === key) return;
    c.tint = key;
    this.active = null;
    this.tint(c.frame, c.flow);
  }
  tint(frame, flow) {
    const { active } = this, win = frame.contentWindow, reg = win.CSS?.highlights;
    if (!reg) return;
    reg.clear();
    const paint = (name, list, level) => {
      const rs = list.map(m => this.range(m.s, m.e, flow)).filter(Boolean);
      if (rs.length) {
        const h = new win.Highlight(...rs);
        h.priority = level;
        reg.set(name, h);
      }
    };
    for (const c of COLORS) paint('q-' + c, this.marks.filter(m => m.color === c), 0);
    paint('q-note', this.marks.filter(m => m.note), 1);
    if (active?.i === this.index) paint('q-active', [active], 2);
  }
  shows(i) { return i === this.index; }
  // Where a passage sits on the visible page, in window coordinates.
  spot(s, e) {
    // Measured as if the page had finished sliding.
    const f = this.frame.getBoundingClientRect(),
      drift = this.flow.getBoundingClientRect().left - (this.gap / 2 - this.page * this.step);
    const rs = [...(this.range(s, e)?.getClientRects() || [])].map(
      r => ({ left: r.left - drift, right: r.right - drift, top: r.top, bottom: r.bottom, width: r.width })
    ).filter(r => r.right > 0 && r.left < f.width && r.width);
    if (!rs.length) return null;
    const top = Math.min(...rs.map(r => r.top)), bottom = Math.max(...rs.map(r => r.bottom));
    return {
      x: f.left + (Math.min(...rs.map(r => r.left)) + Math.max(...rs.map(r => r.right))) / 2,
      top: f.top + top,
      bottom: f.top + bottom
    };
  }
  layout() {
    const s = this.settings,
      box = getComputedStyle(this.stage),
      pad = (...k) => k.reduce((n, p) => n + parseFloat(box['padding' + p]), 0);
    const W = this.stage.clientWidth - pad('Left', 'Right'), H = this.stage.clientHeight - pad('Top', 'Bottom');
    const cols = s.view === 'double' && W >= 700 ? 2 : 1,
      gap = (W < 600 ? { narrow: 28, wide: 76 }[s.edge] : { narrow: 44, wide: 150 }[s.edge]) || (W < 600 ? 44 : 72);
    const colW = Math.floor(Math.min(cols === 2 ? 560 : 680, W / cols - gap)),
      h = Math.max(120, H - (W < 600 ? 28 : 56));
    this.step = cols * (colW + gap);
    this.gap = gap;
    this.cols = cols;
    Object.assign(this.frame.style, { width: this.step + 'px', height: h + 'px' });
    const c = getComputedStyle(document.documentElement),
      ink = c.getPropertyValue('--page-ink'),
      link = c.getPropertyValue('--accent');
    const F = '#quire-flow';
    this.doc.getElementById('user').textContent = this.css = `
      html{font-size:${s.size}px!important;height:auto!important;background:none!important;overflow:hidden!important;color-scheme:${s.theme === 'dark' ? 'dark' : 'light'}}
      body{margin:0!important;padding:0!important;width:auto!important;max-width:none!important;height:${h}px!important;font-size:1rem!important;background:none!important;overflow:hidden!important;color:${ink}!important;columns:auto!important}
      ${F}{height:${h}px;margin:0 ${gap / 2}px;column-width:${colW}px;column-gap:${gap}px;column-fill:auto;overflow-wrap:break-word;-webkit-text-size-adjust:none}
      ${F} :is(p,li,blockquote,dd,dt,div){line-height:${s.leading}!important}
      ${F} p{orphans:2;widows:2}
      ${F} :is(img,svg,video){max-width:100%!important;max-height:${h - 8}px!important;object-fit:contain;break-inside:avoid}
      ${F} :is(h1,h2,h3,h4){break-after:avoid;line-height:1.25}
      ::highlight(q-amber){background-color:#f2b53d70}::highlight(q-moss){background-color:#6fae6a70}::highlight(q-sky){background-color:#5aa3d870}::highlight(q-rose){background-color:#e2799a70}
      ::highlight(q-note){text-decoration:underline dotted 2px}::highlight(q-active){background-color:${link};color:${s.theme === 'dark' ? '#24120b' : '#fff'}}
      ${F} pre{white-space:pre-wrap} ${F} table{max-width:100%}
      ${F} a{color:${link}!important}
      ${s.font === 'book' ? '' : `${F}, ${F} :not(pre,code,kbd,samp,svg,svg *){font-family:${s.stack}!important}`}
      ${s.theme === 'light' ? '' : `${F} :not(svg,svg *){background-color:transparent!important;border-color:currentColor} ${F} :not(a,a *,svg,svg *){color:inherit!important}`}`;
    this.pages = this.measure(this.flow);
    this.chars = null;
    this.tally(h);
  }
  relayout() {
    if (!this.flow || !this.stage.clientWidth) return;
    // Hold on to the anchor so repeated resizing does not drift through the book.
    this.finish();
    const at = this.anchor ??= this.charAtPage();
    this.layout();
    this.page = at ? this.pageAtChar(at) : 0;
    this.paint(true);
  }
  apply(settings) {
    this.anchor ??= this.flow ? this.charAtPage() : 0;
    this.settings = settings;
    this.relayout();
  }
  x(rect) { return rect.left - this.flow.getBoundingClientRect().left; }
  clamp(p) { return Math.max(0, Math.min(this.pages - 1, p)); }
  pageOf(el) {
    const r = el.getClientRects()[0] || el.getBoundingClientRect();
    return this.clamp(Math.floor((this.x(r) + 2) / this.step));
  }
  nodes() {
    if (this.chars) return this.chars;
    const w = this.doc.createTreeWalker(this.flow, 4), out = [];
    let n, at = 0;
    while ((n = w.nextNode())) {
      if (/\S/.test(n.data) && n.parentElement.getClientRects().length) out.push({ n, at });
      at += n.data.length;
    }
    return this.chars = out;
  }
  xOf(node, o) {
    const r = this.doc.createRange(), t = node.data;
    while (o < t.length - 1 && /\s/.test(t[o])) o++;
    r.setStart(node, o);
    r.setEnd(node, Math.min(t.length, o + 1));
    const b = r.getClientRects()[0] || r.getBoundingClientRect();
    return this.x(b);
  }
  charAtPage(page = this.page) {
    const ns = this.nodes(), left = page * this.step - 2;
    if (!ns.length || !page) return 0;
    const first = (n, ok) => {
      let lo = 0, hi = n;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        ok(m) ? hi = m : lo = m + 1;
      }
      return lo;
    };
    const k = first(ns.length, m => this.xOf(ns[m].n, 0) >= left);
    if (k > 0) {
      const { n, at } = ns[k - 1], o = first(n.data.length, m => this.xOf(n, m) >= left);
      if (o < n.data.trimEnd().length) return at + o;
    }
    return k < ns.length ? ns[k].at + ns[k].n.data.search(/\S/) : ns.at(-1).at + ns.at(-1).n.data.length - 1;
  }
  pageAtChar(c) {
    const e = this.nodes().findLast(e => e.at <= c);
    return e ? this.clamp(Math.floor((this.xOf(e.n, Math.min(c - e.at, e.n.data.length - 1)) + 2) / this.step)) : 0;
  }
  settle(slide = true, by = 0, time = .44) {
    this.flow.style.transition = slide && !calm() ? `transform ${time}s ${GLIDE}` : 'none';
    this.flow.style.transform = `translateX(${by - this.page * this.step}px)`;
  }
  pull(dx) {
    const end = dx > 0 ? this.atStart : this.atEnd, dir = dx < 0 ? 1 : -1;
    if (this.held && (end || this.held.dir !== dir)) this.finish();
    if (!end && this.armed) {
      this.held ??= this.lift(dir);
      const far = Math.min(1, Math.abs(dx) / 2 / this.held.span);
      return this.held.fold.at(dir > 0 ? far : 1 - far);
    }
    this.settle(false, end ? dx * .25 : dx);
  }
  release() {
    const h = this.held;
    if (!h) return this.settle();
    this.held = null;
    this.turned = h;
    h.fold.go(h.dir > 0 ? 0 : 1).then(ok => ok && this.finish(h));
  }

  /* Turning. Copies of the chapter show the page that leaves while the real one shows the page that comes. */
  get folds() { return this.settings.turn !== 'slide' && !calm(); }
  good(c) { return c?.ok && c.stamp === this.stamp && c.css === this.css; }
  get armed() {
    return this.folds && !!this.flow && [...Array(this.cols).keys()].every(k => this.good(this.copies[k]));
  }
  pose(c, page) { c.flow.style.transform = `translateX(${-page * this.step}px)`; }
  // Makes the copies match the page, once it has been still for a moment.
  reflect() {
    clearTimeout(this.mt);
    if (!this.folds || this.armed) return;
    this.mt = setTimeout(() => this.match().catch(console.error), 90);
  }
  async match() {
    for (let k = 0; k < this.cols; k++) {
      let c = this.copies[k];
      if (!c) {
        c = this.copies[k] = sheet('twin');
        const f = c.frame = document.createElement('iframe');
        f.tabIndex = -1;
        f.srcdoc = SHELL;
        c.out.inert = true;
        c.out.setAttribute('aria-hidden', 'true');
        c.in.append(f);
        c.ready = new Promise(ok => f.addEventListener('load', ok, { once: true }));
        this.stage.prepend(c.out);
      }
      await c.ready;
      if (!this.flow || this.turned || this.held || this.busy) return;
      if (this.good(c)) continue;
      const d = c.frame.contentDocument, { stamp, css, flow } = this;
      Object.assign(c.frame.style, { width: this.frame.style.width, height: this.frame.style.height });
      d.getElementById('user').textContent = css;
      if (c.stamp !== stamp) {
        c.ok = false;
        for (const a of [...d.body.attributes]) d.body.removeAttribute(a.name);
        for (const a of this.doc.body.attributes) d.body.setAttribute(a.name, a.value);
        d.documentElement.lang = this.doc.documentElement.lang;
        d.getElementById('book').textContent = this.doc.getElementById('book').textContent;
        c.flow = d.importNode(flow, true);
        c.flow.style.transition = 'none';
        d.body.replaceChildren(c.flow);
        c.tint = null;
        c.stamp = stamp;
        await Promise.race([
          Promise.all([d.fonts.ready, ...[...d.images].map(m => m.decode().catch(() => {}))]),
          new Promise(r => setTimeout(r, 2500))
        ]);
        if (this.stamp !== stamp) return this.reflect();
        c.ok = true;
      }
      c.css = css;
      if (this.css !== css) return this.reflect();
      this.pose(c, this.page);
      if (this.marks) this.tintCopy(c);
    }
  }
  // Sets the sheets out for a turn, without moving anything yet.
  lift(dir) {
    this.finish();
    const two = this.cols === 2,
      next = this.page + dir,
      inside = next >= 0 && next < this.pages,
      [old, other] = this.copies,
      W = this.stage.clientWidth;
    this.pose(old, this.page);
    if (inside) {
      this.flow.style.transition = 'none';
      this.flow.style.transform = `translateX(${-next * this.step}px)`;
    } else this.main.out.classList.add('blank');
    let back = other;
    // The other side of the paper: the next page when two are open, otherwise nothing.
    if (two) {
      back.out.classList.toggle('blank', dir > 0 && !inside);
      this.pose(other, dir > 0 && inside ? next : this.page);
    } else {
      back = this.plain ??= sheet('verso');
      this.stage.append(back.out);
    }
    this.stage.classList.add('turning');
    const span = two ? W / 2 : W,
      fold = new Fold(
        { root: this.stage, front: dir > 0 ? old : this.main, under: dir > 0 ? this.main : old, back, width: W, span }
      );
    fold.at(dir > 0 ? 0 : 1);
    return { dir, inside, fold, span };
  }
  // Ends a turn at once, or tidies up after one.
  finish(which) {
    const t = this.turned || this.held;
    if (!t || which && which !== t) return;
    this.turned = this.held = null;
    t.fold.remove();
    this.plain?.out.remove();
    this.stage.classList.remove('turning');
    this.main.out.classList.remove('blank');
    this.copies.forEach(c => {
      c.out.classList.remove('blank');
      c.out.getAnimations().forEach(a => a.cancel());
    });
    if (this.flow && !this.busy) this.settle(false);
    this.reflect();
  }
  async leaf(dir) {
    const t = this.held?.dir === dir ? this.held : this.lift(dir);
    this.held = null;
    this.turned = t;
    if (t.inside) {
      this.page += dir;
      this.paint();
    } else {
      this.busy = true;
      try { await this.show(this.index + dir, dir < 0 ? { end: true } : {}, true); } catch (e) {
        this.busy = false;
        this.finish(t);
        throw e;
      } finally { this.busy = false; }
      if (this.turned !== t) return;
      this.main.out.classList.remove('blank');
    }
    if (!await t.fold.go(dir > 0 ? 1 : 0) || this.turned !== t) return;
    // A new chapter's left page was not ready for the back of the paper, so its words fade in there.
    if (this.cols === 2 && dir > 0 && !t.inside) await this.copies[1].out.animate(
      { opacity: [1, 0] },
      { duration: 200, fill: 'forwards' }
    ).finished.then(a => {
      this.finish(t);
      a.cancel();
    }, () => {});
    this.finish(t);
  }
  paint(keep, slide = false) {
    if (!keep) this.anchor = null;
    this.reflect();
    this.page = this.clamp(this.page);
    this.settle(slide);
    this.dispatchEvent(new Event('moved'));
  }
  turn(dir) {
    if (!this.flow || this.busy) return;
    const p = this.page + dir,
      more = p >= 0 && p < this.pages || this.index + dir >= 0 && this.index + dir < this.book.spine.length;
    if (more && this.armed) return void this.leaf(dir).catch(console.error);
    this.finish();
    if (p >= 0 && p < this.pages) {
      this.page = p;
      this.paint(false, true);
      return;
    }
    const i = this.index + dir;
    if (i < 0 || i >= this.book.spine.length) return;
    this.busy = true;
    this.show(i, dir < 0 ? { end: true } : {}).then(() => {
      this.enter(dir);
    }).finally(() => this.busy = false);
  }
  forth(dir) { this.turn(dir); }
  position() { return { i: this.index, c: this.anchor ?? this.charAtPage(), p: this.page, n: this.pages }; }
  get atStart() { return !this.index && !this.page; }
  get atEnd() { return this.index === this.book.spine.length - 1 && this.page === this.pages - 1; }
  progress() {
    if (this.atStart) return 0;
    const before = this.book.spine.slice(0, this.index).reduce((s, x) => s + x.size, 0);
    return (before + this.book.spine[this.index].size * (this.page + 1) / this.pages) / this.book.total;
  }
  tocIndex() {
    let hit = -1;
    this.book.toc.forEach((t, k) => {
      if (t.index < 0 || t.index > this.index) return;
      if (t.index === this.index && t.hash) {
        const el = this.doc.getElementById(t.hash);
        if (el && this.pageOf(el) > this.page) return;
      }
      hit = k;
    });
    return hit;
  }
}
