// A small menu that opens beside a button, for choosing one of a few things.
import { place } from './picker.js';
const box = Object.assign(document.createElement('div'), { className: 'picker menu-list', popover: 'auto', role: 'menu' });
let from, take;
const rows = () => [...box.children];
box.onkeydown = e => {
  const all = rows(), k = all.indexOf(document.activeElement), to = { ArrowDown: k + 1, ArrowUp: k - 1, Home: 0, End: all.length - 1 }[e.key];
  if (to !== undefined) { e.preventDefault(); all.at(to % all.length).focus(); } if (e.key === 'Tab') box.hidePopover(); if (e.key !== 'Escape') e.stopPropagation();
};
box.addEventListener('toggle', e => { if (e.newState === 'closed') { from?.setAttribute('aria-expanded', false); if (document.activeElement === document.body || box.contains(document.activeElement)) from?.focus({ preventScroll: true }); } });
// options: [{ value, icon, name, hint }]. onPick(value) runs only when a different one is chosen. Without current, they are plain actions.
export function menu(anchor, { label, options, current, onPick }) {
  document.body.append(box); from = anchor; take = onPick; box.setAttribute('aria-label', label);
  box.replaceChildren(...options.map(o => {
    const b = document.createElement('button'), on = current !== undefined && o.value === current; b.role = current === undefined ? 'menuitem' : 'menuitemradio'; b.tabIndex = -1; if (current !== undefined) b.setAttribute('aria-checked', on);
    b.innerHTML = `<svg aria-hidden="true"><use href="#i-${o.icon}"/></svg><span><b></b><small></small></span>${on ? '<svg aria-hidden="true"><use href="#i-check"/></svg>' : ''}`;
    b.querySelector('b').textContent = o.name; b.querySelector('small').textContent = o.hint;
    b.onclick = () => { box.hidePopover(); if (!on) take(o.value); }; return b;
  }));
  box.showPopover(); anchor.setAttribute('aria-expanded', true); place(box, anchor, 264, 210);
  (rows()[options.findIndex(o => o.value === current)] || rows()[0]).focus();
}
