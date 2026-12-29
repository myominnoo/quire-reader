// A small menu that opens beside a button.
import { icon } from './icons.js';
let box, from, take;

function build() {
  box = Object.assign(document.createElement('div'), { className: 'picker menu-list', popover: 'auto', role: 'menu' });
  box.onkeydown = e => {
    const all = [...box.children], k = all.indexOf(document.activeElement), to = { ArrowDown: k + 1, ArrowUp: k - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all.at(to % all.length).focus(); }
    if (e.key === 'Tab') box.hidePopover();
    if (e.key !== 'Escape') e.stopPropagation();
  };
  box.addEventListener('toggle', e => {
    if (e.newState !== 'closed') return;
    from?.setAttribute('aria-expanded', false);
    // In an open dialog, the browser gives the lost focus to the dialog, not to the body.
    const now = document.activeElement;
    if (!now || now === document.body || now === from?.closest('dialog') || box.contains(now)) from?.focus({ preventScroll: true });
  });
}

// options: [{ value, icon, name, hint }]. `icon` and `hint` are optional.
// With `current`, onPick(value) runs only for a different value. Without `current`, the options are actions.
export function menu(anchor, { label, options, current, onPick }) {
  if (!options.length) return;
  if (!box) build();
  if (from && from !== anchor) from.setAttribute('aria-expanded', false);
  // Only a child of an open dialog can be used while the dialog is open.
  const home = anchor.closest('dialog') || document.body; if (box.parentNode !== home) home.append(box);
  from = anchor; take = onPick; box.setAttribute('aria-label', label); anchor.setAttribute('aria-haspopup', 'menu');
  const choice = current !== undefined;
  box.replaceChildren(...options.map(o => {
    const b = document.createElement('button'), words = document.createElement('span'), name = document.createElement('b'), on = choice && o.value === current;
    b.type = 'button'; b.role = choice ? 'menuitemradio' : 'menuitem'; b.tabIndex = -1; if (choice) b.setAttribute('aria-checked', on);
    name.textContent = o.name; words.append(name);
    if (o.hint) { const hint = document.createElement('small'); hint.textContent = o.hint; words.append(hint); }
    if (o.icon) b.append(icon(o.icon)); b.append(words);
    if (on) { const tick = icon('check'); tick.classList.add('chosen'); b.append(tick); }
    b.onclick = () => { box.hidePopover(); if (!on) take?.(o.value); }; return b;
  }));
  box.showPopover(); anchor.setAttribute('aria-expanded', true); place(box, anchor, 264, Math.min(420, options.length * 52 + 12));
  (box.children[options.findIndex(o => choice && o.value === current)] || box.children[0]).focus();
}

// Puts an open list below its button, or above it when there is more space above.
export function place(list, anchor, width, height) {
  const r = anchor.getBoundingClientRect(), w = Math.min(width, innerWidth - 24), below = innerHeight - r.bottom - 20, above = r.top - 20, up = below < Math.min(300, height) && above > below;
  Object.assign(list.style, { width: w + 'px', left: Math.max(12, Math.min(innerWidth - w - 12, r.left)) + 'px', maxHeight: Math.min(height, Math.max(220, up ? above : below)) + 'px', top: up ? 'auto' : Math.min(r.bottom + 8, innerHeight - Math.min(height, 220) - 12) + 'px', bottom: up ? innerHeight - r.top + 8 + 'px' : 'auto', transformOrigin: up ? '50% 100%' : '50% 0' });
}
