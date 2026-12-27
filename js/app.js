import { Epub } from './epub.js';
import { Reader } from './reader.js';
import * as store from './store.js';
import { initFolder } from './folder.js';
import { initNotes } from './annotate.js';
import { initChat } from './chat.js';
import { initBridge, sharePage, sync } from './bridge.js';

const $ = s => document.querySelector(s), root = document.documentElement;
const FACES = {
  book: ['As published', 'inherit'],
  serif: ['Old style', '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",serif'],
  georgia: ['Georgia', 'Georgia,serif'],
  times: ['Times', '"Times New Roman",Times,serif'],
  sans: ['Sans', 'system-ui,sans-serif'],
  verdana: ['Verdana', 'Verdana,Geneva,sans-serif'],
};
const settings = { theme: matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light', view: 'single', font: 'serif', size: 19, leading: 1.6, margin: 'on' };
try { Object.assign(settings, JSON.parse(localStorage.quire || '{}')); } catch {}
const full = () => ({ ...settings, stack: (FACES[settings.font] || FACES.serif)[1] });

const reader = new Reader($('#stage'));
let book, bookId, back, covers = [], opening = 0;

let tt;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 5000); }

/* Settings */
for (const [k, [name, stack]] of Object.entries(FACES)) {
  const b = document.createElement('button'); b.value = k; b.textContent = name; b.style.fontFamily = stack; $('.faces').append(b);
}
function showSettings() {
  root.dataset.theme = settings.theme;
  $('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue(book ? '--page' : '--desk').trim();
  document.querySelectorAll('[data-set] button').forEach(b => b.setAttribute('aria-pressed', settings[b.parentElement.dataset.set] === b.value));
  $('#size').value = settings.size; $('#size-out').textContent = settings.size;
  $('#leading').value = settings.leading; $('#leading-out').textContent = settings.leading.toFixed(1);
  $('#smaller').disabled = settings.size <= 12; $('#larger').disabled = settings.size >= 36;
}
function set(change) {
  Object.assign(settings, change);
  localStorage.quire = JSON.stringify(settings);
  showSettings();
  if (book) reader.apply(full());
}
const resize = d => set({ size: Math.max(12, Math.min(36, settings.size + d)) });
document.querySelectorAll('[data-set]').forEach(g => g.onclick = e => { const b = e.target.closest('button'); if (b) set({ [g.dataset.set]: b.value }); });
$('#size').oninput = e => set({ size: +e.target.value });
$('#leading').oninput = e => set({ leading: +e.target.value });
$('#smaller').onclick = () => resize(-1); $('#larger').onclick = () => resize(1);

/* Panels */
const panels = { '#contents': '#b-toc', '#type': '#b-type' };
function panel(id) {
  let closed;
  for (const [p, b] of Object.entries(panels)) {
    const on = p === id && !$(p).classList.contains('on');
    if (!on && $(p).contains(document.activeElement)) closed = $(b);
    $(p).classList.toggle('on', on); $(p).inert = !on; $(b).setAttribute('aria-expanded', on);
  }
  closed?.focus();
  if (id === '#contents') $('#toc [aria-current]')?.scrollIntoView({ block: 'center' });
}
$('#b-toc').onclick = () => panel('#contents'); $('#b-type').onclick = () => panel('#type');
$('[data-close]').onclick = () => panel();
$('#stage').addEventListener('click', () => panel());

/* Reading */
async function openBook(id) {
  const job = ++opening;
  $('#library').hidden = true; $('#reader').hidden = false; $('#wait').hidden = false; $('#stage').classList.add('busy');
  $('#title').textContent = $('#chapter').textContent = ''; $('#toc').replaceChildren(); $('#undo').hidden = true; back = null;
  try {
    const [rec, blob] = await Promise.all([store.get(id), store.file(id)]);
    if (!rec || !blob) throw new Error('That book is no longer on this device.');
    const b = await Epub.open(blob);
    if (job !== opening) return b.close();
    book?.close(); book = b; bookId = id; document.title = `${b.title} · Quire`; $('#title').textContent = b.title;
    $('#toc').replaceChildren(...b.toc.map(t => {
      const li = document.createElement('li'), btn = document.createElement('button');
      btn.textContent = t.label; btn.style.paddingLeft = 12 + t.depth * 18 + 'px'; btn.disabled = t.index < 0;
      btn.onclick = () => { panel(); jump(() => reader.show(t.index, { hash: t.hash })); };
      li.append(btn); return li;
    }));
    showSettings(); notes.room(await store.notes(id));
    if (job !== opening) return;
    await reader.open(b, full(), rec.pos);
    if (job !== opening) return;
    await notes.load();
    store.patch(id, { opened: Date.now() });
  } catch (e) { if (job === opening) { leave(); fail(e); } }
}
function fail(e) { console.error(e); toast(e.message || 'Something went wrong with this book.'); }
function mark(pos) { back = pos; $('#undo').hidden = false; }
function jump(go) { mark(reader.position()); return go().catch(fail); }
function leave() {
  save(); notes.close(); chat.reset(); opening++; reader.job++; panel(); book?.close(); book = bookId = null; reader.shown = null;
  $('#reader').hidden = true; $('#library').hidden = false; document.title = 'Quire';
  if (document.fullscreenElement) document.exitFullscreen();
  if (location.hash) history.replaceState(null, '', location.pathname);
  showSettings(); shelf();
}
let st;
function save() {
  clearTimeout(st);
  if (book && reader.shown === book) return store.patch(bookId, { pos: reader.position(), pct: reader.progress() });
}
reader.addEventListener('loading', () => $('#stage').classList.add('busy'));
reader.addEventListener('moved', () => {
  $('#stage').classList.remove('busy'); $('#wait').hidden = true;
  const f = reader.progress(), k = reader.tocIndex();
  $('#pct').textContent = Math.round(f * 100) + '%'; $('#scrub').value = f * 1000;
  $('#prev').disabled = reader.atStart; $('#next').disabled = reader.atEnd;
  [...$('#toc').children].forEach((li, i) => i === k ? li.firstChild.setAttribute('aria-current', 'true') : li.firstChild.removeAttribute('aria-current'));
  $('#chapter').textContent = book?.toc[k]?.label || '';
  clearTimeout(st); st = setTimeout(save, 400);
});
reader.addEventListener('jump', e => mark(e.detail));
reader.addEventListener('middle', () => panel());
reader.addEventListener('key', e => keys(e.detail));
$('#home').onclick = () => location.hash ? location.hash = '' : leave();
$('#prev').onclick = () => reader.turn(-1); $('#next').onclick = () => reader.turn(1);
$('#undo').onclick = () => { const p = back; back = null; $('#undo').hidden = true; if (p) reader.show(p.i, p).catch(fail); };
$('#scrub').oninput = e => $('#pct').textContent = Math.round(e.target.value / 10) + '%';
$('#scrub').onchange = e => { const f = e.target.value / 1000; jump(() => reader.seek(f)); };
if (!document.fullscreenEnabled) $('#full').hidden = true;
const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen?.();
$('#full').onclick = fullscreen;
function keys(e) {
  if (!book || e.metaKey || e.ctrlKey || e.altKey || /^(input|textarea|select)$/.test(e.target.localName)) return;
  const onButton = e.target.closest?.('button');
  const act = { ArrowRight: () => reader.turn(1), PageDown: () => reader.turn(1), ArrowLeft: () => reader.turn(-1), PageUp: () => reader.turn(-1),
    ' ': onButton ? null : () => reader.turn(e.shiftKey ? -1 : 1), '+': () => resize(1), '=': () => resize(1), '-': () => resize(-1),
    f: fullscreen, t: () => panel('#contents'), m: pen, Escape: () => { if (!notes.close()) panel(); } }[e.key];
  if (act) { e.preventDefault(); act(); }
}
addEventListener('keydown', keys);
document.addEventListener('visibilitychange', () => document.hidden && save());
addEventListener('pagehide', save);
const route = () => { const id = location.hash.slice(1); if (id) { if (id !== bookId) { save(); openBook(id); } } else if (!$('#reader').hidden) leave(); };
addEventListener('hashchange', route);

/* Highlights, notes and AI */
let chosen = null, pt;
const chapterName = () => $('#chapter').textContent;
const notes = initNotes({
  reader, toast, jump, sync: () => sync(), layout: () => ({ on: settings.margin === 'on', double: settings.view === 'double' }), current: () => ({ id: bookId, book }), ask: a => { panel(); chat.open(a); },
  picked: a => { chosen = a; if (a) { panel(); $('#toast').hidden = true; } share(); },
});
const chat = initChat({
  toast, addNote: (a, text) => notes.addNote(a, text),
  context: a => ({ at: a, quote: a.quote, title: book.title, author: book.author, chapter: chapterName(), passage: reader.passage(a.s) }),
});
function share() {
  clearTimeout(pt);
  pt = setTimeout(() => { if (book && reader.shown === book) sharePage({ book_id: bookId, title: book.title, author: book.author, chapter: chapterName(), percent: Math.round(reader.progress() * 100), selected: chosen?.quote || null, page_text: reader.pageText() }); }, 500);
}
initBridge(async () => { await notes.load(); share(); });
reader.addEventListener('tap', e => { if (notes.close()) e.preventDefault(); });
reader.addEventListener('moved', share);
function pen() { reader.marking = !reader.marking; $('#pen').setAttribute('aria-pressed', reader.marking); if (reader.marking) toast('Tap a sentence to mark it. Swipe or use the arrows to turn pages.'); else notes.close(); }
$('#pen').onclick = pen; $('#b-chat').onclick = () => { panel(); chat.toggle(); };
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
  document.querySelectorAll('[data-tab]').forEach(x => x.setAttribute('aria-pressed', x === b));
  $('#toc').hidden = b.dataset.tab !== 'toc'; $('#notes-pane').hidden = b.dataset.tab !== 'notes';
});

/* Shelf */
async function shelf() {
  const books = (await store.list()).sort((a, b) => (b.opened || b.added) - (a.opened || a.added));
  covers.forEach(URL.revokeObjectURL); covers = [];
  $('#empty').hidden = books.length > 0;
  $('#shelf').replaceChildren(...books.map(b => {
    const el = (n, c, t) => Object.assign(document.createElement(n), { className: c || '', textContent: t || '' });
    const li = el('li'), open = el('button', 'open'), cover = el('span', 'cover', b.cover ? '' : b.title);
    if (b.cover) { const u = URL.createObjectURL(b.cover); covers.push(u); const img = el('img'); img.alt = ''; img.src = u; cover.classList.add('img'); cover.append(img); }
    open.append(cover, el('b', '', b.title), el('span', 'by', b.author)); open.onclick = () => location.hash = b.id;
    const bar = el('progress'); bar.value = b.pct || 0; bar.setAttribute('aria-label', 'Read');
    const del = el('button', 'del'); del.innerHTML = '<svg><use href="#i-bin"/></svg>'; del.title = 'Remove'; del.setAttribute('aria-label', `Remove ${b.title}`);
    del.onclick = async () => { if (confirm(`Remove “${b.title}”, your place, highlights and notes from this device?`)) {
      const t = Date.now(), gone = await store.notes(b.id);
      await store.putNotes(gone.map(n => ({ ...n, deleted: true, dirty: true, updated: Math.max(t, n.updated + 1) })));
      await store.remove(b.id); sync(); shelf();
    } };
    li.append(open, bar, del); return li;
  }));
}
async function addFiles(files) {
  let last, added = 0;
  for (const f of files) {
    try {
      const b = await Epub.open(f);
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()));
      const id = [...hash.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
      if (!await store.get(id)) await store.add({ id, title: b.title, author: b.author, cover: await b.cover(), added: Date.now(), pct: 0 }, new Blob([f], { type: 'application/epub+zip' }));
      last = id; added++;
    } catch (e) { console.error(e); toast(`${f.name}: ${e.message}`); }
  }
  if (added) navigator.storage?.persist?.();
  if (added === 1 && files.length === 1) location.hash = last; else await shelf();
  sync(); return last;
}
initFolder({ addFiles, toast, openId: id => location.hash = id });
document.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => $('#file').click());
$('#file').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await addFiles(f); };
$('#sample').onclick = async () => {
  try { const r = await fetch('books/quire-guide.epub'); if (!r.ok) throw 0; await addFiles([new File([await r.blob()], 'quire-guide.epub')]); }
  catch { toast('The guide could not be loaded. Check your connection and try again.'); }
};
let drag = 0;
const hasFiles = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { drag++; $('#drop').hidden = false; } });
addEventListener('dragleave', e => { if (hasFiles(e) && --drag <= 0) { drag = 0; $('#drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); drag = 0; $('#drop').hidden = true; if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });

/* PWA */
window.launchQueue?.setConsumer(async p => { if (p.files?.length) addFiles(await Promise.all(p.files.map(h => h.getFile()))); });
let prompt;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; $('#install').hidden = false; });
$('#install').onclick = () => { prompt?.prompt(); $('#install').hidden = true; };
navigator.serviceWorker?.register('sw.js').catch(console.error);

showSettings(); shelf().catch(fail); route();
