// Keeps each book's highlights and notes in a Markdown file in the reader's own folder, named after the book's own file.
// The file is the only saved copy. Every change reads it afresh, so edits made in another app are kept.
import * as store from './store.js';
import * as shelf from './shelf.js';
import { markdown, HEAD, INTRO, LOST, REST, unescape } from './export.js';
import { COLORS } from './reader.js';
import { BOOK } from './book.js';

export const owner = text => {
  try { return JSON.parse(text.match(/^\ufeff?<!-- quire-notes (\{.*\}) -->/)?.[1] || 'null'); } catch { return null; }
};

// Returns the notes, plus any text the reader wrote around them, which is moved to the end instead of being lost.
function parse(text, book) {
  text = text.replace(/\r\n/g, '\n');
  const cut = text.indexOf(REST),
    bad = () =>
      new Error(
        'Quire could not read part of this book’s notes file, so it was left unchanged. Undo recent edits to its “<!-- quire” lines.'
      );
  if (cut < 0) throw bad();
  const main = text.slice(0, cut), notes = [], ids = new Set();
  const spare = main.replace(/<!-- quire (\{.*\}) -->\n([\s\S]*?)<!-- \/quire -->/g, (_, json, body) => {
    let d;
    try { d = JSON.parse(json); } catch { throw bad(); }
    const lines = body.split('\n'), quote = [];
    while (lines.length && !lines[0].trim()) lines.shift();
    while (/^>/.test(lines[0] || '')) quote.push(lines.shift().replace(/^>\s?/, ''));
    if (body.includes('<!-- quire {') || !quote.length || typeof d.id !== 'string') throw bad();
    if (ids.has(d.id)) d.id = crypto.randomUUID();
    ids.add(d.id);
    const placed = [d.i, d.s, d.e].every(Number.isInteger) && d.i >= 0 && d.i < book.spine.length && d.e > d.s;
    notes.push({
      ...d,
      i: placed ? d.i : null,
      color: COLORS.includes(d.color) ? d.color : 'amber',
      quote: quote.join(' ').trim(),
      note: unescape(lines.join('\n').trim())
    });
    return '';
  });
  if (/<!-- \/?quire /.test(spare)) throw bad();
  const known = new Set([
    `# ${book.title}`,
    book.author,
    INTRO,
    LOST,
    ...book.toc.map(t => `## ${t.label}`)
  ].map(t => t.replace(/\s+/g, ' ').trim()));
  const extra = spare.split('\n').filter(
    l =>
      l.trim()
        && !known.has(l.replace(/\s+/g, ' ').trim())
        && !l.includes(HEAD)
        && !/^- (Page .*|Before the first numbered page), \d+% through the book$|^- Location: `(epubcfi\(.*\)|#page=\d+)`$/.test(l.trim())
  );
  return { notes, tail: [text.slice(cut + REST.length).trim(), extra.join('\n')].filter(Boolean).join('\n\n') };
}

export function noteFiles(folder) {
  async function at(path, create) {
    const parts = path.split('/'), name = parts.pop();
    let d = folder.root();
    try {
      for (const p of parts) d = await d.getDirectoryHandle(p);
      return await d.getFileHandle(name, { create: !!create });
    } catch (e) {
      if (!create && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null;
      throw e;
    }
  }
  // The notes file for a book. A file of that name which is not Quire's is never touched; another name is used.
  async function target(id, book) {
    const rec = await shelf.get(id), stem = (await folder.path(id, rec, book)).replace(BOOK, '');
    const names = [stem + '.md', `${stem} (Quire notes).md`, ...[2, 3, 4, 5].map(n => `${stem} (Quire notes ${n}).md`)];
    for (const path of new Set([rec?.notesFile, ...names].filter(Boolean))) {
      const h = await at(path);
      if (!h) {
        if (names.includes(path)) return { path, text: '' };
        continue;
      }
      const f = await h.getFile(), text = await f.text(), who = owner(text);
      if (
        !text.trim() || who?.book === id || (who && who.title === book.title && (who.type === 'pdf') === !!book.fixed)
      ) return { path, text, time: f.lastModified, moved: !!who && who.book !== id };
    }
    throw new Error(`Quire found no free name for the notes file “${stem}.md”.`);
  }
  async function read(id, book) {
    const t = await target(id, book), got = t.text.trim() ? parse(t.text, book) : { notes: [], tail: '' };
    // The book's file itself was replaced: find each quotation again.
    if (t.moved) got.notes.forEach(n => {
      n.i = null;
      delete n.lost;
    });
    return { ...t, ...got };
  }
  const stamps = new Map();
  // change(notes) returns the new list, or nothing to leave the file alone.
  const update = (id, book, change) => navigator.locks.request('quire-notes-' + id, async () => {
    const now = await read(id, book), next = change(now.notes);
    if (next) {
      const text = await markdown(book, next, { id, tail: now.tail }),
        h = await at(now.path, true),
        w = await h.createWritable();
      try {
        await w.write(text);
        await w.close();
      } catch (e) {
        await w.abort().catch(() => {});
        throw e;
      }
      now.time = (await h.getFile()).lastModified;
      const rec = await shelf.get(id);
      if (rec && rec.notesFile !== now.path) await shelf.patch(id, { notesFile: now.path });
    } else if (now.text.trim()) {
      const rec = await shelf.get(id);
      if (rec && rec.notesFile !== now.path) await shelf.patch(id, { notesFile: now.path });
    }
    stamps.set(id, now.time);
    return next || now.notes;
  });
  // Moves notes that older versions kept in the browser, and removes them there once they are safely in the file.
  async function load(id, book) {
    const old = await store.notes(id), keep = old.filter(n => !n.deleted);
    const notes = await update(id, book, list => {
      const add = keep.filter(n => !list.some(x => x.id === n.id));
      return add.length ? [...list, ...add] : null;
    });
    if (old.length) {
      const saved = new Set((await read(id, book)).notes.map(n => n.id));
      if (keep.every(n => saved.has(n.id))) await store.dropNotes(old.map(n => n.id));
    }
    return notes;
  }
  async function changed(id, book) {
    const { time } = await target(id, book);
    return time !== stamps.get(id);
  }
  // Every book's notes, for the library. Reads only; a file that is missing or damaged is skipped.
  async function all() {
    const open = await folder.access() === 'granted', old = (await store.allNotes()).filter(n => !n.deleted), out = [];
    for (const r of await shelf.list()) {
      let notes = old.filter(n => n.book === r.id);
      if (open && r.notesFile) try {
        const h = await at(r.notesFile), text = h ? await (await h.getFile()).text() : '';
        if (text.trim() && owner(text)?.book === r.id) {
          const got = parse(text, { title: r.title, author: r.author, toc: [], spine: { length: Infinity } }).notes;
          notes = [...got, ...notes.filter(n => !got.some(x => x.id === n.id))];
        }
      } catch (e) { console.warn(r.notesFile, e); }
      if (notes.length) out.push(
        { id: r.id, title: r.title, notes: notes.sort((a, b) => (a.i ?? 1e9) - (b.i ?? 1e9) || a.s - b.s) }
      );
    }
    return out.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  }
  return { load, update, changed, all };
}
