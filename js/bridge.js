// Optional link to tools/quire_bridge.py on this computer: syncs notes and shares the open page with local AI tools.
import * as store from './store.js';
const loopback = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
export const bridge = { on: false, url: localStorage.quireBridge || (loopback ? location.origin : 'http://localhost:8321') };
let changed = () => {}, busy, again, id;

async function call(path, body) {
  const r = await fetch(bridge.url + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!r.ok) throw new Error(`Bridge error ${r.status}`);
  return r.json();
}
export async function connect() {
  try {
    const h = await call('/api/hello');
    if (h.app !== 'quire-bridge') throw 0;
    id = h.id; bridge.on = true; localStorage.quireBridgeOn = '1';
    await sync();
  } catch (e) { bridge.on = false; }
  return bridge.on;
}
export function disconnect() { bridge.on = false; delete localStorage.quireBridgeOn; }
export async function sync() {
  if (!bridge.on) return;
  if (busy) { again = true; return busy; }
  busy = (async () => {
    // A cursor belongs to one bridge database; a new database gets everything.
    const cur = await store.kv('bridge'), same = cur?.id === id, since = same ? cur.seq : 0;
    const mine = await store.allNotes(), out = mine.filter(n => n.dirty || !same);
    const books = (await store.list()).map(({ id, title, author }) => ({ id, title, author }));
    const r = await call('/api/sync', { since, books, notes: out.map(({ dirty, lost, ...n }) => n) });
    const local = new Map((await store.allNotes()).map(n => [n.id, n])), put = [];
    for (const n of out) { const l = local.get(n.id); if (l && l.updated === n.updated && l.dirty) { l.dirty = false; put.push(l); } }
    let fresh = false;
    for (const n of r.notes) { const l = local.get(n.id); if (!l || n.updated > l.updated) { put.push(n); fresh = true; } }
    if (put.length) await store.putNotes(put);
    await store.setKv('bridge', { id, seq: r.seq });
    if (fresh) await changed();
  })();
  try { await busy; } catch (e) { console.warn(e); bridge.on = false; }
  finally { busy = null; if (again) { again = false; sync(); } }
}
export const sharePage = p => bridge.on && call('/api/page', p).catch(() => {});
export function initBridge(onChange) {
  changed = onChange;
  if (localStorage.quireBridgeOn) connect();
  setInterval(() => {
    if (document.hidden) return;
    if (bridge.on) sync(); else if (localStorage.quireBridgeOn) connect();
  }, 6000);
}
