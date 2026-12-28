// The library: every book on the shelf and in the chosen folder in one grid, plus all saved notes.
import * as store from './store.js';
import { rich } from './text.js';
import { flip } from './motion.js';
import { ask } from './dialog.js';
const $ = s => document.querySelector(s);
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

// What each kind of book is called, and its icon.
const KINDS = { epub: { name: 'EPUB', icon: 'book-text' }, pdf: { name: 'PDF', icon: 'file-text' } };

// Drawn covers for books without a picture. The title picks the colours and shape, so a book always looks the same.
const INKS = [['#b8452a', '#fff4ea', '#8f2f1a'], ['#24594f', '#eaf6ee', '#34715f'], ['#1f3f66', '#eaf2fb', '#3d6d9e'], ['#d8a63c', '#35230a', '#b9811d'], ['#4b3673', '#f3ecff', '#7a5fb0'], ['#262b33', '#eef2f5', '#5b8f7d'], ['#8b1e2d', '#ffecec', '#5f0f1c'], ['#e8dfcf', '#2f261b', '#c98f5b'], ['#5d6e38', '#fbfdef', '#4f5f2d'], ['#8fb0c4', '#14242f', '#5f889f'], ['#c98aa0', '#321320', '#a8627b']];
const SHAPES = ['M0 190C50 150 90 230 200 170V300H0z', 'M0 210L60 130L100 190L140 110L200 200V300H0z', 'M0 180H200V200H0zM0 220H200V232H0zM0 252H200V260H0z', 'M100 110A70 70 0 10100 250A70 70 0 10100 110zM100 135A45 45 0 11100 225A45 45 0 11100 135z', 'M60 130H140V210H60z', 'M0 300C20 200 60 160 100 150C140 160 180 200 200 300z', 'M20 150H60V300H20zM70 180H120V300H70zM130 130H180V300H130z', 'M100 300C60 240 60 180 100 110C140 180 140 240 100 300z'];
function drawn(title, author) {
  let h = 7; for (const c of title + author) h = (h * 31 + c.codePointAt(0)) >>> 0;
  const [bg, fg, art] = INKS[h % INKS.length], box = el('span', 'cover');
  box.style.cssText = `background:${bg};color:${fg}`;
  box.innerHTML = `<svg viewBox="0 0 200 300" preserveAspectRatio="none" aria-hidden="true"><path fill="${art}" d="${SHAPES[(h >>> 8) % SHAPES.length]}"/></svg>`;
  box.append(el('b', '', title), el('small', '', author)); return box;
}

export function initLibrary({ folder, savedNotes, openId, openNote, toast }) {
  const view = { place: 'all', status: 'all', sort: 'recent', q: '' };
  if (['recent', 'title', 'author'].includes(localStorage.quireSort)) view.sort = localStorage.quireSort;
  let items = [], notes = null, job = 0, clicked = null; const urls = new Map(), tiles = new Map();
  // An unchanged cover keeps its address, so it does not blink when the library is read again.
  function picture(key, blob) {
    const had = urls.get(key); if (had?.size === blob.size) return had.url;
    if (had) URL.revokeObjectURL(had.url);
    const url = URL.createObjectURL(blob); urls.set(key, { url, size: blob.size }); return url;
  }

  // Reads the shelf and folder again. A folder book that has been opened is the same item as its copy on the shelf.
  async function refresh() {
    const mine = ++job, recs = await store.list();
    if (mine !== job) return;
    const left = new Map(recs.map(r => [r.id, r]));
    const files = folder.files().map(f => {
      const rec = left.get(f.book) || [...left.values()].find(r => r.name === f.path.split('/').pop() && r.title === f.title && r.author === f.author);
      if (rec) left.delete(rec.id);
      return { rec, file: f };
    });
    items = [...[...left.values()].map(rec => ({ rec })), ...files].map(({ rec, file }) => ({
      rec, file, key: rec?.id || file.path, title: rec?.title || file.title, author: rec?.author || file?.author || '',
      cover: rec?.cover || file?.cover, pct: rec?.pct || 0, begun: !!rec?.opened, type: rec?.type || (/\.pdf$/i.test(file?.path) ? 'pdf' : 'epub'), when: rec ? rec.opened || rec.added : 0, path: file?.path }));
    const keys = new Set(items.map(b => b.key)); for (const [k, u] of urls) if (!keys.has(k)) { URL.revokeObjectURL(u.url); urls.delete(k); }
    tiles.clear(); notes = null;
    if (view.place.startsWith('dir:') && !places().includes(view.place)) view.place = 'all';
    draw();
  }
  const tops = () => [...new Set(folder.files().filter(f => f.path.includes('/')).map(f => f.path.split('/')[0]))].sort(natural);
  const places = () => folder.name() ? ['dir:', ...tops().map(t => `dir:${t}/`)] : [];

  function go(change) {
    Object.assign(view, change); $('#library').classList.remove('menu'); $('#b-menu').setAttribute('aria-expanded', false);
    draw(); $('#shelf-scroll').scrollTop = 0;
  }
  function sidebar() {
    const now = view.place === 'all' && view.status === 'reading' ? 'reading' : view.place;
    document.querySelectorAll('#side-nav [data-place]').forEach(b => b.setAttribute('aria-current', b.dataset.place === now));
    $('#folder-dirs').replaceChildren(...places().map(p => {
      const li = el('li'), b = el('button'); b.innerHTML = `<svg><use href="#i-folder${p === view.place ? '-open' : ''}"/></svg>`;
      b.append(el('span', '', p.slice(4, -1) || folder.name())); b.setAttribute('aria-current', p === view.place);
      if (p !== 'dir:') b.classList.add('sub');
      b.onclick = () => go({ place: p, status: 'all' }); li.append(b); return li;
    }));
    document.querySelectorAll('[data-status]').forEach(b => b.setAttribute('aria-pressed', b.dataset.status === view.status));
    $('#status').hidden = view.place === 'notes'; $('#sort').value = view.sort;
  }
  const has = (q, ...texts) => texts.join(' ').toLowerCase().includes(q);
  function draw() {
    sidebar();
    const q = view.q.trim().toLowerCase(), inNotes = view.place === 'notes', dir = view.place.startsWith('dir:') ? view.place.slice(4) : null;
    const list = inNotes ? [] : items.filter(b => (dir == null || b.path?.startsWith(dir)) && (view.status === 'all' || (view.status === 'done' ? b.pct >= .995 : b.begun && b.pct < .995)) && (!q || has(q, b.title, b.author, b.path)));
    const by = { recent: (a, b) => b.when - a.when, author: (a, b) => natural(a.author || '\uffff', b.author || '\uffff'), title: () => 0 }[view.sort];
    list.sort((a, b) => by(a, b) || natural(a.title, b.title));
    const bare = !items.length && !folder.busy();
    $('#empty').hidden = !bare || inNotes;
    flip($('#shelf'), 'key', () => $('#shelf').replaceChildren(...list.map(b => { if (!tiles.has(b.key)) tiles.set(b.key, tile(b)); return tiles.get(b.key); })));
    const say = bare || inNotes || list.length ? '' : q ? 'No books match.' : folder.busy() ? 'Reading your folder…' : view.status === 'done' ? 'Books you finish appear here.' : view.status === 'reading' ? 'Books you have started appear here.' : 'No books found here.';
    $('#none').textContent = say; $('#none').hidden = !say;
    if (inNotes || q) allNotes(q, inNotes); else { $('#all-notes').hidden = true; }
  }
  function tile(b) {
    const li = el('li'), open = el('button', 'open'); let cover; li.dataset.key = b.key;
    if (b.cover) {
      cover = el('span', 'cover'); const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.src = picture(b.key, b.cover);
      img.onerror = () => cover.replaceWith(drawn(b.title, b.author)); cover.append(img);
    } else cover = drawn(b.title, b.author);
    const kind = KINDS[b.type];
    open.title = [b.title, b.author, kind.name].filter(Boolean).join('\n'); open.setAttribute('aria-label', [b.title, b.author, kind.name].filter(Boolean).join(', '));
    const bar = el('progress'); bar.value = b.pct; bar.setAttribute('aria-label', 'Read');
    const about = el('div', 'about'), type = el('span'); type.innerHTML = `<svg aria-hidden="true"><use href="#i-${kind.icon}"/></svg>${kind.name}`; type.setAttribute('aria-hidden', true);
    about.append(type, bar); open.append(cover); li.append(open, about);
    if (b.file?.error && !b.rec) { open.disabled = true; li.append(el('p', 'error', b.file.error)); }
    open.onclick = () => { clicked = open.firstChild; return b.rec ? openId(b.rec.id) : folder.open(b.file).catch(e => { console.error(e); toast(e.name === 'NotFoundError' ? 'That file has moved. Rescan the folder.' : e.message); }); };
    if (b.rec) {
      const del = el('button', 'del g'); del.innerHTML = '<svg><use href="#i-trash-2"/></svg>'; del.title = 'Remove from library'; del.setAttribute('aria-label', `Remove ${b.title} from the library`);
      del.onclick = () => remove(b); li.append(del);
    }
    return li;
  }
  async function remove(b) {
    const old = await store.notes(b.rec.id);
    const kept = old.some(n => !n.deleted) ? 'Its notes have not been moved to a folder yet and will be deleted.' : 'Its notes file, if it has one, stays in your folder.';
    if (!await ask({ title: `Remove “${b.title}”?`, text: `This removes Quire’s copy and your place in the book. ${b.file ? 'The file in your folder is not touched. ' : ''}${kept}`, yes: 'Remove', icon: 'trash-2' })) return;
    await store.dropNotes(old.map(n => n.id)); await store.remove(b.rec.id); refresh();
  }

  /* Notes from every book */
  async function allNotes(q, alone) {
    const mine = job, box = $('#all-notes');
    let got; try { got = await (notes ??= savedNotes()); } catch (e) { console.error(e); got = []; }
    if (mine !== job || q !== view.q.trim().toLowerCase() || alone !== (view.place === 'notes')) return;
    const found = got.map(b => ({ ...b, notes: b.notes.filter(n => !q || has(q, n.quote, n.note, b.title)) })).filter(b => b.notes.length);
    const wait = alone && await folder.access() === 'prompt';
    box.hidden = !alone && !found.length;
    const parts = found.flatMap(b => [el('h3', '', b.title), ...b.notes.map(n => {
      const c = el('button', 'note'), t = el('q', '', n.quote); c.dataset.tone = n.color; c.append(t);
      if (n.note) c.append(rich(el('span'), n.note));
      c.onclick = () => openNote(b.id, n.id); return c;
    })]);
    if (wait) {
      const p = el('p', 'soft', `Allow access to “${folder.name()}” to show the notes saved there.`), a = el('button', 'solid', 'Allow');
      a.onclick = () => folder.ready(); parts.unshift(p, a);
    } else if (!parts.length) parts.push(el('p', 'soft', q ? 'No notes match.' : 'Sentences you highlight and notes you write while reading appear here.'));
    box.replaceChildren(el('h2', '', 'Notes'), ...parts);
  }

  document.querySelectorAll('#side-nav [data-place]').forEach(b => b.onclick = () => go(b.dataset.place === 'reading' ? { place: 'all', status: 'reading' } : { place: b.dataset.place, status: 'all' }));
  document.querySelectorAll('[data-status]').forEach(b => b.onclick = () => go({ status: b.dataset.status }));
  $('#find').oninput = e => { view.q = e.target.value; draw(); };
  $('#sort').onchange = e => { localStorage.quireSort = e.target.value; go({ sort: e.target.value }); };
  $('#b-menu').onclick = () => $('#b-menu').setAttribute('aria-expanded', $('#library').classList.toggle('menu'));
  $('#shelf-scroll').onclick = () => { if ($('#library').classList.contains('menu')) $('#b-menu').click(); };
  $('#library').onkeydown = e => { if (e.key === 'Escape' && $('#library').classList.contains('menu')) { $('#b-menu').click(); $('#b-menu').focus(); } };
  // The cover on screen for a book, so it can turn into the page and back.
  function cover(id) {
    const c = clicked?.isConnected ? clicked : tiles.get(id)?.querySelector('.cover'); clicked = null;
    const r = c?.isConnected && c.getBoundingClientRect(); return r && r.width && r.bottom > 0 && r.top < innerHeight ? c : null;
  }
  // Has that cover ready to draw. Call it before a transition starts, because images do not load during one.
  const ready = id => {
    const img = tiles.get(id)?.querySelector('.cover img'); if (!img) return;
    img.loading = 'eager'; return Promise.race([img.decode().catch(() => {}), new Promise(ok => setTimeout(ok, 150))]);
  };
  return { refresh, cover, ready };
}
