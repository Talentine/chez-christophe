// Appli de tournage : fonctionne aussi sans réseau. Limité à /tournage/, ne touche pas aux autres pages.
const CACHE = 'tournage-1';
const FICHIERS = ['appli.html', 'scripts.bin', 'manifest.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith('/tournage/')) return;
  // Le réseau d'abord (toujours la dernière version), la copie gardée sinon.
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copie = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(u.pathname, copie))); }
    return r;
  }).catch(() => caches.match(u.pathname).then(r => r || Response.error())));
});
