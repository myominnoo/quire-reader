// Shared motion. Everything here ends in the same place without animation, so it is skipped when Reduce Motion is on.
const root = document.documentElement, reduced = matchMedia('(prefers-reduced-motion:reduce)');
export const calm = () => reduced.matches || document.hidden;
export const SPRING = 'linear(0,.034,.117,.226,.345,.464,.574,.672,.757,.826,.882,.926,.959,.983,.999,1.01,1.016,1.019,1.02,1.019,1.017,1.015,1.013,1.011,1.008,1.006,1.005,1.003,1.002,1.001,1)';
export const GLIDE = 'cubic-bezier(.32,.72,0,1)';

// Changes the whole screen with a cross-fade. from() and to() may name an element that turns into another, like a cover into its page.
let named = [], latest = null;
const name = el => { if (el) { el.style.viewTransitionName = 'book'; named.push(el); } };
const unname = () => { named.forEach(el => el.style.viewTransitionName = ''); named = []; };
export const swapping = () => !!latest;
export async function swap(kind, change, { from, to } = {}) {
  if (!document.startViewTransition || calm()) return change();
  unname(); name(from?.()); root.dataset.swap = kind;
  const t = latest = document.startViewTransition(async () => { try { await change(); } finally { if (latest === t) { unname(); name(to?.()); } } });
  t.ready.catch(() => {});
  t.finished.catch(() => {}).finally(() => { if (latest === t) { latest = null; unname(); delete root.dataset.swap; } });
  await t.updateCallbackDone;
}

const seen = r => r.width && r.bottom > -200 && r.top < innerHeight + 200;
// Runs change(), then lets every [data-<key>] child of box travel from its old place to its new one. New ones grow in.
export function flip(box, key, change) {
  if (calm() || swapping()) return change();
  const all = () => [...box.querySelectorAll(`[data-${key}]`)], was = new Map(all().map(e => [e.dataset[key], e.getBoundingClientRect()]));
  change();
  let n = 0;
  for (const [e, r] of all().map(e => [e, e.getBoundingClientRect()])) {
    if (!seen(r)) continue;
    const o = was.get(e.dataset[key]);
    if (o?.width && seen(o)) { const x = o.left - r.left, y = o.top - r.top; if (Math.abs(x) + Math.abs(y) > 1) e.animate({ transform: [`translate(${x}px,${y}px)`, 'none'] }, { duration: 480, easing: SPRING }); }
    else e.animate({ opacity: [0, 1], transform: ['scale(.94)', 'none'] }, { duration: 340, delay: Math.min(n++ * 16, 160), easing: GLIDE, fill: 'backwards' });
  }
}
// Runs change(), then slides each element sideways from where its centre was.
export function shift(els, change) {
  if (calm() || swapping()) { change(); return Promise.resolve(); }
  const mid = e => { const r = e.getBoundingClientRect(); return r.width ? r.left + r.width / 2 : null; }, was = els.map(mid);
  change();
  const now = els.map(mid);
  return Promise.allSettled(els.map((e, i) => { const x = was[i] - now[i]; return was[i] != null && now[i] != null && Math.abs(x) > 1 ? e.animate({ transform: [`translateX(${x}px)`, 'none'] }, { duration: 460, easing: GLIDE }).finished : null; }));
}
// One highlight that slides between the buttons of a group, following the button that matches `on`.
export function glide(group, on) {
  const mark = document.createElement('i'); mark.className = 'thumb'; mark.setAttribute('aria-hidden', 'true'); group.classList.add('glides'); group.prepend(mark);
  let shown = false;
  const put = move => {
    const b = group.querySelector(on);
    if (!b || !b.offsetWidth) { mark.style.opacity = 0; shown = false; return; }
    mark.style.transition = move && shown ? '' : 'none';
    Object.assign(mark.style, { opacity: 1, width: b.offsetWidth + 'px', height: b.offsetHeight + 'px', transform: `translate(${b.offsetLeft}px,${b.offsetTop}px)` });
    shown = true;
  };
  new MutationObserver(l => { if (l.some(m => m.target !== mark)) put(true); }).observe(group, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-current'] });
  new ResizeObserver(() => put(false)).observe(group);
}

// Parts of a page that arrive one after another. Each part has a name and remembers when it started, so a page that is drawn
// again half way through carries on from there, and one drawn again later does not start over.
export function arrival() {
  const at = new Map();
  return {
    again() { at.clear(); },
    play(part, el, frames, { delay = 0, duration = 620, easing = GLIDE } = {}) {
      const t = performance.now(); if (!at.has(part)) at.set(part, calm() || swapping() ? -Infinity : t);
      const past = t - at.get(part); if (past >= delay + duration || calm()) return;
      el.animate(frames, { delay, duration, easing, fill: 'backwards' }).currentTime = past;
    },
  };
}
export const RISE = [{ opacity: 0, transform: 'translateY(22px) scale(.985)' }, { opacity: 1, transform: 'none' }];
export const home = arrival();
