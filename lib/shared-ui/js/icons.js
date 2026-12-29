// Icons. The symbols must be in the same page as the <use> elements, so this file adds them to the page one time.
const SVG = 'http://www.w3.org/2000/svg';
let ready;

// Adds the symbols. A symbol whose ID is already in the page is not added again. Call it early if your HTML contains <use href="#i-name">.
export function loadIcons() {
  return ready ??= (async () => {
    const answer = await fetch(new URL('../icons.svg', import.meta.url));
    if (!answer.ok) throw new Error(`The icons did not load (${answer.status}).`);
    const file = new DOMParser().parseFromString(await answer.text(), 'image/svg+xml'), box = document.createElementNS(SVG, 'svg');
    box.setAttribute('hidden', ''); box.setAttribute('aria-hidden', 'true');
    for (const s of file.querySelectorAll('symbol')) if (!document.getElementById(s.id)) box.append(document.importNode(s, true));
    if (box.childElementCount) document.body.prepend(box);
  })().catch(e => { ready = undefined; console.warn(e); });
}

// Returns an <svg> element that shows one icon, for example icon('check').
export function icon(name) {
  loadIcons();
  const svg = document.createElementNS(SVG, 'svg'), use = document.createElementNS(SVG, 'use');
  svg.setAttribute('aria-hidden', 'true'); use.setAttribute('href', `#i-${name}`); svg.append(use); return svg;
}
