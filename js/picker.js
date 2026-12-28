// Chooses a subject folder from a list that can be searched by number, name or an everyday word such as "heart" or "cooking".
import { DIVISIONS, CLASSES, isDewey, folderFor } from './dewey.js';
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
// Words people look for that are not in the names.
const ALSO = { '000': 'computer computing programming software internet ai artificial intelligence data unknown', '020': 'library', 110: 'being reality', 120: 'epistemology truth critical thinking', 130: 'astrology dreams', 150: 'mind brain behaviour mental self-help habits emotion', 160: 'reasoning argument critical thinking', 170: 'morality', 180: 'plato aristotle stoic buddhist confucius', 190: 'kant nietzsche', 220: 'gospel testament', 290: 'islam buddhism hinduism judaism myth', 300: 'sociology anthropology culture society', 320: 'government', 330: 'finance money business investing', 360: 'public health safety', 370: 'school teaching learning study', 390: 'folk tales etiquette', 410: 'grammar', 420: 'grammar dictionary', 490: 'thai chinese japanese', 510: 'maths algebra calculus geometry', 519: 'probability biostatistics stata r regression', 520: 'space planets stars', 550: 'geology weather climate', 570: 'genetics evolution ecology cells', 610: 'health disease doctor clinical heart nursing surgery pharmacology anatomy epidemiology cardiology', 620: 'mechanical electrical', 630: 'gardening agriculture', 640: 'cooking food recipes parenting', 650: 'business leadership marketing career', 720: 'buildings', 740: 'sketching craft design', 770: 'camera', 780: 'songs instruments', 790: 'chess film cinema', 800: 'writing poetry fiction novel', 808: 'style essays rhetoric', 810: 'novel fiction', 820: 'novel fiction shakespeare', 890: 'russian novel fiction', 910: 'maps', 920: 'memoir autobiography life', 940: 'war', 950: 'burma myanmar india china', 495: 'myanmar burma' };
const box = el('div', 'picker'); box.popover = 'auto';
box.innerHTML = '<label><svg aria-hidden="true"><use href="#i-search"/></svg><input type="search" role="combobox" aria-expanded="true" aria-controls="pick-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" aria-label="Search subjects" placeholder="Number, subject or word"></label><ul id="pick-list" role="listbox" aria-label="Folders"></ul>';
const input = box.querySelector('input'), list = box.querySelector('ul');
let now, dirs = [], take, from, at = 0;

function groups(q) {
  const mine = [...new Set([...dirs, now].filter(Boolean))].sort(), held = new Set(mine.map(d => d.slice(0, 3))), out = [['Your folders', mine], ...DIVISIONS.map((l, c) => [`${c}00 ${CLASSES[c]}`, [...l, ...(c === 4 ? ['495 Burmese'] : c === 5 ? ['519 Statistics'] : [])].sort().filter(d => !held.has(d.slice(0, 3)))])];
  if (!q) return out;
  const words = q.toLowerCase().split(/\s+/), n = q.match(/^\d{1,3}$/)?.[0];
  const score = (d, head) => { if (n) return d.startsWith(n) ? 3 : 0; const name = d.toLowerCase(), also = `${isDewey(d) ? ALSO[d.slice(0, 3)] || '' : ''}`, all = `${name} ${also} ${head.toLowerCase()}`; return words.every(w => all.includes(w)) ? words.every(w => name.includes(w)) ? 3 : words.every(w => `${name} ${also}`.includes(w)) ? 2 : 1 : 0; };
  const hits = out.flatMap(([head, l], g) => l.map(d => ({ d, s: score(d, g ? head : ''), g }))).filter(x => x.s).sort((a, b) => b.s - a.s || a.g - b.g).map(x => x.d), res = hits.length ? [['', hits]] : [];
  // A number with a name makes a folder of its own.
  const own = q.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, ''); if (isDewey(own) && !hits.some(d => d.toLowerCase() === own.toLowerCase())) res.push(['New folder', [own]]);
  // A finer number, such as 616, belongs in the folder for 610.
  const near = q.match(/^\d{3}/) && folderFor(q, dirs); if (near && !hits.includes(near)) res.push([`Where ${q.slice(0, 3)} belongs`, [near]]);
  return res;
}
const options = () => [...list.querySelectorAll('[role=option]')];
function mark(k, scroll = true) {
  const all = options(); at = Math.max(0, Math.min(all.length - 1, k)); all.forEach((o, i) => o.classList.toggle('on', i === at));
  if (all[at]) { input.setAttribute('aria-activedescendant', all[at].id); if (scroll) all[at].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
}
function draw() {
  const q = input.value.trim(); let n = 0; list.replaceChildren(...groups(q).filter(([, l]) => l.length).flatMap(([head, l]) => [...head ? [Object.assign(el('li', 'sec', head), { role: 'presentation' })] : [], ...l.map(d => {
    const li = el('li'), name = isDewey(d) ? d.slice(4) : d; li.role = 'option'; li.id = `pick-${n++}`; li.dataset.dir = d; li.setAttribute('aria-selected', d === now); if (isDewey(d)) li.append(el('b', '', d.slice(0, 3))); li.append(el('span', '', name));
    if (d === now) li.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#i-check"/></svg>'); else if (q && dirs.includes(d)) li.append(el('small', '', 'your folder')); return li;
  })]));
  if (!n) list.append(el('li', 'none', 'No subject matches. Try another word, or type a number and a name, such as “616 Diseases”.'));
  mark(q ? 0 : Math.max(0, options().findIndex(o => o.dataset.dir === now)));
}
const choose = o => { if (!o) return; const d = o.dataset.dir; box.hidePopover(); if (d !== now) take(d); };
input.oninput = draw;
input.onkeydown = e => {
  if (e.isComposing) return; const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
  if (step) { e.preventDefault(); mark(at + step); } else if (e.key === 'Enter') { e.preventDefault(); choose(options()[at]); } e.stopPropagation();
};
list.onclick = e => choose(e.target.closest('[role=option]')); list.onpointermove = e => { const k = options().indexOf(e.target.closest('[role=option]')); if (k >= 0 && k !== at) mark(k, false); };
box.addEventListener('toggle', e => { if (e.newState === 'closed') { from?.setAttribute('aria-expanded', false); if (!document.activeElement || document.activeElement === document.body || box.contains(document.activeElement)) from?.focus({ preventScroll: true }); } });

// Puts an open list below its button, or above when there is more room there.
export function place(list, anchor, width, height) {
  const r = anchor.getBoundingClientRect(), w = Math.min(width, innerWidth - 24), below = innerHeight - r.bottom - 20, above = r.top - 20, up = below < Math.min(300, height) && above > below;
  Object.assign(list.style, { width: w + 'px', left: Math.max(12, Math.min(innerWidth - w - 12, r.left)) + 'px', maxHeight: Math.min(height, Math.max(220, up ? above : below)) + 'px', top: up ? 'auto' : Math.min(r.bottom + 8, innerHeight - Math.min(height, 220) - 12) + 'px', bottom: up ? innerHeight - r.top + 8 + 'px' : 'auto', transformOrigin: up ? '50% 100%' : '50% 0' });
}

// anchor: the button it opens from. onPick(folder) runs only when a different folder is chosen.
export function pickFolder(anchor, { folders, current = '', onPick }) {
  // The top layer keeps it above the page, but only a child of an open dialog can be used while the dialog is.
  (anchor.closest('dialog') || document.body).append(box); from = anchor; dirs = folders; now = current; take = onPick; input.value = ''; draw();
  box.showPopover(); from.setAttribute('aria-expanded', true);
  place(box, anchor, anchor.classList.contains('choice') ? Math.max(340, anchor.offsetWidth) : 340, 420);
  input.focus(); mark(at);
}
