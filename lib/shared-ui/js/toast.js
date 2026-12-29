// A short message at the bottom of the window.
let box, words, button, timer;

function build() {
  box = Object.assign(document.createElement('div'), { className: 'toast', role: 'status', hidden: true });
  words = document.createElement('span'); button = Object.assign(document.createElement('button'), { type: 'button', hidden: true });
  box.append(words, button);
}
// An open modal dialog covers the page and blocks clicks outside it. Thus the toast goes into the dialog and into the top layer.
function put() {
  const dialog = document.activeElement?.closest('dialog:modal') || [...document.querySelectorAll('dialog:modal')].at(-1), home = dialog || document.body;
  box.popover = null; if (box.parentNode !== home) home.append(box);
  if (!dialog) { box.hidden = false; return; }
  box.popover = 'manual'; box.hidden = false; box.showPopover();
  // When the dialog closes, the message moves to the page and stays visible.
  dialog.addEventListener('close', () => { if (box.parentNode !== dialog) return; if (box.hidden) { box.popover = null; document.body.append(box); } else put(); }, { once: true });
}

// The second argument is optional. It adds a button, for example { label: 'Undo', run }.
export function toast(message, action) {
  if (!box) build();
  put();
  words.textContent = message; button.hidden = !action; button.textContent = action?.label || '';
  button.onclick = action ? () => { toast.hide(); action.run(); } : null;
  clearTimeout(timer); timer = setTimeout(toast.hide, action ? 9000 : 5000);
}
toast.hide = () => { clearTimeout(timer); if (box) box.hidden = true; };
