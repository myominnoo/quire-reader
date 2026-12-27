// Names of keys on Mac and Windows, and the list of shortcuts. What each one does is in keys() in app.js.
const $ = s => document.querySelector(s), box = $('#keys');
export const mac = /mac|iphone|ipad/i.test(navigator.userAgentData?.platform || navigator.platform);
const LIST = [
  ['Reading', [
    ['Next page', '→', 'Space'], ['Previous page', '←', 'Shift+Space'],
    ['Next chapter', 'Shift+→'], ['Previous chapter', 'Shift+←'],
    ['Start of the book', mac ? 'Mod+↑' : 'Mod+Home'], ['End of the book', mac ? 'Mod+↓' : 'Mod+End'],
    ['Back to the library', mac ? 'Mod+[' : 'Alt+←'],
  ]],
  ['Page', [
    ['Larger text', 'Mod++'], ['Smaller text', 'Mod+-'], ['Usual text size', 'Mod+0'],
    ['Text settings', 'Mod+,'], ['Day, Sepia or Night', 'L'], ['Full screen', 'F'],
  ]],
  ['Panels', [['Contents', 'T'], ['Notes', 'N'], ['Ask AI', 'A'], ['Close', 'Esc']]],
  ['Sentences', [
    ['Pen on or off', 'M'], ['Highlight the selection', 'H'], ['Write a note on it', 'N'], ['Ask AI about it', 'A'], ['Copy it', 'Mod+C'],
  ]],
  ['Library', [['Search', 'Mod+F', '/'], ['Add an EPUB', 'Mod+O']]],
  ['Anywhere', [['Show this list', 'Mod+/', '?']]],
];
const CAPS = mac ? { Mod: '⌘', Shift: '⇧', '-': '−' } : { Mod: 'Ctrl', '-': '−' };

// The key as it is named above: letters in lower case, and by position on keyboards that type another alphabet.
export function named(e) {
  if (e.key.length > 1) return e.key;
  const plain = /^Key([A-Z])$/.exec(e.code);
  return (plain && !/[\x21-\x7e]/.test(e.key) ? plain[1] : e.key).toLowerCase();
}
// The platform's own modifier, alone: Command on a Mac, Ctrl elsewhere.
export const mod = e => (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey;

function row([what, ...ways]) {
  const li = document.createElement('li'), span = document.createElement('span'), keys = document.createElement('span'); span.textContent = what;
  ways.forEach((way, i) => {
    if (i) keys.append(' or ');
    for (const k of way.split(/\+(?=.)/)) { const cap = document.createElement('kbd'); cap.textContent = CAPS[k] || k; keys.append(cap); }
  });
  li.append(span, keys); return li;
}
$('#keys-list').append(...LIST.map(([name, rows]) => {
  const part = document.createElement('section'), h = document.createElement('h3'), ul = document.createElement('ul');
  h.textContent = name; ul.append(...rows.map(row)); part.append(h, ul); return part;
}));
export const shortcuts = () => box.open ? box.close() : box.showModal();
$('#keys-close').onclick = () => box.close();
box.onclick = e => { if (e.target === box) box.close(); };
addEventListener('hashchange', () => box.close());
document.querySelectorAll('[data-keys]').forEach(b => b.onclick = shortcuts);
