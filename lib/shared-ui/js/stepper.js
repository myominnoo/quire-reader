// Sliders with minus and plus buttons. Hold a button to continue.
import { icon } from './icons.js';

// Shows a value on a slider. The minus or plus button is not available at an end.
export function setRange(input, value) {
  input.value = value; const min = +(input.min || 0), max = +(input.max || 100), now = +input.value;
  input.style.setProperty('--at', max > min ? (now - min) / (max - min) : 0);
  const row = input.closest('.stepper'); if (row) { row.firstElementChild.disabled = now <= min; row.lastElementChild.disabled = now >= max; }
}

// Adds the buttons to each .slide in `root`. A slider that has the buttons does not change, so you can call this function again.
export function steppers(root = document) {
  for (const slide of root.querySelectorAll('.slide')) {
    const input = slide.querySelector('input[type=range]'); if (!input || input.closest('.stepper')) continue;
    const name = slide.firstChild.textContent.trim(), row = document.createElement('div'); row.className = 'stepper'; input.setAttribute('aria-label', name); input.replaceWith(row);
    row.append(button(input, name, -1, 'minus', 'Less'), input, button(input, name, 1, 'plus', 'More'));
    input.addEventListener('input', () => setRange(input, input.value)); setRange(input, input.value);
  }
}

function button(input, name, way, sign, word) {
  const b = document.createElement('button'); let timer, held = false, watch;
  b.type = 'button'; b.append(icon(sign)); b.title = word; b.setAttribute('aria-label', `${name}: ${word.toLowerCase()}`);
  const go = () => { way > 0 ? input.stepUp() : input.stepDown(); input.dispatchEvent(new Event('input', { bubbles: true })); };
  const stop = () => { clearTimeout(timer); watch?.abort(); };
  // At the end of the slider the button is not available, and the browser sends no click. Thus the next press must operate.
  const again = () => { held = true; go(); if (b.disabled) { held = false; stop(); } else timer = setTimeout(again, 90); };
  b.onpointerdown = e => {
    held = false; stop(); if (e.button) return;
    watch = new AbortController(); for (const type of ['pointerup', 'pointercancel', 'blur']) addEventListener(type, stop, { signal: watch.signal });
    timer = setTimeout(again, 450);
  };
  b.onpointerleave = stop;
  b.onclick = () => { if (!held) go(); held = false; };
  return b;
}
