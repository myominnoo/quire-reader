import { resolve } from './epub.js';
// Lays one chapter at a time out in CSS columns inside a script-free iframe.
const SHELL = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline'"><style id="book"></style><style id="user"></style></head><body></body></html>`;

export class Reader extends EventTarget {
  constructor(stage) {
    super();
    this.stage = stage; this.job = 0; this.page = 0; this.pages = 1; this.index = 0;
    this.frame = document.createElement('iframe');
    this.frame.title = 'Book page';
    this.ready = new Promise(ok => this.frame.addEventListener('load', ok, { once: true }));
    this.frame.srcdoc = SHELL;
    stage.append(this.frame);
    new ResizeObserver(() => { clearTimeout(this.rt); this.rt = setTimeout(() => this.relayout(), 120); }).observe(stage);
  }
  async open(book, settings, pos) {
    await this.ready;
    this.doc = this.frame.contentDocument;
    if (!this.bound) { this.bound = true; this.bind(); }
    this.book = book; this.settings = settings;
    await this.show(Math.min(pos?.i || 0, book.spine.length - 1), pos || {});
  }
  bind() {
    const d = this.doc;
    d.addEventListener('click', e => {
      const a = e.target.closest?.('a');
      if (a) {
        e.preventDefault();
        const href = a.getAttribute('href') || a.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        if (href) this.follow(href);
        return;
      }
      if (d.getSelection().isCollapsed) this.tap(e.clientX + this.frame.offsetLeft);
    });
    this.stage.addEventListener('click', e => { if (e.target === this.stage) this.tap(e.clientX - this.stage.getBoundingClientRect().left); });
    for (const t of [d, this.stage]) {
      let x, y, wait = 0;
      t.addEventListener('touchstart', e => { x = e.touches.length === 1 ? e.touches[0].clientX : null; y = e.touches[0].clientY; }, { passive: true });
      t.addEventListener('touchend', e => {
        if (x == null || !d.getSelection().isCollapsed) return;
        const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) this.turn(dx < 0 ? 1 : -1);
      }, { passive: true });
      t.addEventListener('wheel', e => {
        if (e.ctrlKey) return;
        e.preventDefault();
        const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (Math.abs(delta) < 12 || Date.now() < wait) return;
        wait = Date.now() + 380; this.turn(delta > 0 ? 1 : -1);
      }, { passive: false });
    }
    d.addEventListener('keydown', e => this.dispatchEvent(new CustomEvent('key', { detail: e })));
  }
  tap(x) {
    const w = this.stage.clientWidth;
    if (x < w * .3) this.turn(-1); else if (x > w * .7) this.turn(1);
    else this.dispatchEvent(new Event('middle'));
  }
  follow(href) {
    if (/^[a-z][a-z\d+.-]*:/i.test(href)) { if (/^(https?|mailto):/i.test(href)) window.open(href, '_blank', 'noopener'); return; }
    const r = resolve(href, this.book.spine[this.index].path), i = this.book.indexOf(r.path);
    if (i < 0) return;
    this.dispatchEvent(new CustomEvent('jump', { detail: this.position() }));
    this.show(i, { hash: r.hash });
  }
  // at: { c: character offset } | { hash } | { end } | { frac }
  async show(i, at = {}) {
    const job = ++this.job;
    if (i !== this.index || this.shown !== this.book) {
      this.dispatchEvent(new Event('loading'));
      const ch = await this.book.chapter(i);
      if (job !== this.job) return;
      const d = this.doc, flow = d.createElement('div');
      flow.id = 'quire-flow';
      flow.append(...[...ch.body.childNodes].map(n => d.adoptNode(n)));
      for (const a of [...d.body.attributes]) d.body.removeAttribute(a.name);
      for (const n of ['class', 'id', 'dir', 'style']) if (ch.body.hasAttribute(n)) d.body.setAttribute(n, ch.body.getAttribute(n));
      d.documentElement.lang = this.book.lang;
      d.getElementById('book').textContent = ch.css;
      d.body.replaceChildren(flow);
      this.flow = flow; this.index = i; this.shown = this.book; this.page = 0;
      this.layout();
      await Promise.race([Promise.all([d.fonts.ready, ...[...d.images].map(m => m.decode().catch(() => {}))]), new Promise(r => setTimeout(r, 2500))]);
      if (job !== this.job) return;
    }
    this.layout();
    if (at.end) this.page = this.pages - 1;
    else if (at.frac != null) this.page = Math.floor(at.frac * this.pages);
    else if (at.hash) { const el = this.doc.getElementById(at.hash) || this.doc.getElementsByName(at.hash)[0]; this.page = el ? this.pageOf(el) : 0; }
    else if (at.p != null && at.n === this.pages) this.page = at.p;
    else this.page = at.c ? this.pageAtChar(at.c) : 0;
    this.paint();
  }
  layout() {
    const s = this.settings, W = this.stage.clientWidth, H = this.stage.clientHeight;
    const cols = s.view === 'double' && W >= 700 ? 2 : 1, gap = W < 600 ? 44 : 72;
    const colW = Math.floor(Math.min(cols === 2 ? 560 : 680, W / cols - gap)), h = Math.max(120, H - (W < 600 ? 28 : 56));
    this.step = cols * (colW + gap);
    Object.assign(this.frame.style, { width: this.step + 'px', height: h + 'px' });
    const c = getComputedStyle(document.documentElement), ink = c.getPropertyValue('--page-ink'), link = c.getPropertyValue('--accent');
    const F = '#quire-flow';
    this.doc.getElementById('user').textContent = `
      html{font-size:${s.size}px!important;height:auto!important;background:none!important;overflow:hidden!important;color-scheme:${s.theme === 'dark' ? 'dark' : 'light'}}
      body{margin:0!important;padding:0!important;width:auto!important;max-width:none!important;height:${h}px!important;font-size:1rem!important;background:none!important;overflow:hidden!important;color:${ink}!important;columns:auto!important}
      ${F}{height:${h}px;margin:0 ${gap / 2}px;column-width:${colW}px;column-gap:${gap}px;column-fill:auto;overflow-wrap:break-word;-webkit-text-size-adjust:none}
      ${F} :is(p,li,blockquote,dd,dt,div){line-height:${s.leading}!important}
      ${F} p{orphans:2;widows:2}
      ${F} :is(img,svg,video){max-width:100%!important;max-height:${h - 8}px!important;object-fit:contain;break-inside:avoid}
      ${F} :is(h1,h2,h3,h4){break-after:avoid;line-height:1.25}
      ${F} pre{white-space:pre-wrap} ${F} table{max-width:100%}
      ${F} a{color:${link}!important}
      ${s.font === 'book' ? '' : `${F}, ${F} :not(pre,code,kbd,samp,svg,svg *){font-family:${s.stack}!important}`}
      ${s.theme === 'light' ? '' : `${F} :not(svg,svg *){background-color:transparent!important;border-color:currentColor} ${F} :not(a,a *,svg,svg *){color:inherit!important}`}`;
    this.pages = Math.max(1, Math.ceil((this.flow.scrollWidth + gap - 2) / this.step));
    this.chars = null;
  }
  relayout() {
    if (!this.flow || !this.stage.clientWidth) return;
    // Hold on to the anchor so repeated resizing does not drift through the book.
    const at = this.anchor ??= this.charAtPage();
    this.layout(); this.page = at ? this.pageAtChar(at) : 0; this.paint(true);
  }
  apply(settings) { this.anchor ??= this.flow ? this.charAtPage() : 0; this.settings = settings; this.relayout(); }
  x(rect) { return rect.left - this.flow.getBoundingClientRect().left; }
  clamp(p) { return Math.max(0, Math.min(this.pages - 1, p)); }
  pageOf(el) { const r = el.getClientRects()[0] || el.getBoundingClientRect(); return this.clamp(Math.floor((this.x(r) + 2) / this.step)); }
  nodes() {
    if (this.chars) return this.chars;
    const w = this.doc.createTreeWalker(this.flow, 4), out = []; let n, at = 0;
    while ((n = w.nextNode())) { if (/\S/.test(n.data) && n.parentElement.getClientRects().length) out.push({ n, at }); at += n.data.length; }
    return this.chars = out;
  }
  xOf(node, o) {
    const r = this.doc.createRange(), t = node.data;
    while (o < t.length - 1 && /\s/.test(t[o])) o++;
    r.setStart(node, o); r.setEnd(node, Math.min(t.length, o + 1));
    const b = r.getClientRects()[0] || r.getBoundingClientRect();
    return this.x(b);
  }
  charAtPage() {
    const ns = this.nodes(), left = this.page * this.step - 2;
    if (!ns.length || !this.page) return 0;
    const first = (n, ok) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; ok(m) ? hi = m : lo = m + 1; } return lo; };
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
  paint(keep) {
    if (!keep) this.anchor = null;
    this.page = this.clamp(this.page);
    this.flow.style.transform = `translateX(${-this.page * this.step}px)`;
    this.dispatchEvent(new Event('moved'));
  }
  turn(dir) {
    if (!this.flow || this.busy) return;
    const p = this.page + dir;
    if (p >= 0 && p < this.pages) { this.page = p; this.paint(); return; }
    const i = this.index + dir;
    if (i < 0 || i >= this.book.spine.length) return;
    this.busy = true;
    this.show(i, dir < 0 ? { end: true } : {}).finally(() => this.busy = false);
  }
  position() { return { i: this.index, c: this.anchor ?? this.charAtPage(), p: this.page, n: this.pages }; }
  get atStart() { return !this.index && !this.page; }
  get atEnd() { return this.index === this.book.spine.length - 1 && this.page === this.pages - 1; }
  progress() {
    if (this.atStart) return 0;
    const before = this.book.spine.slice(0, this.index).reduce((s, x) => s + x.size, 0);
    return (before + this.book.spine[this.index].size * (this.page + 1) / this.pages) / this.book.total;
  }
  seek(f) {
    let left = f * this.book.total, i = 0;
    while (i < this.book.spine.length - 1 && left >= this.book.spine[i].size) left -= this.book.spine[i++].size;
    return this.show(i, { frac: Math.min(.9999, left / this.book.spine[i].size) });
  }
  tocIndex() {
    let hit = -1;
    this.book.toc.forEach((t, k) => {
      if (t.index < 0 || t.index > this.index) return;
      if (t.index === this.index && t.hash) { const el = this.doc.getElementById(t.hash); if (el && this.pageOf(el) > this.page) return; }
      hit = k;
    });
    return hit;
  }
}
