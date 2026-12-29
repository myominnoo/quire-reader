// Shared motion. Each function gives the same final state without motion, so Reduce Motion can stop all of it.
const reduced = matchMedia('(prefers-reduced-motion:reduce)');
// True when nothing must move: Reduce Motion is on, or the page is not visible.
export const calm = () => reduced.matches || document.hidden;
export const SPRING = 'linear(0,.034,.117,.226,.345,.464,.574,.672,.757,.826,.882,.926,.959,.983,.999,1.01,1.016,1.019,1.02,1.019,1.017,1.015,1.013,1.011,1.008,1.006,1.005,1.003,1.002,1.001,1)';
export const GLIDE = 'cubic-bezier(.32,.72,0,1)';

let named = [], latest = null;
const mark = (el, name) => { if (el) { el.style.viewTransitionName = name; named.push(el); } };
const unmark = () => { named.forEach(el => el.style.viewTransitionName = ''); named = []; };
export const swapping = () => !!latest;
// Changes the full page with a cross-fade. from() and to() can give an element that becomes a different element.
// Load data and images before you call this function. Do not give a glass element, because a name removes its blur.
export async function swap(kind, change, { from, to, name = 'shared' } = {}) {
  if (!document.startViewTransition || calm()) return change();
  const root = document.documentElement; unmark(); mark(from?.(), name); root.dataset.swap = kind;
  const t = latest = document.startViewTransition(async () => { try { await change(); } finally { if (latest === t) { unmark(); mark(to?.(), name); } } });
  t.ready.catch(() => {});
  t.finished.catch(() => {}).finally(() => { if (latest === t) { latest = null; unmark(); delete root.dataset.swap; } });
  await t.updateCallbackDone;
}

// A second change can start while elements still move. The old motion must stop after the first measurement and before the second.
// Thus each element continues from the place where the person sees it.
const ID = 'ui-travel', still = els => els.forEach(e => e.getAnimations().forEach(a => { if (a.id === ID) a.cancel(); }));
const seen = r => r.width && r.bottom > -200 && r.top < innerHeight + 200;
// Runs change(), then moves each [data-<key>] child of `box` from its old place to its new place. A new child grows.
export function flip(box, key, change) {
  if (calm() || swapping()) return change();
  const all = () => [...box.querySelectorAll(`[data-${key}]`)], old = all(), was = new Map(old.map(e => [e.getAttribute(`data-${key}`), e.getBoundingClientRect()]));
  still(old); change();
  let n = 0;
  // All measurements are before all animations, so the browser calculates the layout only one time.
  for (const [e, r] of all().map(e => [e, e.getBoundingClientRect()])) {
    if (!seen(r)) continue;
    const o = was.get(e.getAttribute(`data-${key}`));
    if (o?.width && seen(o)) { const x = o.left - r.left, y = o.top - r.top; if (Math.abs(x) + Math.abs(y) > 1) e.animate({ transform: [`translate(${x}px,${y}px)`, 'none'] }, { id: ID, duration: 480, easing: SPRING }); }
    else e.animate({ opacity: [0, 1], transform: ['scale(.94)', 'none'] }, { id: ID, duration: 340, delay: Math.min(n++ * 16, 160), easing: GLIDE, fill: 'backwards' });
  }
}
// Runs change(), then moves each element sideways from its old center.
export function shift(els, change) {
  if (calm() || swapping()) { change(); return Promise.resolve(); }
  const mid = e => { const r = e.getBoundingClientRect(); return r.width ? r.left + r.width / 2 : null; }, was = els.map(mid);
  still(els); change();
  const now = els.map(mid);
  return Promise.allSettled(els.map((e, i) => { const x = was[i] - now[i]; return was[i] != null && now[i] != null && Math.abs(x) > 1 ? e.animate({ transform: [`translateX(${x}px)`, 'none'] }, { id: ID, duration: 460, easing: GLIDE }).finished : null; }));
}
// One highlight that moves between the buttons of a group. It goes to the button that matches `selector`.
export function glide(group, selector) {
  if (group.querySelector(':scope>.thumb')) return;
  const thumb = document.createElement('i'); thumb.className = 'thumb'; thumb.setAttribute('aria-hidden', 'true'); group.classList.add('glides'); group.prepend(thumb);
  let shown = false;
  const put = move => {
    const b = group.querySelector(selector);
    if (!b || !b.offsetWidth) { thumb.style.opacity = 0; shown = false; return; }
    thumb.style.transition = move && shown ? '' : 'none';
    Object.assign(thumb.style, { opacity: 1, width: b.offsetWidth + 'px', height: b.offsetHeight + 'px', transform: `translate(${b.offsetLeft}px,${b.offsetTop}px)` });
    shown = true;
  };
  new MutationObserver(l => { if (l.some(m => m.target !== thumb)) put(true); }).observe(group, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-current', 'aria-selected'] });
  // Only a new size of the group moves the highlight without motion.
  let size = ''; new ResizeObserver(() => { const now = `${group.offsetWidth} ${group.offsetHeight}`; if (now !== size) { size = now; put(false); } }).observe(group);
}
// Parts of a page that arrive one after the other. Each part has a name and keeps its start time. Thus a page that is drawn again
// during the motion continues from the same point, and a page that is drawn again later does not start the motion again.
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
