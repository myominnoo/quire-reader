// The minus and plus buttons beside a slider setting. Hold one to keep going.
const icon = n => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
document.querySelectorAll('.slide').forEach(s => {
  const r = s.querySelector('input'), name = s.firstChild.textContent.trim(), row = document.createElement('div'); row.className = 'stepper'; r.setAttribute('aria-label', name); r.replaceWith(row);
  const button = (way, sign, word) => {
    const b = document.createElement('button'); let timer, held = false; b.type = 'button'; b.innerHTML = icon(sign); b.title = word; b.setAttribute('aria-label', `${name}: ${word.toLowerCase()}`);
    const go = () => { way > 0 ? r.stepUp() : r.stepDown(); r.dispatchEvent(new Event('input', { bubbles: true })); }, stop = () => clearTimeout(timer);
    const again = () => { held = true; go(); if (!b.disabled) timer = setTimeout(again, 90); };
    b.onpointerdown = e => { held = false; if (!e.button) timer = setTimeout(again, 450); };
    for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, stop); b.onpointerleave = stop;
    b.onclick = () => { if (!held) go(); held = false; }; return b;
  };
  row.append(button(-1, 'minus', 'Less'), r, button(1, 'plus', 'More'));
});
// Shows a value on a slider, and on its buttons when it is at an end.
export function place(r, value) {
  r.value = value; r.style.setProperty('--at', (value - r.min) / (r.max - r.min));
  const row = r.closest('.stepper'); if (row) { row.firstChild.disabled = value <= +r.min; row.lastChild.disabled = value >= +r.max; }
}
