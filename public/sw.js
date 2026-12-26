// Rete prima, copia salvata se sei offline.
const CACHE = 'auto-v3';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'logic.js', 'db.js', 'sync.js', 'cloud.js', 'config.js', 'ui.js', 'quotes.js', 'preventivo.js', 'vendor/supabase.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('auto-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request)) || Response.error()));
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { /* messaggio vuoto */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Controlla le scadenze della tua auto', { body: d.body || '', icon: 'icon-192.png', lang: 'it' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(w => (w[0] ? w[0].focus() : self.clients.openWindow('./'))));
});
