// One dialog for all questions, in place of the dialogs of the browser.
import { icon } from './icons.js';
let box, title, text, yes, no, other, settle = null, busy = false;

function build() {
  const make = (tag, cls, id) => { const e = document.createElement(tag); if (cls) e.className = cls; if (id) e.id = id; if (tag === 'button') e.type = 'button'; return e; };
  box = make('dialog', 'dialog ask'); title = make('h2', '', 'ui-ask-title'); text = make('p', '', 'ui-ask-text');
  other = make('button', 'quiet other'); no = make('button', 'quiet'); yes = make('button', 'solid');
  const part = make('section'), ends = make('div', 'ends'); ends.append(other, no, yes); part.append(title, text, ends); box.append(part);
  box.setAttribute('aria-labelledby', title.id); box.setAttribute('aria-describedby', text.id);
  no.onclick = () => finish(false); other.onclick = () => finish('other');
  // Escape must give an answer to the code that waits.
  box.oncancel = e => { e.preventDefault(); finish(); };
  box.onclick = e => { if (e.target === box) finish(); };
  addEventListener('hashchange', () => { if (box.open) finish(); });
  document.body.append(box);
}
function finish(answer) { box.close(); settle?.(answer); settle = null; }

// Gives true for `yes`, 'other' for the third button, false for `no`, and undefined when the person closes the dialog without an answer.
// act() runs in the click. If it returns false, the dialog stays open. Do not give `yes` for a message without a decision.
export function ask({ title: head, text: body = '', yes: go, no: stop = 'Cancel', other: third, icon: sign, act }) {
  if (!box) build();
  settle?.(false); busy = false;
  title.textContent = head; text.textContent = body; text.hidden = !body;
  yes.hidden = !go; yes.replaceChildren(...sign ? [icon(sign)] : [], go || ''); no.textContent = stop;
  other.hidden = !third; other.textContent = third || '';
  return new Promise(done => {
    settle = done;
    yes.onclick = async () => {
      if (busy) return; busy = true;
      // A different question can replace this one while act() runs.
      try { if (act && await act() === false || settle !== done) return; finish(true); } finally { if (settle === done || !settle) busy = false; }
    };
    if (!box.open) box.showModal(); if (third) yes.focus();
  });
}
ask.isOpen = () => !!box?.open;
