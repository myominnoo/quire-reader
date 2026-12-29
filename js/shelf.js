// One way to reach any book by its fingerprint: in the reader's folder (details in the vault), or kept in this browser
// when there is no folder, as on phones and in Safari.
import * as store from './store.js';
import { vault, note } from './vault.js';
let folder;
export const use = f => { folder = f; };
const all = id => Object.keys(vault.data.books).filter(p => vault.data.books[p].id === id && folder?.info(p));
// Identical copies share a fingerprint. The one with notes speaks for them, then one that is not archived.
export function pathOf(id) {
  const p = all(id);
  return p.find(x => vault.data.books[x].notesFile && !folder.stored(x)) || p.find(x => !folder.stored(x)) || p[0];
}
function record(path) {
  const b = vault.data.books[path], f = folder.info(path);
  return {
    title: f.title,
    author: f.author,
    ...b,
    id: b.id,
    path,
    name: path.split('/').pop(),
    type: /\.pdf$/i.test(path) ? 'pdf' : 'epub'
  };
}
export const get = async id => {
  const p = pathOf(id);
  return p ? record(p) : store.get(id);
};
export const list = async () => {
  const ids = new Set(Object.values(vault.data.books).map(b => b.id).filter(Boolean)),
    here = [...ids].map(pathOf).filter(Boolean).map(record);
  return [...here, ...(await store.list()).filter(r => !here.some(h => h.id === r.id))];
};
export const file = async id => {
  const p = pathOf(id);
  return p ? folder.file(p) : store.file(id);
};
export async function patch(id, change) {
  const main = pathOf(id);
  if (!main) return store.patch(id, change);
  const { notesFile, ...rest } = change;
  if (Object.keys(rest).length) for (const p of all(id)) note(p, rest);
  if (notesFile !== undefined) note(main, { notesFile });
}
