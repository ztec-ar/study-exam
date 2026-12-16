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

  // ---- deliberate "download all lesson audio" control -------------------
  var MANIFEST = base + 'precache.json';
  var isStudyPage = /\/study\/?($|#|index)/.test(location.pathname) && location.pathname.indexOf('study-admin') === -1;
  if (isStudyPage && navigator.onLine !== false) {
    fetch(MANIFEST).then(function (r) { return r.json(); }).then(function (m) {
      var list = m.lazy || [];
      var totalBytes = m.lazy_bytes || 0;
      if (!list.length) return;
      var bar = document.createElement('div');
      bar.id = 'audio-dl';
      bar.style.cssText = 'position:fixed;right:10px;bottom:118px;z-index:60;font:12.5px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Tahoma,Arial,sans-serif;'
        + 'background:#fff;color:#0f3d3a;border:1px solid #dfe4e1;border-radius:12px;padding:8px 10px;box-shadow:0 2px 10px rgba(0,0,0,.10);max-width:230px;';
      var label = document.createElement('div');
      label.textContent = 'نزّل كل الصوت — ' + Math.round(totalBytes / 1048576) + ' ميجا';
      label.style.cssText = 'font-weight:700;margin-bottom:6px;';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'نزّل';
      btn.style.cssText = 'font:inherit;font-weight:700;background:#0f5c54;color:#fff;border:0;border-radius:999px;padding:6px 14px;';
      var stop = document.createElement('button');
      stop.type = 'button';
      stop.textContent = 'إلغاء';
      stop.style.cssText = 'display:none;font:inherit;background:#fff;color:#a52121;border:1px solid #e6c9c9;border-radius:999px;padding:6px 12px;margin-inline-start:6px;';
      var prog = document.createElement('div');
      prog.style.cssText = 'margin-top:6px;color:#5b6b67;font-size:12px;display:none;';
      bar.appendChild(label); bar.appendChild(btn); bar.appendChild(stop); bar.appendChild(prog);
      document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(bar); });
      if (document.body) document.body.appendChild(bar);

      var running = false, aborter = null;
      function fmt(mb) { return mb < 1 ? Math.round(mb * 1024) + ' كيلو' : mb.toFixed(1) + ' ميجا'; }
      function done(extraText) {
        label.textContent = 'الصوت كله محفوظ ✓';
        btn.style.display = 'none'; stop.style.display = 'none';
        prog.style.display = 'block'; prog.textContent = extraText || '';
        show('أوفلاين كامل ✓ — الشرح كله معاك', 'rgba(20,113,61,.92)');
        setTimeout(hide, 6000);
      }
      caches.keys().then(function (names) {
        var rt = names.filter(function (n) { return n.indexOf('ztec-live-') === 0; });
        if (!rt.length) return;
        return caches.open(rt[0]).then(function (c) { return c.keys(); }).then(function (keys) {
          if (keys.length >= list.length) done('');
        });
      }).catch(function () {});

      btn.onclick = function () {
        if (running) return;
        running = true; aborter = new AbortController();
        btn.style.display = 'none'; stop.style.display = 'inline-block'; prog.style.display = 'block';
        (async function () {
          var names = await caches.keys();
          var rtName = names.filter(function (n) { return n.indexOf('ztec-live-') === 0; })[0] || 'ztec-live-misc';
          var rt = await caches.open(rtName);
          var have = {};
          (await rt.keys()).forEach(function (k) { have[new URL(k.url).pathname] = true; });
          var got = 0, bytes = 0, started = Date.now();
          for (var i = 0; i < list.length; i++) {
            var rel = list[i];
            var abs = new URL(base + rel, location.origin).pathname;
            if (have[abs]) { got++; continue; }
            try {
              var res = await fetch(base + rel, {signal: aborter.signal, cache: 'no-store'});
              if (res && res.ok) {
                var buf = await res.clone().arrayBuffer();
                bytes += buf.byteLength;
                await rt.put(rel, new Response(buf, {headers: {'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg'}}));
                got++;
              }
            } catch (e) { break; }
            prog.textContent = 'بنزّل ' + got + ' من ' + list.length + ' · ' + fmt(bytes / 1048576);
            if (got % 10 === 0) await new Promise(function (r) { setTimeout(r, 0); });
          }
          running = false; stop.style.display = 'none';
          var secs = Math.round((Date.now() - started) / 1000);
          if (got >= list.length) done('خلص في ' + secs + ' ثانية · ' + fmt(bytes / 1048576));
          else { btn.style.display = 'inline-block'; btn.textContent = 'كمّل التنزيل'; prog.textContent = 'وقف عند ' + got + ' من ' + list.length + ' — المحفوظ مش بيضيع'; }
        })();
      };
      stop.onclick = function () { if (aborter) aborter.abort(); };
    }).catch(function () {});
  }

  window.addEventListener('offline', function () { show('بدون نت', 'rgba(120,60,20,.92)'); });
  window.addEventListener('online', function () { hide(); });
})();
