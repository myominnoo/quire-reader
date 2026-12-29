// The reader's books folder. Books are read and opened in place; what Quire knows about them is kept there too (vault.js).
// Browsers that cannot write to a folder list its books and keep a copy of each one that is opened.
import { $, $$ } from './dom.js';
import { openBook, BOOK } from './book.js';
import * as store from './store.js';
import * as vault from './vault.js';
import * as prefs from './prefs.js';
import * as time from './time.js';
import { recover } from './mover.js';
import { fileAt, free, write, mark, nameOf, stemOf, find, dirAt } from './disk.js';
import { ask } from '../lib/shared-ui/js/index.js';
// Kinds Quire can file and rename but not open.
const OTHER = /\.(mobi|azw3?|fb2|djvu|cbz|cbr)$/i;
export const INBOX = 'Inbox', ARCHIVE = 'Archive';
const usable = n => BOOK.test(n) || OTHER.test(n),
  stored = p => p.startsWith(ARCHIVE + '/'),
  waiting = p => p.startsWith(INBOX + '/');

export function initFolder({ addFiles, toast, changed, listed, openId, arrived }) {
  const native = () => 'showDirectoryPicker' in window, input = $('#dir');
  let folder = null, live = new Map(), index = new Map(), scan = 0, working = false, mounting = null;
  if (!native() && !('webkitdirectory' in input)) $$('[data-dir]').forEach(b => b.hidden = true);
  vault.onTrouble(toast);

  async function* walk(dir, base = '') {
    for await (const h of dir.values()) {
      if (h.name.startsWith('.')) continue;
      if (h.kind === 'directory') yield* walk(h, base + h.name + '/');
      else if (usable(h.name)) yield [base + h.name, h];
    }
  }
  const granted = async h => await h.queryPermission({ mode: 'readwrite' }) === 'granted';
  // Reads what Quire keeps in the folder, and finishes anything a closed window left half done.
  function mount() {
    if (vault.vault.on) return Promise.resolve();
    return mounting ??= (async () => {
      await vault.mount(folder.handle);
      const mended = await recover(folder.handle);
      if (mended) toast('Quire was closed while moving books. It has checked them; see History in Organise.');
      await prefs.load();
      await time.load().catch(console.error);
    })().finally(() => { mounting = null; });
  }
  // Asks for permission to read and change the folder. Call it from a click.
  async function allowed() {
    const h = folder.handle, had = await granted(h);
    if (!had && await h.requestPermission({ mode: 'readwrite' }) !== 'granted') return false;
    const first = !vault.vault.on;
    await mount();
    if (first) {
      changed();
      scanAgain();
    }
    return true;
  }
  // A small copy of the cover, so a folder of large books stays quick to show.
  async function thumb(blob) {
    if (!blob) return null;
    try {
      const m = await createImageBitmap(blob, { resizeWidth: 360, resizeQuality: 'high' }),
        c = Object.assign(document.createElement('canvas'), { width: m.width, height: m.height });
      c.getContext('2d').drawImage(m, 0, 0);
      m.close();
      return await new Promise(ok => c.toBlob(ok, 'image/webp', .82));
    } catch { return null; }
  }
  // Title, author and cover, from an earlier scan when the file is unchanged.
  async function look(path, f, was) {
    const rec = { path, title: stemOf(nameOf(path)), author: '', size: f.size, time: f.lastModified };
    if (
      was && was.size === rec.size && was.time === rec.time && !was.error && 'cover' in was
    ) return { ...was, path, title: was.title === stemOf(nameOf(was.path)) ? rec.title : was.title };
    if (OTHER.test(path)) return { ...rec, cover: null, shut: true };
    if (stored(path)) return rec;
    try {
      const b = await openBook(f, { name: nameOf(path), metaOnly: true });
      try {
        rec.title = b.title;
        rec.author = b.author;
        rec.lang = b.lang;
        rec.cover = await thumb(await b.cover());
      } finally { b.close(); }
      if (was?.book && was.size === rec.size) rec.book = was.book;
    } catch (e) { rec.error = e.message || 'This file could not be read.'; }
    return rec;
  }
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true });
  const keep = () => {
    index = new Map((folder?.files || []).map(f => [f.path, f]));
    return store.setKv('folder', folder || undefined);
  };
  async function run(name, handle, source, quiet) {
    const job = ++scan,
      was = folder?.files || [],
      old = new Map(was.map(f => [f.path, f])),
      same = new Map(was.map(f => [`${f.size}|${f.time}`, f])),
      files = [],
      seen = new Map();
    working = !quiet;
    if (!quiet) {
      listed();
      status(`Scanning ${name}…`);
    }
    try {
      const todo = [];
      for await (const [path, get] of source) {
        todo.push([path, get]);
        if (!quiet && todo.length % 25 === 0) status(`Found ${todo.length} books…`);
      }
      let done = 0;
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let next; (next = todo.pop()) && job === scan;) {
          const [path, get] = next;
          try {
            const f = get.getFile ? await get.getFile() : get;
            if (!get.getFile) seen.set(path, f);
            files.push(await look(path, f, old.get(path) || same.get(`${f.size}|${f.lastModified}`)));
          } catch (e) {
            files.push(
              { path, title: stemOf(nameOf(path)), author: '', error: e.message || 'This file could not be read.' }
            );
          }
          if (!quiet && ++done % 10 === 0) status(`Read ${done} books…`);
        }
      }));
      if (job !== scan) return;
      const fresh = files.filter(f => waiting(f.path) && !old.has(f.path));
      folder = { name, handle, files: files.sort(byTitle) };
      live = seen;
      await keep();
      if (handle) {
        await adopt();
        if (quiet && fresh.length) arrived?.(fresh);
      }
    } catch (e) {
      console.error(e);
      if (!quiet) toast(`The folder could not be scanned: ${e.message}`);
    }
    if (job === scan) {
      working = false;
      draw();
      if (handle) await changed();
    }
  }
  // Books an older version copied into the browser are the folder's own again, once the two are known to be identical.
  async function adopt() {
    for (const r of await store.list()) {
      const blob = await store.file(r.id);
      if (!blob) continue;
      for (const f of folder.files.filter(f => f.size === blob.size && BOOK.test(f.path))) {
        const now = vault.entry(f.path), file = await fileOf(f.path);
        if (now?.id !== r.id && await mark(file) !== r.id) continue;
        const mine = {
          id: r.id,
          size: file.size,
          time: file.lastModified,
          notesFile: r.notesFile,
          ...(now?.opened || 0) < (r.opened || 1) && { pos: r.pos, pct: r.pct, count: r.count, opened: r.opened }
        };
        await vault.update(d => { d.books[f.path] = { ...d.books[f.path], ...JSON.parse(JSON.stringify(mine)) }; });
        await store.remove(r.id);
        break;
      }
    }
  }
  const status = t => {
    $('#folder').classList.toggle('scanning', working);
    $('#folder-info').hidden = !t;
    $('#folder-info').textContent = t;
  };
  const books = () => (folder?.files || []).filter(f => !stored(f.path));
  function draw() {
    const n = books().length;
    status(
      !folder
        ? 'Choose the folder where you keep your books. Your notes and reading places are saved there too.'
        : `${n} book${n === 1 ? '' : 's'}`
    );
    $('#rescan').hidden = !folder;
    $('#folder').classList.toggle('bare', !folder);
    $('#pick-dir span').hidden = !!folder;
    for (const k of ['title', 'aria-label']) $('#pick-dir').setAttribute(
      k,
      folder ? 'Choose another folder' : 'Choose folder'
    );
    $('#pick-dir use').setAttribute('href', folder ? '#i-folder-pen' : '#i-folder-open');
    listed();
  }
  const fileOf = async path => (await fileAt(folder.handle, path)).getFile();
  // The fingerprint of a book in the folder. Read once, then remembered until the file changes.
  async function identify(f) {
    const file = await fileOf(f.path), e = vault.entry(f.path);
    if (e?.id && e.size === file.size && e.time === file.lastModified) return e.id;
    const id = await mark(file);
    vault.note(f.path, { id, size: file.size, time: file.lastModified });
    return id;
  }
  async function open(f) {
    if (folder.handle) {
      if (!await allowed()) return toast('Quire needs permission to open books in that folder.');
      return openId(await identify(f));
    }
    const file = live.get(f.path);
    if (!file) return toast('Choose the folder again to open new books from it.');
    f.book = await addFiles([file], { here: true });
    await keep();
  }
  async function pick() {
    if (!native()) return input.click();
    try {
      const h = await showDirectoryPicker({ id: 'quire-books', mode: 'readwrite' }),
        same = folder?.handle && await folder.handle.isSameEntry(h);
      if (!same) {
        if (folder) await time.away();
        await vault.unmount();
        folder = { name: h.name, handle: h, files: [] };
      }
      await mount();
      await run(h.name, h, walk(h));
      setTimeout(() => { if (!ask.isOpen() && !$('#library').hidden) offer().catch(console.error); }, 500);
      return true;
    } catch (e) {
      if (e.name !== 'AbortError') {
        console.error(e);
        toast(e.message);
      }
    }
  }
  async function scanAgain(quiet = true) {
    if (folder?.handle && vault.vault.on && !working) await run(folder.name, folder.handle, walk(folder.handle), quiet);
  }

  // Copies files into the Inbox. A file already in the folder is not copied again. Gives [{ path, had }].
  /* Books coming in */
  async function take(files) {
    if (!await allowed()) {
      toast(`Quire needs permission to add books to “${folder.name}”.`);
      return [];
    }
    const out = [];
    for (const f of files) try {
      if (!usable(f.name)) throw new Error('Quire keeps EPUB, PDF and other ebook files.');
      if (BOOK.test(f.name)) (await openBook(f, { metaOnly: true })).close();
      let had = null, id = null;
      for (const x of folder.files.filter(x => x.size === f.size)) {
        id ??= await mark(f);
        if (await mark(await fileOf(x.path)) === id) {
          had = x.path;
          break;
        }
      }
      if (!had) {
        const path = await free(folder.handle, `${INBOX}/${f.name}`);
        await write(folder.handle, path, f);
        const copy = await fileOf(path);
        if (copy.size !== f.size) throw new Error('It was not copied completely.');
        folder.files.push(await look(path, copy));
        out.push({ path });
      } else out.push({ path: had, had: true });
    } catch (e) {
      console.error(e);
      toast(`${f.name}: ${e.message}`);
    }
    folder.files.sort(byTitle);
    await keep();
    draw();
    return out;
  }
  // Moves books this browser still keeps into the folder. Each copy is checked before the browser's one goes.
  async function bringIn() {
    if (!await allowed()) return 0;
    let n = 0;
    for (const r of await store.list()) try {
      const blob = await store.file(r.id),
        ext = r.type === 'pdf' ? '.pdf' : '.epub',
        path = await free(folder.handle, `${INBOX}/${clean((r.name || r.title).replace(BOOK, ''))}${ext}`);
      await write(folder.handle, path, blob);
      const file = await fileOf(path);
      if (await mark(file) !== r.id) throw new Error('The copy did not match.');
      const { pos, pct, count, opened, notesFile } = r;
      await vault.update(d => {
        d.books[path] = JSON.parse(
          JSON.stringify({ id: r.id, size: file.size, time: file.lastModified, pos, pct, count, opened, notesFile })
        );
      });
      folder.files.push(await look(path, file));
      await store.remove(r.id);
      n++;
    } catch (e) {
      console.error(e);
      toast(`${r.title}: ${e.message}`);
    }
    folder.files.sort(byTitle);
    await keep();
    draw();
    return n;
  }
  async function offer() {
    const n = (await store.list()).length;
    if (!n) return;
    await ask(
      {
        title: `Move ${n === 1 ? 'one book' : `${n} books`} into “${folder.name}”?`,
        text: `Quire keeps ${n === 1 ? 'it' : 'them'} in this browser now. ${n === 1 ? 'It goes' : 'They go'} into the folder’s Inbox with your reading place, and each copy is checked before the browser’s one is removed.`,
        yes: 'Move',
        no: 'Not now',
        icon: 'inbox',
        act: async () => { await bringIn(); }
      }
    );
  }
  // New, renamed or removed files, noticed while Quire is open.
  let looking = false;
  async function watch(all) {
    if (looking || working || document.hidden || !folder?.handle || !vault.vault.on) return;
    looking = true;
    try {
      let base = folder.handle, head = '';
      if (!all) {
        try {
          base = await dirAt(folder.handle, INBOX);
          head = INBOX + '/';
        } catch { return; }
      }
      const now = new Set(), had = folder.files.filter(f => f.path.startsWith(head));
      for await (const [p] of walk(base, head)) now.add(p);
      let news = had.length !== now.size || had.some(f => !now.has(f.path));
      for (const f of had) if (!news && f.error && waiting(f.path)) {
        const x = await fileOf(f.path);
        news = x.size !== f.size || x.lastModified !== f.time;
      }
      if (news) {
        looking = false;
        await scanAgain();
      }
    } catch (e) { console.warn(e); } finally { looking = false; }
  }
  setInterval(() => watch(false), 8000);
  addEventListener('focus', () => watch(true));
  // Files Quire moved itself: [[from, to]].
  async function moved(list) {
    for (const [from, to] of list) {
      const f = folder.files.find(f => f.path === from);
      if (!f) continue;
      if (f.title === stemOf(nameOf(from))) f.title = stemOf(nameOf(to));
      f.path = to;
    }
    await keep();
    draw();
    await changed();
    // Restored books may never have been read.
    if (folder.files.some(f => !stored(f.path) && !('cover' in f) && !f.error)) scanAgain();
  }

  input.onchange = () => {
    const fs = [...input.files].filter(
      f => BOOK.test(f.name) && !f.webkitRelativePath.split('/').some(p => p.startsWith('.'))
    );
    const name = input.files[0]?.webkitRelativePath.split('/')[0] || 'Folder';
    input.value = '';
    run(name, null, fs.map(f => [f.webkitRelativePath.split('/').slice(1).join('/'), f]));
  };
  $$('[data-dir]').forEach(b => b.onclick = pick);
  $('#rescan').onclick = async () => {
    if (!folder?.handle) return pick();
    try { if (await allowed()) await scanAgain(false); } catch (e) { toast(e.message); }
  };
  // Forget: a clean start for this browser. What is in the folder is saved first and then left alone.
  $('#forget').onclick = async () => {
    const n = (await store.list()).length,
      notes = (await store.allNotes()).some(x => !x.deleted),
      lost = n || notes
        ? ` ${n ? many(n) : 'Some notes'}${n && notes ? ', and some notes,' : ''} kept only in this browser will be deleted for good.${native() ? ' To keep them, choose Cancel and move them into the folder in Organise.' : ''}`
        : '';
    if (
      !await ask(
        {
          title: `Forget “${folder.name}” and reset Quire?`,
          text: `This clears everything Quire keeps in this browser: the folder, settings, AI connection, API keys, covers and the offline copy.${lost} Nothing in the folder is changed.${folder.handle ? ' Choose it again to get your books, notes, reading places and settings back.' : ''}`,
          yes: 'Forget and reset',
          icon: 'folder-x'
        }
      )
    ) return;
    try {
      await prefs.push();
      await time.flush();
      await vault.flush();
      if (vault.unsaved()) return toast(
        'Your last reading place could not be saved in the folder, so nothing was cleared. Try again.'
      );
      scan++;
      await vault.unmount();
      await store.wipe();
      location.replace(location.pathname);
    } catch (e) {
      console.error(e);
      toast(e.message);
    }
  };
  const many = n => n === 1 ? 'One book' : `${n} books`;
  const loaded = (async () => {
    folder = await store.kv('folder') || null;
    await vault.preview();
    index = new Map((folder?.files || []).map(f => [f.path, f]));
    if (folder?.handle && await granted(folder.handle)) {
      try {
        await mount();
        setTimeout(scanAgain, 600);
      } catch (e) {
        toast(e.name === 'NotFoundError' ? 'Your books folder has moved or was deleted. Choose it again.' : e.message);
      }
    }
    draw();
  })().catch(e => {
    console.error(e);
    draw();
  });

  /* Where notes are saved */
  // 'granted', 'prompt' (chosen, but the browser wants a fresh yes), 'none', or 'unsupported'
  async function access() {
    await loaded;
    if (!native()) return 'unsupported';
    if (!folder?.handle) return 'none';
    return vault.vault.on && await granted(folder.handle) ? 'granted' : 'prompt';
  }
  // Call from a click. Asks for whatever is missing.
  async function ready() {
    const now = await access();
    if (now === 'granted') return true;
    if (now === 'prompt') {
      try {
        if (await allowed()) return true;
        toast(`Quire needs permission to use “${folder.name}”.`);
      } catch (e) { toast(e.message); }
      return false;
    }
    const title = 'Where should your notes go?';
    if (now === 'unsupported') {
      await ask(
        {
          title,
          text: 'This browser can’t save files into a folder, so this note was not saved. Open Quire in Chrome or Edge on a computer to keep notes.',
          no: 'OK'
        }
      );
      return false;
    }
    return await ask(
      {
        title,
        text: 'Quire saves highlights and notes as Markdown files in a folder you choose, named after each book. Pick the folder where you keep your books and each file goes beside its book.',
        yes: 'Choose folder',
        no: 'Not now',
        icon: 'folder-open',
        act: async () => !!await pick()
      }
    )
      && await access() === 'granted';
  }
  const clean = t =>
    t.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120)
      || 'Book';
  // The book's own path in the folder, or its file name at the top level when it is kept in the browser.
  const path = async (id, rec, book) =>
    rec?.path || clean((rec?.name || book.title).replace(BOOK, '')) + (book.fixed ? '.pdf' : '.epub');
  // Before a page opens by its address alone, the browser may want a click.
  async function wake() {
    if (await access() !== 'prompt') return true;
    return ask(
      {
        title: `Open “${folder.name}”?`,
        text: 'Your books are in this folder. The browser asks you to allow it again each time Quire starts, unless you choose “Allow on every visit”.',
        yes: 'Allow',
        no: 'Not now',
        icon: 'folder-open',
        act: () => allowed().catch(e => {
          toast(e.message);
          return false;
        })
      }
    );
  }
  return {
    access,
    ready,
    wake,
    path,
    open,
    take,
    bringIn,
    moved,
    identify,
    stored,
    waiting,
    loaded,
    file: fileOf,
    find: p => find(folder.handle, p),
    info: p => index.get(p),
    all: () => folder?.files || [],
    files: () => books().filter(f => !f.shut),
    busy: () => working,
    root: () => folder?.handle,
    name: () => folder?.name,
    kept: () => store.list(),
    dirs: () => [
      ...new Set(books().map(f => f.path).filter(p => p.includes('/')).map(p => p.split('/').slice(0, -1).join('/')))
    ].filter(d => d !== INBOX && !d.startsWith(INBOX + '/')).sort()
  };
}
