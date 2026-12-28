// Network first so updates arrive at once; the cache covers every offline load.
// The version shown in Settings, About. Raise it with every release: 0.32, 0.33 and so on.
const VERSION = '0.33', CACHE = 'quire-' + VERSION;
const SHELL = ['./', 'app.css', 'js/app.js', 'js/book.js', 'js/epub.js', 'js/pdf.js', 'js/view.js', 'js/reader.js', 'js/pages.js', 'js/store.js', 'js/shelf.js', 'js/vault.js', 'js/disk.js', 'js/mover.js', 'js/prefs.js', 'js/names.js', 'js/dewey.js', 'js/catalog.js', 'js/organise.js', 'js/plain.js', 'js/picker.js', 'js/menu.js', 'js/lookup.js', 'js/steps.js', 'js/time.js', 'js/sky.js', 'js/places.js', 'js/streak.js', 'js/timepage.js', 'js/focus.js', 'js/lock.js', 'js/settings.js', 'js/turn.js', 'js/roll.js', 'js/edit.js', 'js/folder.js', 'js/library.js', 'js/annotate.js', 'js/chat.js', 'js/cloud.js', 'js/shortcuts.js', 'js/text.js', 'js/motion.js', 'js/dialog.js', 'js/export.js', 'js/notefile.js', 'js/bridge.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'books/quire-guide.epub'];
// The PDF viewer is large and never changes under this name, so it has a cache of its own that outlives updates.
const LIB = 'lib/pdfjs-6.5.438/', PDF = 'quire-pdf-6.5.438';
self.addEventListener('message', e => { if (e.data === 'keep-pdf') e.waitUntil(keep().catch(() => {})); });
async function keep() {
  const c = await caches.open(PDF), base = new URL(LIB, self.registration.scope).href, had = new Set((await c.keys()).map(r => r.url));
  const todo = (await (await fetch(base + 'files.json')).json()).map(f => base + f).filter(u => !had.has(u));
  await Promise.all(Array.from({ length: 4 }, async () => { for (let u; (u = todo.shift());) { const r = await fetch(u); if (r.ok) await c.put(u, r); } }));
}
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('quire-') && k !== CACHE && k !== PDF).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin || /^\/(api\/|mcp$)/.test(new URL(e.request.url).pathname)) return;
  if (e.request.url.startsWith(new URL(LIB, self.registration.scope).href) && !e.request.url.endsWith('files.json')) {
    return e.respondWith(caches.open(PDF).then(async c => await c.match(e.request.url) || fetch(e.request).then(r => { if (r.status === 200) e.waitUntil(c.put(e.request.url, r.clone())); return r; })));
  }
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => await caches.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
