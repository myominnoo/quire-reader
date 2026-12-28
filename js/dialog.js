// The one dialog Quire uses for every question, in place of the browser's own pop-ups.
const $ = s => document.querySelector(s), box = $('#ask');
let settle = null;
// Resolves true for `yes`, 'other' for the third button, false for `no`, and undefined when closed without an answer.
const finish = yes => { box.close(); settle?.(yes); settle = null; };

// Resolves true when the reader agrees. act() runs inside the click and may return false to keep the dialog open.
// Leave out `yes` for a message with nothing to decide.
export function ask({ title, text, yes, no = 'Cancel', other, icon, act }) {
  settle?.(false);
  $('#ask-title').textContent = title; $('#ask-text').textContent = text;
  const go = $('#ask-yes'); go.hidden = !yes; go.replaceChildren(); $('#ask-no').textContent = no;
  $('#ask-other').hidden = !other; $('#ask-other').textContent = other || '';
  if (icon) go.innerHTML = `<svg><use href="#i-${icon}"/></svg>`;
  go.append(yes || '');
  go.onclick = async () => { if (act && await act() === false) return; finish(true); };
  if (!box.open) box.showModal(); if (other) go.focus();
  return new Promise(ok => settle = ok);
}
$('#ask-no').onclick = () => finish(false); $('#ask-other').onclick = () => finish('other');
box.oncancel = e => { e.preventDefault(); finish(); };
box.onclick = e => { if (e.target === box) finish(); };
addEventListener('hashchange', () => { if (box.open) finish(); });
