// ===== OFFLINE MESSAGE (no staff data is stored on the phone) =====
self.addEventListener('install', e => { e.waitUntil(caches.open('nk-v1').then(c => c.add('offline.html'))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('offline.html')));
});
