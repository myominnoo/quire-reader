// How long each book was read, by day. Seconds count only while a book is in front and the reader is doing something.
// It is kept in the books folder, in .quire/reading. Each computer writes only its own file there, so two of them sharing the
// folder cannot overwrite each other. Without a folder it stays in this browser until there is one.
import * as store from './store.js';
import { vault, read, edit, names } from './vault.js';
import { day } from './streak.js';
const DIR = 'reading', STASH = 'quireTime', IDLE = 180000, TICK = 5000, SAVE = 60000;
const fresh = () => ({ days: {}, books: {} }),
  hex = () => [...crypto.getRandomValues(new Uint8Array(4))].map(x => x.toString(16).padStart(2, '0')).join('');
const me = () => localStorage.quireDevice ||= hex();
let files = {}, kept = null, pending = fresh(), sum = null, saving = Promise.resolve(), tell = () => {};
export const onChange = fn => { tell = fn; };

function add(to, more) {
  for (const [d, books] of Object.entries(more?.days || {})) for (
    const [id, { s = 0, p = 0 }] of Object.entries(books)
  ) {
    const e = (to.days[d] ??= {})[id] ??= { s: 0, p: 0 };
    e.s = Math.round(e.s + s);
    e.p = +(e.p + p).toFixed(5);
  }
  Object.assign(to.books, more?.books);
  return to;
}
const some = r => !!r && Object.keys(r.days).length > 0;
const changed = () => {
  sum = null;
  tell();
};
// Everything known, from every computer.
export function all() {
  if (sum) return sum;
  const t = fresh();
  for (const r of [...Object.values(files), kept, pending]) add(t, r);
  const days = {}, books = {};
  for (const [d, list] of Object.entries(t.days)) for (const [id, e] of Object.entries(list)) {
    days[d] = (days[d] || 0) + e.s;
    const b = books[id] ??= { id, title: t.books[id], s: 0, p: 0, last: '' };
    b.s += e.s;
    b.p += e.p;
    if (d > b.last) b.last = d;
  }
  return sum = { days, books };
}
// Seconds left in a book at the pace it has been read so far, or null when that is not known yet.
export function left(id, pct) {
  const b = all().books[id];
  return b && b.s >= 600 && b.p >= .02 && pct < .995 ? (1 - pct) * b.s / b.p : null;
}

/* Keeping it */
export async function load() {
  try { add(pending, JSON.parse(localStorage[STASH] || 'null')); } catch {} delete localStorage[STASH];
  kept = await store.kv('reading').catch(() => null) || null;
  if (vault.on) {
    const got = {};
    for (const n of await names(DIR)) if (/^[\da-f]{8}\.json$/.test(n)) try {
      const r = await read(`${DIR}/${n}`);
      if (r) got[n.slice(0, 8)] = { days: r.days || {}, books: r.books || {} };
    } catch (e) { console.warn(n, e); }
    files = got;
    if (some(kept) || some(pending)) await flush();
    store.setKv('readingCopy', files).catch(() => {});
  } else files = await store.kv('readingCopy').catch(() => null) || {};
  changed();
}
export const flush = () => saving = saving.then(save, save);
async function save() {
  if (!some(pending) && !(vault.on && some(kept))) return;
  const now = pending;
  pending = fresh();
  try {
    if (vault.on) {
      const old = await store.kv('reading').catch(() => null) || null;
      const r = await edit(`${DIR}/${me()}.json`, d => {
        const next = { version: 1, ...d, days: d?.days || {}, books: d?.books || {} };
        // Time from before there was a folder goes in once, even if the browser stops between the two steps.
        if (old && next.took !== old.key) {
          add(next, old);
          next.took = old.key;
        }
        return add(next, now);
      });
      files[me()] = { days: r.days, books: r.books };
      if (old) await store.setKv('reading');
      kept = null;
      store.setKv('readingCopy', files).catch(() => {});
    } else await navigator.locks.request('quire-time', async () => {
      const r = add(await store.kv('reading') || { key: hex(), ...fresh() }, now);
      await store.setKv('reading', r);
      kept = r;
    });
  } catch (e) {
    console.warn(e);
    pending = add(now, pending);
  }
  sum = null;
}
// Leaving one folder for another: what was read stays with the folder it was read from.
export async function away() {
  await flush();
  files = {};
  await store.setKv('readingCopy').catch(() => {});
  changed();
}
addEventListener('pagehide', () => {
  tick();
  if (!some(pending)) return;
  try {
    localStorage[STASH] = JSON.stringify(add(add(fresh(), JSON.parse(localStorage[STASH] || 'null')), pending));
    pending = fresh();
  } catch {}
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    tick();
    flush();
  } else last = Date.now();
});

/* Counting */
let book = null, active = 0, last = 0, clock, wrote = 0, top = null, passed = () => {}, counting = () => true;
export const setup = o => {
  counting = o.counting;
  passed = o.passed;
};
export const stir = () => {
  if (!book) return;
  const now = Date.now();
  if (now - active > IDLE) last = now;
  active = now;
};
function put(s, p) {
  const d = pending.days[day()] ??= {}, e = d[book.id] ??= { s: 0, p: 0 };
  e.s += s;
  e.p += p;
  pending.books[book.id] = book.title;
  sum = null;
}
function tick() {
  if (!book) return;
  const now = Date.now(), gone = Math.min(now - last, 3 * TICK) / 1000;
  last = now;
  if (gone <= 0 || document.hidden || !document.hasFocus() || now - active > IDLE || !counting()) return;
  const before = all().days[day()] || 0;
  put(gone, 0);
  passed(before, before + gone);
  tell();
  if (now - wrote > SAVE) {
    wrote = now;
    flush();
  }
}
export function begin(id, title) {
  end();
  book = { id, title };
  active = last = wrote = Date.now();
  top = null;
  clock = setInterval(tick, TICK);
}
export function end() {
  if (!book) return;
  tick();
  clearInterval(clock);
  book = null;
  flush().then(tell);
}
// How far the reader has come, for the pace. Only pages turned one after another count; jumps and pages seen before do not.
export function reached(pct, page) {
  if (!book) return;
  stir();
  const limit = page * 3;
  if (top === null || pct - top > limit || top - pct > limit * 4) {
    top = pct;
    return;
  }
  if (pct > top) {
    if (counting()) put(0, pct - top);
    top = pct;
  }
}
