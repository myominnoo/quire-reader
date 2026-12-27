// Finds every EPUB and PDF under a folder the reader picks. Books are read in place and only copied to the shelf when opened.
import { openBook, BOOK } from './book.js';
import * as store from './store.js';
import { ask } from './dialog.js';
const $ = s => document.querySelector(s);

export function initFolder({ addFiles, toast, changed, listed }) {
  const native = () => 'showDirectoryPicker' in window, input = $('#dir');
  let folder = null, live = new Map(), scan = 0, working = false;
  if (!native() && !('webkitdirectory' in input)) document.querySelectorAll('[data-dir]').forEach(b => b.hidden = true);

  async function* walk(dir, base = '') {
    for await (const h of dir.values()) {
      if (h.name.startsWith('.')) continue;
      if (h.kind === 'directory') yield* walk(h, base + h.name + '/');
      else if (BOOK.test(h.name)) yield [base + h.name, h];
    }
  }
  // Notes are written beside the books, so ask for both; reading alone is enough to open a book.
  async function allowed() {
    const o = { mode: 'readwrite' }, h = folder.handle, had = await h.queryPermission(o) === 'granted';
    if (!had && await h.requestPermission(o) === 'granted') changed();
    return await h.queryPermission({ mode: 'read' }) === 'granted';
  }
  // A small copy of the cover, so a folder of large books stays quick to show.
  async function thumb(blob) {
    if (!blob) return null;
    try {
      const m = await createImageBitmap(blob, { resizeWidth: 360, resizeQuality: 'high' }), c = Object.assign(document.createElement('canvas'), { width: m.width, height: m.height });
      c.getContext('2d').drawImage(m, 0, 0); m.close(); return await new Promise(ok => c.toBlob(ok, 'image/webp', .82));
    } catch { return null; }
  }
  async function run(name, handle, source) {
    const job = ++scan, old = new Map((folder?.files || []).map(f => [f.path, f])), files = [], seen = new Map();
    working = true; listed(); status(`Scanning ${name}…`);
    try {
      const todo = [];
      for await (const [path, get] of source) { todo.push([path, get]); if (todo.length % 25 === 0) status(`Found ${todo.length} books…`); }
      let done = 0;
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let next; (next = todo.pop()) && job === scan;) {
          const [path, get] = next, rec = { path, title: path.split('/').pop().replace(BOOK, ''), author: '' };
          try {
            const f = get.getFile ? await get.getFile() : get, was = old.get(path);
            if (!get.getFile) seen.set(path, f);
            Object.assign(rec, { size: f.size, time: f.lastModified });
            if (was && was.size === rec.size && was.time === rec.time && !was.error && 'cover' in was) Object.assign(rec, was);
            else { const b = await openBook(f, { name: path.split('/').pop(), metaOnly: true }); try { rec.title = b.title; rec.author = b.author; rec.cover = await thumb(await b.cover()); } finally { b.close(); } if (was?.book && was.size === rec.size) rec.book = was.book; }
          } catch (e) { rec.error = e.message || 'This file could not be read.'; }
          files.push(rec);
          if (++done % 10 === 0) status(`Read ${done} books…`);
        }
      }));
      if (job !== scan) return;
      files.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
      folder = { name, handle, files }; live = seen;
      await store.setKv('folder', folder);
    } catch (e) { console.error(e); toast(`The folder could not be scanned: ${e.message}`); }
    if (job === scan) { working = false; draw(); if (handle) await changed(); }
  }
  const status = t => { $('#folder').classList.toggle('scanning', working); $('#folder-info').hidden = !t; $('#folder-info').textContent = t; };
  function draw() {
    const n = folder?.files.length;
    status(!folder ? 'Choose the folder where you keep your EPUBs and PDFs. Your notes are saved there too.' : `${n} book${n === 1 ? '' : 's'}`);
    $('#rescan').hidden = $('#forget').hidden = !folder; $('#pick-dir span').textContent = folder ? 'Change' : 'Choose folder'; $('#pick-dir use').setAttribute('href', folder ? '#i-folder-pen' : '#i-folder-open');
    listed();
  }
  async function open(f) {
    let file = live.get(f.path);
    if (folder.handle) {
      if (!await allowed()) return toast('Quire needs permission to read that folder.');
      const parts = f.path.split('/'), name = parts.pop(); let d = folder.handle;
      for (const p of parts) d = await d.getDirectoryHandle(p);
      file = await (await d.getFileHandle(name)).getFile();
    }
    if (!file) return toast('Choose the folder again to open new books from it.');
    f.book = await addFiles([file]);
    await store.setKv('folder', folder);
  }
  async function pick() {
    if (!native()) return input.click();
    try { const h = await showDirectoryPicker({ id: 'quire-books', mode: 'readwrite' }); await run(h.name, h, walk(h)); return true; }
    catch (e) { if (e.name !== 'AbortError') toast(e.message); }
  }
  input.onchange = () => {
    const fs = [...input.files].filter(f => BOOK.test(f.name) && !f.webkitRelativePath.split('/').some(p => p.startsWith('.')));
    const name = input.files[0]?.webkitRelativePath.split('/')[0] || 'Folder';
    input.value = '';
    run(name, null, fs.map(f => [f.webkitRelativePath.split('/').slice(1).join('/'), f]));
  };
  document.querySelectorAll('[data-dir]').forEach(b => b.onclick = pick);
  $('#rescan').onclick = async () => { if (!folder?.handle) return pick(); if (await allowed()) run(folder.name, folder.handle, walk(folder.handle)); };
  $('#forget').onclick = async () => {
    if (!await ask({ title: `Forget “${folder.name}”?`, text: 'Its books leave your library, except the ones you have opened. Nothing in the folder is changed, including your notes.', yes: 'Forget', icon: 'folder-x' })) return;
    scan++; working = false; folder = null; live.clear(); await store.setKv('folder'); draw(); changed();
  };
  const loaded = store.kv('folder').then(f => { folder = f || null; draw(); }).catch(console.error);

  /* Where notes are saved */
  // 'granted', 'prompt' (chosen, but the browser wants a fresh yes), 'none', or 'unsupported'
  async function access() {
    await loaded;
    if (!native()) return 'unsupported';
    if (!folder?.handle) return 'none';
    return await folder.handle.queryPermission({ mode: 'readwrite' }) === 'granted' ? 'granted' : 'prompt';
  }
  // Call from a click. Asks for whatever is missing.
  async function ready() {
    const now = await access();
    if (now === 'granted') return true;
    if (now === 'prompt') { await allowed(); if (await access() === 'granted') return true; toast(`Notes were not saved. Quire needs permission to change files in “${folder.name}”.`); return false; }
    const title = 'Where should your notes go?';
    if (now === 'unsupported') { await ask({ title, text: 'This browser can’t save files into a folder, so this note was not saved. Open Quire in Chrome or Edge on a computer to keep notes.', no: 'OK' }); return false; }
    return await ask({ title, text: 'Quire saves highlights and notes as Markdown files in a folder you choose, named after each book. Pick the folder where you keep your books and each file goes beside its book.',
      yes: 'Choose folder', no: 'Not now', icon: 'folder-open', act: async () => !!await pick() }) && await access() === 'granted';
  }
  const clean = t => t.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120) || 'Book';
  // The book's own path in the folder, or its file name at the top level when it came from elsewhere.
  async function path(id, rec, book) {
    const size = (await store.file(id))?.size, name = rec?.name;
    const same = folder.files.filter(f => f.size === size && f.title === book.title);
    return (folder.files.find(f => f.book === id) || same.find(f => f.path.split('/').pop() === name) || same[0])?.path || clean((name || book.title).replace(BOOK, '')) + (book.fixed ? '.pdf' : '.epub');
  }
  return { access, ready, path, open, files: () => folder?.files || [], busy: () => working, root: () => folder.handle, name: () => folder?.name };
}
