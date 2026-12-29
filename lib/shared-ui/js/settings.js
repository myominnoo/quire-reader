// A settings window. The app supplies the markup, and this file opens the window and moves between its parts.
import { icon } from './icons.js';
import { calm, glide, GLIDE } from './motion.js';

export function settings(box, { before, onPart } = {}) {
  const $ = s => box.querySelector(s), nav = $('.settings-nav'), main = $('.settings-main'), body = $('.settings-body'), back = $('.settings-back'), tabs = [...nav.querySelectorAll('[data-part]')];
  const small = matchMedia('(max-width:699px)'), tab = name => tabs.find(b => b.dataset.part === name); let part = tabs[0].dataset.part;
  for (const b of tabs) if (!b.querySelector('.more')) { const more = icon('chevron-right'); more.classList.add('more'); b.append(more); }

  function go(name) {
    if (!tab(name)) return; part = name; box.classList.add('in');
    for (const b of tabs) if (b.dataset.part === name) { b.setAttribute('aria-current', 'true'); $('.settings-name').textContent = b.textContent.trim(); } else b.removeAttribute('aria-current');
    for (const s of body.children) s.hidden = s.dataset.page !== name;
    body.scrollTop = 0; onPart?.(name);
  }
  // On a phone, a part comes from the right and the list comes from the left.
  const enter = (el, x) => { if (small.matches && !calm()) el.animate({ opacity: [0, 1], transform: [`translateX(${x}px)`, 'none'] }, { duration: 380, easing: GLIDE }); };
  const inside = () => small.matches && box.classList.contains('in');
  const focus = () => (inside() ? back : tab(part)).focus({ preventScroll: true });
  function open(name) {
    if (!box.open) before?.();
    go(name && tab(name) ? name : part); if (!name && small.matches) box.classList.remove('in');
    if (!box.open) box.showModal(); focus();
  }
  const close = () => box.close();
  // Opens a part. If that part is already visible, it closes the window.
  const toggle = name => box.open && (!name || part === name && (!small.matches || inside())) ? close() : open(name);

  nav.addEventListener('click', e => { const b = e.target.closest('[data-part]'); if (b) { go(b.dataset.part); enter(main, 48); focus(); } });
  nav.addEventListener('keydown', e => {
    const k = tabs.indexOf(document.activeElement), to = { ArrowDown: k + 1, ArrowUp: k - 1, Home: 0, End: -1 }[e.key]; if (k < 0 || to === undefined) return;
    e.preventDefault(); const b = tabs.at(to % tabs.length); b.focus(); if (!small.matches) go(b.dataset.part);
  });
  back.addEventListener('click', () => { box.classList.remove('in'); enter(nav, -48); tab(part).focus({ preventScroll: true }); });
  $('.settings-close').addEventListener('click', close); box.addEventListener('click', e => { if (e.target === box) close(); });
  addEventListener('hashchange', () => { if (box.open) close(); });
  document.addEventListener('click', e => { const b = e.target.closest?.('[data-settings]'); if (b) open(b.dataset.settings); });
  glide(nav, '[aria-current=true]');
  return { open, close, toggle, get isOpen() { return box.open; }, get part() { return part; } };
}
