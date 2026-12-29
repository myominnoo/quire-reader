// Continuous scrolling for a PDF: every page in one long column. Only the pages near the window are drawn; the rest hold their place.
import { el } from './dom.js';
const GAP = 14;

export class Roll {
  constructor(pages) {
    Object.assign(this, {
      pages,
      box: pages.box,
      el: el('div', 'roll'),
      dims: new Map(),
      live: new Map(),
      rows: [],
      tops: [],
      sizes: [],
      open: true,
      busy: 0
    });
    this.free = () => { this.aim = null; };
    for (const t of ['scrollend', 'wheel', 'touchstart']) this.box.addEventListener(t, this.free, { passive: true });
  }
  close() {
    this.open = false;
    clearTimeout(this.dt);
    clearTimeout(this.ct);
    for (const t of ['scrollend', 'wheel', 'touchstart']) this.box.removeEventListener(t, this.free);
    this.el.remove();
  }
  size(i) { return this.dims.get(i) || this.usual; }
  learn(l) {
    const was = this.size(l.i);
    this.usual ??= { w: l.w, h: l.h };
    this.dims.set(l.i, { w: l.w, h: l.h });
    return !was || was.w !== l.w || was.h !== l.h;
  }

  /* Where every row is */
  arrange() {
    const p = this.pages;
    this.rows = [];
    for (let i = 0; i < p.book.total;) {
      const r = p.pair(i);
      this.rows.push(r);
      i = r.at(-1) + 1;
    }
  }
  lay() {
    let y = 0, wide = 0;
    this.tops = [];
    this.sizes = [];
    for (const r of this.rows) {
      const d = r.map(i => this.size(i)),
        k = this.pages.scale(d),
        h = Math.round(Math.max(...d.map(s => s.h)) * k),
        w = d.reduce((n, s) => n + s.w, 0) * k + 2 * (d.length - 1);
      this.tops.push(y);
      this.sizes.push({ k, h, w });
      y += h + GAP;
      wide = Math.max(wide, w);
    }
    this.el.style.height = y - GAP + 'px';
    this.el.style.width = Math.ceil(wide) + 'px';
    this.pages.broad = wide > this.pages.room().w + 1;
    for (const [n, row] of this.live) this.set(n, row);
  }
  set(n, row) {
    const { k, h } = this.sizes[n];
    row.el.style.top = this.tops[n] + 'px';
    row.el.style.height = h + 'px';
    if (row.leaves) row.leaves.forEach(l => l.size(k));
    else row.el.replaceChildren(...this.rows[n].map(i => {
      const s = this.size(i), e = el('div', 'leaf');
      e.style.width = Math.round(s.w * k) + 'px';
      e.style.height = Math.round(s.h * k) + 'px';
      return e;
    }));
  }
  rowAt(y) {
    let a = 0, b = this.tops.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      this.tops[m] <= y ? a = m : b = m - 1;
    }
    return a;
  }
  rowOf(i) { return this.rows.findIndex(r => r.includes(i)); }
  // Changes sizes while the point under the fingers, or at the top, stays where it is.
  hold(change, [fx, fy] = [this.box.clientWidth / 2, 0]) {
    const b = this.box,
      y = b.scrollTop + fy,
      n = this.rowAt(y),
      part = (y - this.tops[n]) / this.sizes[n].h,
      across = (b.scrollLeft + fx) / b.scrollWidth;
    change();
    b.scrollTop = this.tops[n] + part * this.sizes[n].h - fy;
    b.scrollLeft = across * b.scrollWidth - fx;
  }

  /* Which pages are drawn */
  fill() {
    const b = this.box,
      see = b.clientHeight,
      from = this.rowAt(b.scrollTop - see),
      to = this.rowAt(b.scrollTop + 2 * see);
    let gone = false;
    for (const [n, row] of this.live) if (n < from || n > to) {
      row.el.remove();
      this.live.delete(n);
      gone ||= !!row.leaves;
      for (const i of this.rows[n]) {
        const l = this.pages.kept.get(i);
        this.pages.kept.delete(i);
        l?.drop();
      }
    }
    for (let n = from; n <= to; n++) if (!this.live.has(n)) {
      const row = { el: el('div', 'row') };
      this.live.set(n, row);
      this.set(n, row);
      this.el.append(row.el);
    }
    if (gone) this.gather();
    this.pump();
  }
  // The nearest page first, two at a time, so a fast scroll does not draw everything it passes.
  pump() {
    clearTimeout(this.wt);
    this.wt = setTimeout(() => {
      const mid = this.box.scrollTop + this.box.clientHeight / 2,
        next = [...this.live].filter(([, r]) => !r.leaves && !r.job).sort(
          (a, b) =>
            Math.abs(
              this.tops[a[0]] + this.sizes[a[0]].h / 2 - mid
            ) - Math.abs(this.tops[b[0]] + this.sizes[b[0]].h / 2 - mid)
        );
      for (
        const [n] of next.slice(0, Math.max(0, 2 - this.busy))
      ) this.load(n).catch(e => { if (this.open) console.error(e); });
    }, 40);
  }
  load(n) {
    const row = this.live.get(n);
    if (!row) return Promise.resolve();
    if (row.job) return row.job;
    this.busy++;
    return row.job = (async () => {
      try {
        const leaves = await Promise.all(this.rows[n].map(i => this.pages.leaf(i)));
        if (!this.open || this.live.get(n) !== row) return;
        const fresh = leaves.map(l => this.learn(l)).includes(true);
        row.leaves = leaves;
        const put = () => {
          this.set(n, row);
          row.el.replaceChildren(...leaves.map(l => l.box));
        };
        if (fresh) this.hold(() => {
          this.lay();
          put();
        });
        else put();
        this.gather();
        await Promise.all(leaves.map(l => l.draw(this.sizes[n].k)));
      } finally {
        this.busy--;
        if (this.open) this.pump();
      }
    })();
  }
  gather() {
    this.pages.leaves = [...this.live].sort((a, b) => a[0] - b[0]).flatMap(([, r]) => r.leaves || []);
    clearTimeout(this.ct);
    this.ct = setTimeout(() => { if (this.open) this.pages.emit('moved'); }, 30);
  }
  redraw() {
    clearTimeout(this.dt);
    this.dt = setTimeout(
      () => { for (const [n, r] of this.live) r.leaves?.forEach(l => l.draw(this.sizes[n].k)); },
      140
    );
  }

  /* Moving about */
  get top() { return this.box.scrollTop <= 3; }
  get bottom() { return this.box.scrollTop >= this.box.scrollHeight - this.box.clientHeight - 3; }
  get row() {
    return this.top
      ? 0
      : this.bottom
      ? this.rows.length - 1
      : this.rowAt(this.box.scrollTop + this.box.clientHeight * .4);
  }
  // After every scroll. True when the page that counts as the current one has changed.
  tick() {
    this.fill();
    const n = this.row, state = [n, this.top, this.bottom].join();
    if (state === this.state) return false;
    this.state = state;
    this.pages.index = this.rows[n][0];
    this.pages.stage.style.setProperty('--edge', Math.max(0, (this.box.clientWidth - this.sizes[n].w) / 2 - 34) + 'px');
    return true;
  }
  place() {
    const n = this.rowAt(this.box.scrollTop + 1);
    return {
      i: this.rows[n][0],
      y: Math.max(0, Math.min(.999, (this.box.scrollTop - this.tops[n]) / this.sizes[n].h))
    };
  }
  go(i, at = {}, smooth) {
    const n = this.rowOf(i);
    this.box.scrollTo({
      top: at.end ? this.box.scrollHeight : this.tops[n] + (at.y || 0) * this.sizes[n].h,
      behavior: smooth ? 'smooth' : 'instant'
    });
    this.tick();
    return n;
  }
  // Quick presses add up, though the page is still on its way.
  step(dir, smooth) {
    const now = this.rowAt(this.box.scrollTop + 2),
      part = this.box.scrollTop - this.tops[now] > 4,
      n = this.aim != null ? this.aim + dir : dir < 0 && part ? now : now + dir;
    if (n < 0) return this.go(0, {}, smooth);
    if (n >= this.rows.length) return this.go(this.pages.book.total - 1, { end: true }, smooth);
    this.go(this.rows[n][0], {}, smooth);
    this.aim = n;
  }
}
