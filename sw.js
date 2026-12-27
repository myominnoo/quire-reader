// Network first so updates arrive at once; the cache covers every offline load.
const CACHE = 'quire-10';
const SHELL = ['./', 'app.css', 'js/app.js', 'js/epub.js', 'js/reader.js', 'js/store.js', 'js/folder.js', 'js/library.js', 'js/annotate.js', 'js/chat.js', 'js/cloud.js', 'js/shortcuts.js', 'js/text.js', 'js/motion.js', 'js/dialog.js', 'js/export.js', 'js/notefile.js', 'js/bridge.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'books/quire-guide.epub'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('quire-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin || /^\/(api\/|mcp$)/.test(new URL(e.request.url).pathname)) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => await caches.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
