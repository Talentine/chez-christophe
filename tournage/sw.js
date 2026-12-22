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

// Envoi des clips en arrière-plan : coche dans le carnet ceux dont tous les morceaux sont arrivés, même appli fermée.
const carnet = () => new Promise((ok, ko) => {
  const r = indexedDB.open('tournage-envois', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('envois', { keyPath: 'clip' });
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
async function noter(e) {
  const arrives = {};
  for (const x of await e.registration.matchAll()) {
    const r = await x.responseReady.catch(() => null);
    if (!r || !r.ok) continue;
    const nom = new URL(x.request.url).pathname.split('/').pop().replace(/\.\d+-\d+\.bin$/, '');
    arrives[nom] = (arrives[nom] || 0) + 1;
  }
  const b = await carnet(); let bons = 0;
  await new Promise((fin, ko) => {
    const t = b.transaction('envois', 'readwrite'), s = t.objectStore('envois'), l = s.getAll();
    l.onsuccess = () => {
      for (const x of l.result) if (x.lot === e.registration.id && !x.fait && arrives[x.depot] >= x.bouts) { bons++; s.put({ ...x, fait: true }); }
      if (e.type === 'backgroundfetchfail' && !bons) s.put({ clip: 'echec', quand: Date.now(), raison: e.registration.failureReason });
    };
    t.oncomplete = fin; t.onerror = t.onabort = () => ko(t.error);
  });
  b.close();
  for (const c of await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })) c.postMessage({ envoi: e.type });
}
self.addEventListener('backgroundfetchsuccess', e => e.waitUntil(noter(e).then(() => e.updateUI({ title: 'Clips envoyés à Claude' }))));
self.addEventListener('backgroundfetchfail', e => e.waitUntil(noter(e).then(() => e.updateUI({ title: 'Envoi incomplet : rouvre Tournage' }))));
self.addEventListener('backgroundfetchabort', e => e.waitUntil(noter(e)));
self.addEventListener('backgroundfetchclick', e => e.waitUntil(self.clients.openWindow('/tournage/appli.html#clips')));
