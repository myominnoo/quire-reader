// Books and reading positions live in IndexedDB; nothing leaves the device.
let db;
const open = () => db ||= new Promise((ok, no) => {
  const r = indexedDB.open('quire', 2);
  r.onupgradeneeded = e => {
    const d = r.result;
    if (e.oldVersion < 1) {
      d.createObjectStore('books', { keyPath: 'id' });
      d.createObjectStore('files');
    }
    if (e.oldVersion < 2) {
      d.createObjectStore('notes', { keyPath: 'id' }).createIndex('book', 'book');
      d.createObjectStore('kv');
    }
  };
  r.onblocked = () => no(new Error('Quire was updated. Close its other tabs, then reload.'));
  r.onsuccess = () => {
    r.result.onversionchange = () => {
      r.result.close();
      db = null;
    };
    ok(r.result);
  };
  r.onerror = () => no(r.error);
});
const run = async (stores, mode, fn) => {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction(stores, mode), req = fn(t);
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => no(t.error);
  });
};
export const list = () => run(['books'], 'readonly', t => t.objectStore('books').getAll());
export const get = id => run(['books'], 'readonly', t => t.objectStore('books').get(id));
export const file = id => run(['files'], 'readonly', t => t.objectStore('files').get(id));
export const add = (book, blob) => run(['books', 'files'], 'readwrite', t => {
  t.objectStore('files').put(blob, book.id);
  return t.objectStore('books').put(book);
});
export const patch = (id, change) => run(['books'], 'readwrite', t => {
  const s = t.objectStore('books'), r = s.get(id);
  r.onsuccess = () => r.result && s.put({ ...r.result, ...change });
});
export const remove = id => run(['books', 'files'], 'readwrite', t => {
  t.objectStore('files').delete(id);
  t.objectStore('books').delete(id);
});

// Notes now live in Markdown files (notefile.js). These reach the ones older versions kept here, until they are moved.
export const notes = book => run(['notes'], 'readonly', t => t.objectStore('notes').index('book').getAll(book));
export const allNotes = () => run(['notes'], 'readonly', t => t.objectStore('notes').getAll());
export const dropNotes = ids => run(['notes'], 'readwrite', t => {
  const s = t.objectStore('notes');
  ids.forEach(id => s.delete(id));
});
export const kv = key => run(['kv'], 'readonly', t => t.objectStore('kv').get(key));
export const setKv = (key, value) =>
  run(
    ['kv'],
    'readwrite',
    t => { value === undefined ? t.objectStore('kv').delete(key) : t.objectStore('kv').put(value, key); }
  );
// Removes everything Quire keeps in this browser. Other sites' and apps' data at the same address is left alone.
export async function wipe() {
  if (db) {
    (await db.catch(() => null))?.close();
    db = null;
  }
  await new Promise((ok, no) => {
    const r = indexedDB.deleteDatabase('quire');
    r.onsuccess = ok;
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('Close Quire’s other tabs, then try again.'));
  });
  for (
    const s of [localStorage, sessionStorage]
  ) for (const k of Object.keys(s)) if (k.startsWith('quire')) s.removeItem(k);
  if (self.caches) for (const k of await caches.keys()) if (k.startsWith('quire-')) await caches.delete(k);
  const here = new URL('./', location.href).href;
  for (
    const r of await navigator.serviceWorker?.getRegistrations().catch(() => []) || []
  ) if (r.scope === here) await r.unregister();
}
