// What Quire knows about the books in the reader's folder, kept in that folder as plain files under ".quire":
//   library.json   details, reading place and progress of each book, by path
//   history.json   every rename and move, so it can be undone
//   reading/       how long each book was read, one file for each computer (time.js)
//   settings.json  page and writing preferences (never API keys)
// The browser holds only a copy to show before it is allowed to read the folder again.
import * as store from './store.js';
import { readJSON, write, dirAt } from './disk.js';
const HOME = '.quire';
const LIB = `${HOME}/library.json`, STASH = 'quireWaiting', EVERY = 12000;
const fresh = () => ({ version: 1, books: {}, apart: [] });

export const vault = { on: false, data: fresh() };
let root = null, waiting = {}, timer, last = 0, warn = () => {};
export const onTrouble = fn => { warn = fn; };
const lock = fn => navigator.locks.request('quire-library', fn);
const merge = (data, changes) => {
  for (const [path, c] of Object.entries(changes)) data.books[path] = { ...data.books[path], ...c };
};
const keepCopy = () => store.setKv('vault', vault.data).catch(() => {});

export async function preview() { vault.data = await store.kv('vault').catch(() => null) || fresh(); }
export async function mount(handle) {
  root = handle;
  vault.on = false;
  try { await lock(async () => { vault.data = { ...fresh(), ...await readJSON(root, LIB) }; }); } catch (e) {
    console.error(e);
    root = null;
    throw new Error(
      `Quire could not read ${LIB} in your folder, so nothing in it was changed. Repair or rename that file, then rescan.`
    );
  }
  vault.on = true;
  vault.home = root;
  // A page closed in a hurry leaves its last reading place here.
  try {
    const left = JSON.parse(localStorage[STASH] || 'null');
    if (left?.folder === root.name) { waiting = { ...left.changes, ...waiting }; }
  } catch {}
  delete localStorage[STASH];
  merge(vault.data, waiting);
  if (Object.keys(waiting).length) await flush();
  await keepCopy();
}
export const unsaved = () => Object.keys(waiting).length > 0;
export async function unmount() {
  await flush();
  root = null;
  vault.on = false;
  vault.data = fresh();
  await store.setKv('vault');
}

// Reads the file afresh, changes it and writes it, so two windows cannot undo each other's work.
export const update = change => lock(async () => {
  if (!vault.on) throw new Error('Quire needs permission to use your books folder.');
  const data = { ...fresh(), ...await readJSON(root, LIB) }, sent = waiting;
  waiting = {};
  try {
    merge(data, sent);
    const out = await change?.(data);
    await write(root, LIB, JSON.stringify(data, null, 1));
    vault.data = data;
    merge(vault.data, waiting);
    last = Date.now();
    keepCopy();
    return out;
  } catch (e) {
    waiting = { ...sent, ...waiting };
    throw e;
  }
});
export function flush() {
  clearTimeout(timer);
  timer = 0;
  return vault.on && Object.keys(waiting).length ? update().catch(e => {
    console.error(e);
    warn(`Your place was not saved in the folder. ${e.message}`);
  }) : Promise.resolve();
}
// Small, frequent changes such as the reading place. Written together every few seconds.
export function note(path, change) {
  waiting[path] = { ...waiting[path], ...change };
  merge(vault.data, { [path]: change });
  timer ||= setTimeout(flush, Math.max(400, EVERY - (Date.now() - last)));
}
addEventListener('pagehide', () => {
  if (Object.keys(waiting).length && root) {
    try { localStorage[STASH] = JSON.stringify({ folder: root.name, changes: waiting }); } catch {}
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

export const entry = path => vault.data.books[path];
// The names of the files in a folder of ours.
export async function names(dir) {
  const out = [];
  if (vault.on) try {
    for await (const h of (await dirAt(root, `${HOME}/${dir}`)).values()) if (h.kind === 'file') out.push(h.name);
  } catch (e) {
    if (e.name !== 'NotFoundError') throw e;
  }
  return out;
}
// Other small files, read and written whole.
export const read = name => vault.on ? readJSON(root, `${HOME}/${name}`) : Promise.resolve(null);
export const edit = (name, change) => navigator.locks.request('quire-' + name, async () => {
  if (!vault.on) return;
  const next = change(await readJSON(root, `${HOME}/${name}`));
  if (next !== undefined) await write(root, `${HOME}/${name}`, JSON.stringify(next, null, 1));
  return next;
});
