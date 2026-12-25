// Lists every EPUB under a folder the reader picks. Books are read in place and only copied to the shelf when opened.
import { Epub } from './epub.js';
import * as store from './store.js';
const $ = s => document.querySelector(s);

export function initFolder({ addFiles, openId, toast }) {
  const native = () => 'showDirectoryPicker' in window, input = $('#dir');
  let folder = null, live = new Map(), scan = 0;
  if (!native() && !('webkitdirectory' in input)) { $('#pick-dir').hidden = true; return; }

  async function* walk(dir, base = '') {
    for await (const h of dir.values()) {
      if (h.name.startsWith('.')) continue;
      if (h.kind === 'directory') yield* walk(h, base + h.name + '/');
      else if (/\.epub$/i.test(h.name)) yield [base + h.name, h];
    }
  }
  async function allowed() {
    const o = { mode: 'read' }, h = folder.handle;
    return await h.queryPermission(o) === 'granted' || await h.requestPermission(o) === 'granted';
  }
  async function run(name, handle, source) {
    const job = ++scan, old = new Map((folder?.files || []).map(f => [f.path, f])), files = [], seen = new Map();
    status(`Scanning ${name}…`);
    try {
      const todo = [];
      for await (const [path, get] of source) { todo.push([path, get]); if (todo.length % 25 === 0) status(`Found ${todo.length} EPUBs…`); }
      let done = 0;
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let next; (next = todo.pop()) && job === scan;) {
          const [path, get] = next, rec = { path, title: path.split('/').pop().replace(/\.epub$/i, ''), author: '' };
          try {
            const f = get.getFile ? await get.getFile() : get, was = old.get(path);
            if (!get.getFile) seen.set(path, f);
            Object.assign(rec, { size: f.size, time: f.lastModified });
            if (was && was.size === rec.size && was.time === rec.time && !was.error) Object.assign(rec, was);
            else { const b = await Epub.open(f, true); rec.title = b.title; rec.author = b.author; }
          } catch (e) { rec.error = e.message || 'This file could not be read.'; }
          files.push(rec);
          if (++done % 10 === 0) status(`Read ${done} EPUBs…`);
        }
      }));
      if (job !== scan) return;
      files.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
      folder = { name, handle, files }; live = seen;
      await store.setKv('folder', folder);
    } catch (e) { console.error(e); toast(`The folder could not be scanned: ${e.message}`); }
    if (job === scan) draw();
  }
  const status = t => { $('#folder').hidden = false; $('#folder-info').textContent = t; };
  function draw() {
    $('#folder').hidden = !folder;
    if (!folder) return;
    const n = folder.files.length, q = $('#folder-find').value.trim().toLowerCase();
    $('#folder h2').textContent = folder.name;
    $('#folder-info').textContent = n ? `${n} EPUB${n === 1 ? '' : 's'}, including subfolders` : 'No EPUBs found in this folder or its subfolders.';
    $('#folder-find').hidden = n < 8;
    const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
    $('#folder-list').replaceChildren(...folder.files.filter(f => !q || `${f.title} ${f.author} ${f.path}`.toLowerCase().includes(q)).map(f => {
      const li = make('li', '', ''), about = make('div', '', ''), b = make('button', 'quiet', 'Open');
      about.append(make('b', '', f.title), make('span', '', f.error || [f.author, f.path].filter(Boolean).join(' · ')));
      b.setAttribute('aria-label', `Open ${f.title}`); b.disabled = !!f.error;
      b.onclick = () => open(f).catch(e => { console.error(e); toast(e.name === 'NotFoundError' ? 'That file has moved. Rescan the folder.' : e.message); });
      li.append(about, b); return li;
    }));
  }
  async function open(f) {
    if (f.book && await store.get(f.book)) return openId(f.book);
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
    try { const h = await showDirectoryPicker({ id: 'quire-books', mode: 'read' }); await run(h.name, h, walk(h)); }
    catch (e) { if (e.name !== 'AbortError') toast(e.message); }
  }
  input.onchange = () => {
    const fs = [...input.files].filter(f => /\.epub$/i.test(f.name) && !f.webkitRelativePath.split('/').some(p => p.startsWith('.')));
    const name = input.files[0]?.webkitRelativePath.split('/')[0] || 'Folder';
    input.value = '';
    run(name, null, fs.map(f => [f.webkitRelativePath.split('/').slice(1).join('/'), f]));
  };
  $('#pick-dir').onclick = pick;
  $('#rescan').onclick = async () => { if (!folder?.handle) return pick(); if (await allowed()) run(folder.name, folder.handle, walk(folder.handle)); };
  $('#forget').onclick = async () => { scan++; folder = null; live.clear(); await store.setKv('folder'); draw(); };
  $('#folder-find').oninput = draw;
  store.kv('folder').then(f => { folder = f || null; draw(); }).catch(console.error);
}
