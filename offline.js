/* Offline: this file no longer turns anything off.
   The old precache layer used to be killed here (caches deleted, worker unregistered).
   That job is done; now the site has an opt-in offline layer in /study-exam/sw.js, and
   this file only clears leftovers from the OLD scheme so they do not pile up on a phone.
   It never unregisters the current worker and never deletes what the reader downloaded. */
(function () {
  if (!('caches' in window)) return;
  caches.keys().then(function (names) {
    return Promise.all(names.filter(function (n) {
      return n.indexOf('ztec-') === 0 && n.indexOf('ztec-off-') !== 0;
    }).map(function (n) { return caches.delete(n); }));
  }).catch(function () {});
})();
