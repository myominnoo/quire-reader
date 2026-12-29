// Highlights and notes: the small bar beside a sentence, the markers on the page, and the Notes panel.
import { $, el } from './dom.js';
import * as store from './store.js';
import * as shelf from './shelf.js';
import { COLORS } from './reader.js';
import { noteFiles } from './notefile.js';
import { markdown } from './export.js';
import { rich } from './text.js';
import { ask as decide, flip } from '../lib/shared-ui/js/index.js';

export function initNotes({ reader, current, ask, jump, toast, sync, picked, markers, reveal, folder, look }) {
  let notes = [], active = null; // active: a stored note, or a fresh { i, s, e, quote }
  const bar = $('#mark'), box = $('#note-text');
  const live = () => notes.filter(n => !n.deleted);
  const placed = () => live().filter(n => n.i != null);
  const paint = () => {
    reader.setMarks(placed(), active);
    margin();
  };
  const beside = () => !$('#side').hidden && !$('#notes-pane').hidden;

  // Small markers at the page's edge, level with sentences that have a note.
  const rail = $('#margin');
  function margin() {
    const y0 = rail.getBoundingClientRect().top;
    let y = 0;
    const here = !markers() || !reader.flow
      ? []
      : placed()
        .filter(n => n.note && reader.shows(n.i))
        .map(n => ({ n, at: reader.spot(n.s, n.e, n.i) }))
        .filter(x => x.at && x.at.bottom > y0)
        .sort((a, b) => a.at.top - b.at.top);
    rail.replaceChildren(...here.map(({ n, at }) => {
      const b = el('button', 'dot', '');
      b.dataset.tone = n.color;
      b.title = 'Read note';
      b.setAttribute('aria-label', `Read note: ${n.note.slice(0, 60)}`);
      b.onclick = () => open(n);
      y = Math.max(y, at.top - y0);
      b.style.top = y + 'px';
      y += 34;
      return b;
    }));
  }
  addEventListener('resize', () => { if (current().book) margin(); });

  const files = noteFiles(folder);
  let source = 'none', saved = '';
  // The saved notes of a book; from the browser only while an older version's notes still wait to be moved.
  async function peek(id, book) {
    source = await folder.access();
    return source === 'granted'
      ? files.load(id, book).finally(
        async () => { if (current().id === id) saved = (await shelf.get(id))?.notesFile || ''; }
      )
      : (await store.notes(id)).filter(n => !n.deleted);
  }
  function prompt() {
    const ask = source === 'prompt'
      ? `Allow access to “${folder.name()}” to show and save your notes.`
      : source === 'none' && notes.length
      ? 'Choose a folder to keep your notes as Markdown files.'
      : '';
    $('#need').hidden = !ask;
    $('#need span').textContent = ask;
    $('#need-go').textContent = source === 'prompt' ? 'Allow' : 'Choose folder';
  }
  $('#need-go').onclick = () => folder.ready();
  $('#need-no').onclick = () => { $('#need').hidden = true; };
  async function load() {
    const { id, book } = current();
    if (!id) {
      notes = [];
      $('#need').hidden = true;
      return close();
    }
    let got;
    try { got = await peek(id, book); } catch (e) {
      console.error(e);
      toast(e.message);
      got = [];
    }
    if (current().id !== id) return;
    notes = got;
    prompt();
    if (active?.id) active = notes.find(n => n.id === active.id) || null;
    if (!active) bar.hidden = true;
    paint();
    list();
    if (source !== 'granted') return;
    // Notes written by an AI tool arrive as a quotation only; find where they belong.
    const found = new Map();
    for (const n of notes.filter(n => n.i == null && !n.lost)) {
      const at = await book.find(n.quote, reader.index).catch(() => null);
      if (current().id !== id) return;
      found.set(n.id, at || { lost: true });
    }
    if (found.size) await change(all => all.map(n => found.has(n.id) ? { ...n, ...found.get(n.id) } : n));
    sync();
  }
  // Applies a change to the notes file and shows the result.
  async function change(edit) {
    const { id, book } = current();
    try {
      const next = await files.update(id, book, edit);
      if (current().id === id) {
        notes = next;
        saved = (await shelf.get(id))?.notesFile || '';
        paint();
        list();
      }
      return true;
    } catch (e) {
      console.error(e);
      toast(
        e.name === 'NotFoundError'
          ? 'The notes folder has moved or was deleted. Choose it again in the library.'
          : e.name === 'NotAllowedError'
          ? 'Quire no longer has permission to save in that folder.'
          : `Not saved. ${e.message}`
      );
      return false;
    }
  }
  async function refresh() {
    const { id, book } = current();
    if (!id || await folder.access() !== 'granted') return;
    if (source !== 'granted' || await files.changed(id, book).catch(() => false)) await load();
  }
  async function save(edits) {
    const base = active, { id } = current(), t = Date.now();
    if (!base) return false;
    if (await folder.access() !== 'granted' && !await folder.ready()) return false;
    if (source !== 'granted') await load();
    if (current().id !== id) return false;
    const n = { color: 'amber', note: '', created: t, id: crypto.randomUUID(), by: 'me', ...base, ...edits };
    active = n;
    reader.setMarks([...placed().filter(x => x.id !== n.id), ...(n.deleted ? [] : [n])], n.deleted ? null : n);
    state();
    const ok = await change(all => {
      const was = all.find(x => x.id === n.id), rest = all.filter(x => x.id !== n.id);
      return n.deleted ? rest : [...rest, { ...n, ...was, ...edits, updated: Math.max(t, (was?.updated || 0) + 1) }];
    });
    if (active === n) active = ok ? notes.find(x => x.id === n.id) || null : base;
    paint();
    state();
    if (ok) sync();
    return ok;
  }
  function state() {
    bar.querySelectorAll('[data-color]').forEach(
      b => b.setAttribute('aria-pressed', active?.color === b.dataset.color)
    );
    $('#mark-del').hidden = !active?.id;
    $('#mark-note span').textContent = active?.note ? 'Edit note' : 'Note';
    rich($('#note-view'), active?.note || '');
  }
  function open(a) {
    active = a;
    box.value = a.note || '';
    bar.hidden = false;
    look(a);
    state();
    paint();
    edit(false);
    $('#note-view').scrollTop = 0;
    place();
    picked(a);
  }
  function place() {
    const at = active && reader.shows(active.i) && reader.spot(active.s, active.e, active.i);
    if (!at) return;
    const w = bar.offsetWidth, h = bar.offsetHeight, top = at.top - h - 10;
    bar.style.left = Math.max(12, Math.min(innerWidth - w - 12, at.x - w / 2)) + 'px';
    bar.style.top = Math.max(76, Math.min(innerHeight - h - 90, top >= 76 ? top : at.bottom + 10)) + 'px';
  }
  function edit(on, focus = true) {
    $('#note-form').hidden = !on;
    $('#note-view').hidden = on || beside() || !active?.note;
    bar.classList.toggle('editing', on);
    if (on && focus) {
      place();
      box.focus();
    }
  }
  function close() {
    if (bar.hidden && !active) return false;
    if (bar.contains(document.activeElement)) document.activeElement.blur();
    active = null;
    bar.hidden = true;
    reader.doc?.getSelection()?.removeAllRanges();
    paint();
    picked(null);
    return true;
  }
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.dataset.color = c;
    b.title = `Highlight ${c}`;
    b.setAttribute('aria-label', b.title);
    b.onclick = () => save({ color: c });
    $('#colors').append(b);
  }
  $('#mark-note').onclick = () => {
    edit($('#note-form').hidden);
    place();
  };
  $('#mark-ask').onclick = () => {
    const a = active;
    close();
    ask(a);
  };
  $('#mark-copy').onclick = () =>
    navigator.clipboard.writeText(active.quote).then(
      () => toast('Copied'),
      () => toast('Copying is blocked in this browser.')
    );
  $('#mark-del').onclick = async () => {
    const { id, note } = active;
    if (note && !await decide({
      title: 'Delete this highlight?',
      text: 'Its note is deleted too, here and in your notes file.',
      yes: 'Delete',
      icon: 'trash-2'
    })) return;
    // The notes may have been read again while the question was open.
    if (active?.id === id && await save({ deleted: true })) close();
  };
  $('#note-form').onsubmit = async e => {
    e.preventDefault();
    if (await save({ note: box.value.trim() })) close();
  };

  /* The Notes panel: this page first, then the rest of the book. */
  const expanded = new Set();
  function list() {
    const { book } = current(),
      all = live().sort((a, b) => (a.i ?? 1e9) - (b.i ?? 1e9) || a.s - b.s),
      focus = document.activeElement?.closest?.('#notes [data-id]')?.dataset.id;
    $('#export').hidden = !all.length;
    $('#notes-empty').hidden = all.length > 0;
    $('#notes-file').textContent = source === 'granted' && saved && all.length
      ? `Saved in ${folder.name()}/${saved}`
      : '';
    if (!book) return $('#notes').replaceChildren();
    const seen = n => reader.shows(n.i) && reader.shown === book && !!reader.spot(n.s, n.e, n.i);
    const here = all.filter(seen), rest = all.filter(n => !here.includes(n));
    flip($('#notes'), 'id', () => {
      $('#notes').replaceChildren(
        ...here.length ? [el('h3', '', 'On this page'), ...here.map(n => card(n, true))] : [],
        ...rest.length
          ? [el('h3', '', here.length ? 'Elsewhere in this book' : 'In this book'), ...rest.map(n => card(n, false))]
          : []
      );
      for (const c of $('#notes').querySelectorAll('.card')) trim(c);
    });
    if (focus) $(`#notes [data-id="${CSS.escape(focus)}"] button`)?.focus();
  }
  function trim(c) {
    const p = c.querySelector('p'), m = c.querySelector('.more');
    if (p && p.offsetHeight && !c.classList.contains('full')) m.hidden = p.scrollHeight <= p.clientHeight + 1;
  }
  function card(n, here) {
    const box = el('article', 'card', ''), go = el('button', 'go', ''), row = el('div', 'row', '');
    box.dataset.tone = n.color;
    box.dataset.id = n.id;
    // On its own page the highlight is in view, so the card needs only the note.
    const bare = here && n.note;
    if (bare) go.textContent = 'Show';
    else go.append(el('q', '', n.quote));
    go.className = bare ? '' : 'go';
    go.setAttribute('aria-label', `Go to: ${n.quote.slice(0, 80)}`);
    go.disabled = n.i == null;
    const visit = async () => {
      reveal();
      if (!here) await jump(() => reader.show(n.i, { c: n.s }));
      else reader.reveal?.(n.i, n.s, n.e);
      open(n);
    };
    go.onclick = visit;
    if (!bare) box.append(go);
    if (n.note) {
      const p = rich(el('p', '', ''), n.note), more = el('button', 'more', ''), change = el('button', '', 'Edit');
      const show = on => {
        box.classList.toggle('full', on);
        more.textContent = on ? 'Show less' : 'Show more';
        more.setAttribute('aria-expanded', on);
      };
      show(expanded.has(n.id));
      more.onclick = () => {
        const on = !expanded.has(n.id);
        on ? expanded.add(n.id) : expanded.delete(n.id);
        flip($('#notes'), 'id', () => show(on));
      };
      change.onclick = async () => {
        await visit();
        edit(true);
      };
      change.disabled = n.i == null;
      row.append(more, change, ...bare ? [go] : []);
      box.append(p, row);
    }
    const extra = [
      n.lost && 'This quotation was not found in the book.',
      n.by === 'ai' && 'Added by an AI tool'
    ].filter(Boolean).join(' ');
    if (extra) box.append(el('small', '', extra));
    // Pointing at a card shows which passage it belongs to.
    if (here) {
      const point = on => { if (!active) reader.setMarks(placed(), on ? n : null); };
      box.onpointerenter = () => point(true);
      box.onpointerleave = () => point(false);
    }
    return box;
  }
  $('#export').onclick = async e => {
    const { book } = current(),
      rows = live().sort((a, b) => (a.i ?? 1e9) - (b.i ?? 1e9) || a.s - b.s),
      button = e.currentTarget;
    button.disabled = true;
    try {
      const md = await markdown(book, rows), a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
      a.download = `${book.title.replace(/[\\/:*?"<>|]/g, '')} notes.md`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (err) {
      console.error(err);
      toast('The notes could not be exported.');
    }
    button.disabled = false;
  };
  reader.addEventListener(
    'pick',
    e => open(live().find(n => n.i === e.detail.i && n.s === e.detail.s && n.e === e.detail.e) || e.detail)
  );
  reader.addEventListener('hit', e => {
    const n = notes.find(n => n.id === e.detail);
    if (n) open(n);
  });
  let last;
  reader.addEventListener('moved', () => {
    const at = `${reader.index}:${reader.page}`;
    // A resize keeps the bar with its sentence; a page turn dismisses it.
    if (active && at !== last && !reader.anchor) close();
    last = at;
    paint();
    list();
    if (active) place();
  });
  // A zoomed page moved under the bar and the markers.
  reader.addEventListener('scrolled', () => {
    margin();
    if (active) place();
  });
  return {
    load,
    peek,
    close,
    list,
    place,
    all: files.all,
    go: async id => {
      const n = live().find(n => n.id === id);
      if (n?.i != null) {
        await jump(() => reader.show(n.i, { c: n.s }));
        open(n);
      }
    },
    addNote: (a, note) => {
      const old = live().find(n => a.id ? n.id === a.id : n.i === a.i && n.s === a.s && n.e === a.e);
      active = old || a;
      return save({ note: [old?.note, note].filter(Boolean).join('\n\n') }).then(ok => {
        close();
        return ok;
      });
    },
    move: files.load,
    refresh,
    snapshot: () => source === 'granted' ? notes : null,
    // Changes made by AI tools through the bridge. The newer version of a note wins.
    merge: more => change(all => {
      const by = new Map(all.map(n => [n.id, n]));
      for (const n of more) if (!(by.get(n.id)?.updated >= n.updated)) by.set(n.id, { ...by.get(n.id), ...n });
      return [...by.values()];
    }).then(async ok => {
      if (ok) await load();
      return ok;
    }),
  };
}
