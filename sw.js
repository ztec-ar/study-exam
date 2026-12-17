/* Offline precaching is gone: this site loads every page from the network.
   This worker is a kill switch. It keeps the old registration alive just long
   enough to delete every cache the offline layer created, then removes itself,
   so a phone that already has the precache goes back to plain loading.
   It never intercepts a request. */
const PREFIX = 'ztec-';

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    try {
      const names = await caches.keys();
      await Promise.all(names.filter(function (n) { return n.indexOf(PREFIX) === 0; })
        .map(function (n) { return caches.delete(n); }));
    } catch (e) { /* nothing cached, nothing to do */ }
    try { await self.registration.unregister(); } catch (e) { /* already gone */ }
  })());
});
