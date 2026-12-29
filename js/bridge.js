// Optional link to tools/quire_bridge.py on this computer: syncs notes and shares the open page with local AI tools.
import * as shelf from './shelf.js';
const loopback = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
export const bridge = {
  on: false,
  blocked: false,
  url: localStorage.quireBridge || (loopback ? location.origin : 'http://localhost:8321')
};
let app, busy, again;
// Chrome and Edge ask before a website may reach this computer. After a No, every request fails as if nothing were running.
async function refused() {
  if (loopback) return false;
  for (const name of ['loopback-network', 'local-network-access']) try {
    return (await navigator.permissions.query({ name })).state === 'denied';
  } catch {}
  return false;
}

async function call(path, body) {
  const r = await fetch(
    bridge.url + path,
    body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}
  );
  if (!r.ok) throw new Error(`Bridge error ${r.status}`);
  return r.json();
}
export async function connect() {
  try {
    const h = await call('/api/hello');
    if (h.app !== 'quire-bridge') throw 0;
    bridge.on = true;
    bridge.blocked = false;
    localStorage.quireBridgeOn = '1';
    // Remembered for when the bridge is not running: its full command, and whether its Start button is set up.
    if (h.command) {
      localStorage.quireBridgeCommand = h.command;
      bridge.starter = h.starter;
      if (h.starter) localStorage.quireStarter = '1';
      else delete localStorage.quireStarter;
    }
    await sync();
    app?.share();
  } catch (e) {
    bridge.on = false;
    bridge.blocked = await refused();
  }
  return bridge.on;
}
export function disconnect() {
  bridge.on = false;
  delete localStorage.quireBridgeOn;
}
// The notes file is the original. The bridge gets a copy of the open book's notes for AI tools, and hands back what they changed.
export async function sync() {
  if (!bridge.on || !app) return;
  if (busy) {
    again = true;
    return busy;
  }
  busy = (async () => {
    const books = (await shelf.list()).map(({ id, title, author }) => ({ id, title, author }));
    let taken = [];
    for (let round = 0; round < 3; round++) {
      const book = app.book(), notes = book && app.snapshot();
      if (!notes) {
        await call('/api/notes', { books });
        return;
      }
      const { pending } = await call('/api/notes', { books, book: book.id, notes, taken });
      if (!pending.length || app.book()?.id !== book.id || !await app.merge(pending)) return;
      taken = pending.map(n => [n.id, n.updated]);
    }
  })();
  try { await busy; } catch (e) {
    console.warn(e);
    bridge.on = false;
  } finally {
    busy = null;
    if (again) {
      again = false;
      sync();
    }
  }
}
export const sharePage = p => bridge.on && call('/api/page', p).catch(() => {});
export function initBridge(hooks) {
  app = hooks;
  if (localStorage.quireBridgeOn) connect();
  setInterval(() => {
    if (document.hidden) return;
    if (bridge.on) app.refresh().then(sync);
    else if (localStorage.quireBridgeOn) connect();
  }, 6000);
}
