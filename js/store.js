// Books and reading positions live in IndexedDB; nothing leaves the device.
let db;
const open = () => db ||= new Promise((ok, no) => {
  const r = indexedDB.open('quire', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('books', { keyPath: 'id' }); r.result.createObjectStore('files'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const run = async (stores, mode, fn) => {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction(stores, mode), req = fn(t);
    t.oncomplete = () => ok(req?.result); t.onerror = t.onabort = () => no(t.error);
  });
};
export const list = () => run(['books'], 'readonly', t => t.objectStore('books').getAll());
export const get = id => run(['books'], 'readonly', t => t.objectStore('books').get(id));
export const file = id => run(['files'], 'readonly', t => t.objectStore('files').get(id));
export const add = (book, blob) => run(['books', 'files'], 'readwrite', t => { t.objectStore('files').put(blob, book.id); return t.objectStore('books').put(book); });
export const patch = (id, change) => run(['books'], 'readwrite', t => {
  const s = t.objectStore('books'), r = s.get(id);
  r.onsuccess = () => r.result && s.put({ ...r.result, ...change });
});
export const remove = id => run(['books', 'files'], 'readwrite', t => { t.objectStore('files').delete(id); t.objectStore('books').delete(id); });
