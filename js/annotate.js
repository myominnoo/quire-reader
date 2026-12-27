// Highlights and notes: the small bar beside a sentence, and the Notes list.
import * as store from './store.js';
import { COLORS } from './reader.js';
const $ = s => document.querySelector(s);

export function initNotes({ reader, current, ask, jump, toast, sync, picked, layout }) {
  let notes = [], active = null; // active: a stored note, or a fresh { i, s, e, quote }
  const bar = $('#mark'), box = $('#note-text');
  const live = () => notes.filter(n => !n.deleted);
  const placed = () => live().filter(n => n.i != null);
  const paint = () => { reader.setMarks(placed(), active); margin(); };

  /* Notes beside the page: cards level with their highlights when there is room, small markers when there is not. */
  const rail = $('#margin'), shell = $('#reader');
  let wide = false, expanded = null, cards = [];
  function room(list = live()) {
    const { on, double } = layout();
    wide = on && innerWidth >= (double ? 1100 : 960) && list.some(n => n.note && !n.deleted);
    shell.classList.toggle('railed', wide); shell.style.setProperty('--half', double ? '632px' : '376px');
    return on;
  }
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  function margin() {
    const on = room(), here = !on || !reader.flow ? [] : placed().filter(n => n.note && n.i === reader.index)
      .map(n => ({ n, at: reader.spot(n.s, n.e) })).filter(x => x.at).sort((a, b) => a.at.top - b.at.top);
    const y0 = rail.getBoundingClientRect().top;
    cards = here.map(({ n, at }) => ({ n, want: at.top - y0, box: wide ? card(n) : dot(n) }));
    rail.replaceChildren(...cards.map(c => c.box));
    for (const c of cards) if (wide) { const p = c.box.querySelector('p'); c.box.classList.remove('full'); c.box.querySelector('.more').hidden = p.scrollHeight <= p.clientHeight + 1; c.box.classList.toggle('full', c.n.id === expanded); }
    stack();
  }
  function dot(n) {
    const b = el('button', 'dot', ''); b.dataset.tone = n.color; b.title = 'Read note';
    b.setAttribute('aria-label', `Read note: ${n.note.slice(0, 60)}`); b.onclick = () => open(n); return b;
  }
  function card(n) {
    const box = el('article', 'card', ''), p = el('p', '', n.note), row = el('div', 'row', ''), more = el('button', 'more', ''), change = el('button', '', 'Edit');
    box.dataset.tone = n.color; box.dataset.id = n.id;
    const show = on => { box.classList.toggle('full', on); more.textContent = on ? 'Show less' : 'Show more'; more.setAttribute('aria-expanded', on); if (!on) p.scrollTop = 0; };
    show(n.id === expanded);
    more.onclick = () => {
      const on = expanded !== n.id; expanded = on ? n.id : null;
      for (const c of cards) if (c.n.id !== n.id) c.box.close();
      show(on); stack();
    };
    box.close = () => show(false);
    change.onclick = () => { open(n); edit(true); };
    // Pointing at a card shows which passage it belongs to.
    const point = on => { if (!active) reader.setMarks(placed(), on ? n : null); };
    box.onpointerenter = () => point(true); box.onpointerleave = () => point(false);
    row.append(more, change); box.append(p); if (n.by === 'ai') box.append(el('span', 'by', 'Added by an AI tool')); box.append(row);
    return box;
  }
  // Keeps cards in order without overlap, as near their passages as the height allows.
  function stack() {
    const gap = wide ? 10 : 2, H = rail.clientHeight; let y = 0;
    for (const c of cards) { c.h = c.box.offsetHeight; c.y = Math.max(y, c.want); y = c.y + c.h + gap; }
    let end = H - 4;
    for (const c of cards.toReversed()) { c.y = Math.min(c.y, end - c.h); end = c.y - gap; }
    y = 0;
    for (const c of cards) { c.y = Math.max(y, c.y); y = c.y + c.h + gap; c.box.style.top = c.y + 'px'; }
  }
  rail.onclick = e => { if (e.target === rail) reader.tap(reader.stage.clientWidth); };
  addEventListener('resize', () => { if (current().book) margin(); });

  async function load() {
    const { id, book } = current();
    if (!id) { notes = []; return close(); }
    const got = await store.notes(id);
    if (current().id !== id) return;
    notes = got;
    if (active?.id) active = live().find(n => n.id === active.id) || null;
    if (!active) bar.hidden = true;
    paint(); list();
    // Notes written by an AI tool arrive as a quotation only; find where they belong.
    const found = [];
    for (const n of live().filter(n => n.i == null && !n.lost)) {
      const at = await book.find(n.quote, reader.index).catch(() => null);
      if (current().id !== id) return;
      if (at) Object.assign(n, at, { updated: Math.max(Date.now(), n.updated + 1), dirty: true }); else n.lost = true;
      found.push(n);
    }
    if (found.length) { await store.putNotes(found); paint(); list(); sync(); }
  }
  async function save(change) {
    const t = Date.now(), old = active;
    if (!old) return;
    const n = { color: 'amber', note: '', created: t, id: crypto.randomUUID(), book: current().id, by: 'me', ...old, ...change, dirty: true };
    n.updated = Math.max(t, (old.updated || 0) + 1);
    const k = notes.findIndex(x => x.id === n.id);
    if (k < 0) notes.push(n); else notes[k] = n;
    active = n.deleted ? null : n;
    paint(); list(); state();
    try { await store.putNotes([n]); sync(); } catch (e) { console.error(e); toast('That change could not be saved.'); }
  }
  function state() {
    bar.querySelectorAll('[data-color]').forEach(b => b.setAttribute('aria-pressed', active?.color === b.dataset.color));
    $('#mark-del').hidden = !active?.id;
    $('#mark-note').textContent = active?.note ? 'Edit note' : 'Note';
    $('#note-view').textContent = active?.note || '';
  }
  function open(a) {
    active = a; box.value = a.note || ''; if (a.note) expanded = a.id;
    bar.hidden = false; state(); paint(); edit(false); $('#note-view').scrollTop = 0; place(); picked(a);
  }
  function place() {
    const at = active && active.i === reader.index && reader.spot(active.s, active.e);
    if (!at) return;
    const w = bar.offsetWidth, h = bar.offsetHeight, top = at.top - h - 10;
    bar.style.left = Math.max(12, Math.min(innerWidth - w - 12, at.x - w / 2)) + 'px';
    bar.style.top = Math.max(56, Math.min(innerHeight - h - 90, top >= 56 ? top : at.bottom + 10)) + 'px';
  }
  function edit(on, focus = true) { $('#note-form').hidden = !on; $('#note-view').hidden = on || wide || !active?.note; bar.classList.toggle('editing', on); if (on && focus) { place(); box.focus(); } }
  function close() {
    if (bar.hidden && !active) return false;
    if (bar.contains(document.activeElement)) document.activeElement.blur();
    active = null; bar.hidden = true;
    reader.doc?.getSelection()?.removeAllRanges(); paint(); picked(null); return true;
  }
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.dataset.color = c; b.title = `Highlight ${c}`; b.setAttribute('aria-label', b.title); b.onclick = () => save({ color: c });
    $('#colors').append(b);
  }
  $('#mark-note').onclick = () => { edit($('#note-form').hidden); place(); };
  $('#mark-ask').onclick = () => { const a = active; close(); ask(a); };
  $('#mark-copy').onclick = () => navigator.clipboard.writeText(active.quote).then(() => toast('Copied'), () => toast('Copying is blocked in this browser.'));
  $('#mark-del').onclick = async () => { if (!active.note || confirm('Delete this highlight and its note?')) { await save({ deleted: true }); close(); } };
  $('#note-form').onsubmit = async e => { e.preventDefault(); await save({ note: box.value.trim() }); close(); };

  function list() {
    const { book } = current(), all = live().sort((a, b) => (a.i ?? 1e9) - (b.i ?? 1e9) || a.s - b.s);
    $('#export').hidden = !all.length; $('#notes-empty').hidden = all.length > 0;
    $('#notes').replaceChildren(...all.map(n => {
      const li = document.createElement('li'), b = document.createElement('button'), q = document.createElement('q');
      q.textContent = n.quote; b.dataset.tone = n.color; b.append(q);
      const small = [n.note, n.lost ? 'This quotation was not found in the book.' : '', n.by === 'ai' ? 'Added by an AI tool' : ''].filter(Boolean);
      small.forEach((t, k) => { const s = document.createElement('span'); s.textContent = t; if (k || !n.note) s.className = 'by'; b.append(s); });
      b.disabled = n.i == null || !book;
      b.onclick = async () => { await jump(() => reader.show(n.i, { c: n.s })); open(n); };
      li.append(b); return li;
    }));
  }
  $('#export').onclick = () => {
    const { book } = current(), rows = live().sort((a, b) => (a.i ?? 1e9) - (b.i ?? 1e9) || a.s - b.s);
    const md = `# ${book.title}\n${book.author ? `\n${book.author}\n` : ''}\n` + rows.map(n => `> ${n.quote}\n${n.note ? `\n${n.note}\n` : ''}`).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
    a.download = `${book.title.replace(/[\\/:*?"<>|]/g, '')} notes.md`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  reader.addEventListener('pick', e => open(live().find(n => n.i === e.detail.i && n.s === e.detail.s && n.e === e.detail.e) || e.detail));
  reader.addEventListener('hit', e => { const n = notes.find(n => n.id === e.detail); if (n) open(n); });
  let last;
  reader.addEventListener('moved', () => {
    const at = `${reader.index}:${reader.page}`;
    // A resize keeps the bar with its sentence; a page turn dismisses it.
    if (active && at !== last && !reader.anchor) close();
    last = at; paint(); if (active) place();
  });
  return {
    load, close, room,
    addNote: (a, note) => { const old = live().find(n => a.id ? n.id === a.id : n.i === a.i && n.s === a.s && n.e === a.e); active = old || a; return save({ note: [old?.note, note].filter(Boolean).join('\n\n') }).then(close); },
  };
}
