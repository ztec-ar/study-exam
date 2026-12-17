/* Offline precaching is off: nothing is downloaded ahead of time and every
   page comes from the network when it is opened.
   This file only cleans up after the old offline layer - it deletes the caches
   that layer made and removes its service worker, once, on the next visit. */
(function () {
  if (!('caches' in window) && !('serviceWorker' in navigator)) return;

  function clearCaches() {
    if (!('caches' in window)) return Promise.resolve();
    return caches.keys().then(function (names) {
      return Promise.all(names
        .filter(function (n) { return n.indexOf('ztec-') === 0; })
        .map(function (n) { return caches.delete(n); }));
    }).catch(function () {});
  }

  function removeWorker() {
    if (!('serviceWorker' in navigator)) return Promise.resolve();
    var servedFromCache = !!navigator.serviceWorker.controller;
    return navigator.serviceWorker.getRegistrations().then(function (regs) {
      if (!regs.length) return;
      return Promise.all(regs.map(function (r) { return r.unregister(); })).then(function () {
        // this page may have come out of the old precache: fetch it once more,
        // straight from the network, so nothing stale stays on screen
        if (servedFromCache && !sessionStorage.getItem('offline-purged')) {
          sessionStorage.setItem('offline-purged', '1');
          location.reload();
        }
      });
    }).catch(function () {});
  }

  clearCaches().then(removeWorker);
})();
