(function () {
  if (!('serviceWorker' in navigator)) return;
  var depth = (location.pathname.match(/\/study-exam\/(.*)$/) || ['',''])[1].split('/').filter(Boolean).length;
  var base = location.pathname.indexOf('/study-exam/') === 0 ? '/study-exam/' : '/';
  var pill = document.createElement('div');
  pill.id = 'offline-pill';
  pill.style.cssText = 'position:fixed;right:10px;bottom:76px;z-index:60;font:12.5px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Tahoma,Arial,sans-serif;'
    + 'background:rgba(15,61,58,.88);color:#fff;border-radius:999px;padding:6px 12px;display:none;';
  document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(pill); });
  function show(text, bg) { pill.textContent = text; pill.style.background = bg || 'rgba(15,61,58,.88)'; pill.style.display = 'block'; }
  function hide() { pill.style.display = 'none'; }
  var started = false;
  function ready() {
    show('أوفلاين جاهز ✓', 'rgba(20,113,61,.92)');
    setTimeout(hide, 6000);
  }
  if (navigator.onLine === false) { show('بدون نت', 'rgba(120,60,20,.92)'); }
  navigator.serviceWorker.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.type === 'offline-progress') {
      var pct = Math.floor(d.done * 100 / Math.max(1, d.total));
      if (pct < 100) show('بيتجهّز أوفلاين ' + pct + '٪');
    } else if (d.type === 'offline-ready') { ready(); }
  });
  navigator.serviceWorker.register(base + 'sw.js', {scope: base}).then(function (reg) {
    if (reg.active) {
      // already installed in a previous visit: nothing to download
      caches.keys().then(function (names) {
        var mine = names.filter(function (n) { return n.indexOf('ztec-') === 0 && n.indexOf('ztec-live-') !== 0; });
        if (mine.length) ready();
      });
    }
  }).catch(function () {});
  window.addEventListener('offline', function () { show('بدون نت', 'rgba(120,60,20,.92)'); });
  window.addEventListener('online', function () { hide(); });
})();
