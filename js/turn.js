// Turns a paper page: it folds over at a line that travels across the sheet, with the next page underneath.
// p runs from 0 (the earlier page lies flat) to 1 (it has been turned). Turning back runs the other way.
import { el } from './dom.js';
const EASE = 'cubic-bezier(.4,.06,.2,1)', TIME = 640;
const x = n => `translateX(${n}px)`, ramp = (p, a, b) => Math.max(0, Math.min(1, (p - a) / (b - a)));

// A sheet is a window that can be made narrower (out) round paper that stays still (in). Only transforms move, so it stays smooth.
export function sheet(cls = '') {
  const out = el('div', 'sheet ' + cls), paper = el('div', 'paper');
  out.append(paper);
  return { out, in: paper };
}

export class Fold {
  // front: the page being turned. back: its other side. under: what it uncovers. width: of everything shown.
  // span: how far the fold travels, which is to the middle for two pages. drift: [start, end] sideways movement of the whole book.
  constructor({ root, front, back, under, width: W, span: S, drift }) {
    Object.assign(this, { sheets: [under, front, back], root });
    this.lip = el('div', 'lip');
    this.crease = el('div', 'crease');
    root.append(this.lip, this.crease);
    [under, front, back].forEach((s, k) => { s.out.style.zIndex = [1, 2, 4][k]; });
    this.tracks = [
      // One pixel less, so no sliver of this page shows beyond the fold.
      [front.out, 'transform', p => x(-S * p - 1)],
      [front.in, 'transform', p => x(S * p + 1)],
      [back.out, 'transform', p => x(-S * p)],
      [back.in, 'transform', p => x(W - S * p)],
      [this.crease, 'transform', p => x(W - S * p)],
      [this.lip, 'transform', p => x(W - 2 * S * p)],
      [this.crease, 'opacity', p => ramp(p, 0, .12) * (1 - ramp(p, .8, 1))],
      [this.lip, 'opacity', p => ramp(p, 0, .12) * (1 - ramp(p, .8, 1))],
    ];
    if (drift && (drift[0] || drift[1])) this.tracks.push(
      [root, 'transform', p => x(drift[0] + (drift[1] - drift[0]) * p)]
    );
  }
  at(p) {
    this.p = p;
    for (const [e, k, f] of this.tracks) e.style[k] = f(p);
  }
  // Runs on the compositor, so work on the page itself does not make it stutter.
  go(to) {
    const from = this.p,
      stops = [from, ...[.12, .8].filter(s => (s - from) * (to - s) > 0).sort((a, b) => (a - b) * (to - from)), to],
      far = Math.abs(to - from) || 1;
    const time = { duration: Math.max(240, TIME * Math.sqrt(far)), easing: EASE, fill: 'forwards' };
    this.runs = this.tracks.map(
      ([e, k, f]) => e.animate(stops.map(s => ({ [k]: f(s), offset: Math.abs(s - from) / far })), time)
    );
    return Promise.all(this.runs.map(r => r.finished)).then(() => true, () => false);
  }
  remove() {
    this.runs?.forEach(r => r.cancel());
    for (const [e, k] of this.tracks) e.style[k] = '';
    for (const s of this.sheets) s.out.style.zIndex = '';
    this.lip.remove();
    this.crease.remove();
  }
}
