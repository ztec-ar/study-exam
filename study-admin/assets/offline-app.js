/* Offline downloads for the study home.
   Every row on the home gets its own download control: it shows the size before it is
   tapped, stores exactly that item and nothing else, and says what is already on the
   device. The service worker (../sw.js) does the storing; this file only drives it.

   Nothing here is downloaded automatically: an item is fetched when the reader taps it. */
(function () {
  'use strict';

  var SIZE_KEY = 'ztec-off-size-v2';     // measured sizes, so we ask the server once
  var SIG_KEY = 'ztec-off-size-sig-v1';  // which index those sizes came from
  var DL_KEY = 'ztec-off-dl-v1';         // what is downloaded: id -> {title, bytes, files, at}
  var SW_URL = '../sw.js';
  var BASE = new URL('../', location.href);   // /study-exam/
  var app = document.getElementById('app');
  if (!app) return;

  var sizes = read(SIZE_KEY, {});
  var dl = read(DL_KEY, {});
  var queue = [];            // items waiting to be measured
  var busy = {};
  var netUp = navigator.onLine !== false;

  /* The phone's own flag is not enough: a dropped line or a blocked DNS keeps onLine true.
     So we ask the server for one tiny header; if it does not answer, we are offline. */
  function probe() {
    var u = 'assets/files-index.json?ping=' + Date.now();
    return fetch(u, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
      netUp = !!(r && r.ok);
    }).catch(function () { netUp = false; }).then(function () {
      scan();
      return netUp;
    });
  }
  var byId = {};

  function read(k, d) { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function abs(u) { return new URL(u, location.href).href; }
  function rel(u) { return new URL(u, BASE).href; }

  function fmt(b) {
    if (!b && b !== 0) return '';
    if (b < 1024) return b + ' بايت';
    if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' كيلو';
    return (b / 1048576).toFixed(1) + ' ميجا';
  }

  function style() {
    if (document.getElementById('off-style')) return;
    var st = document.createElement('style');
    st.id = 'off-style';
    st.textContent = [
      '.srow .offb{position:absolute;left:10px;bottom:9px;font:600 11.5px/1.4 system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;',
      'border:1px solid var(--line);background:#fff;color:#16324F;border-radius:999px;padding:3px 9px;cursor:pointer;z-index:3;',
      'display:inline-flex;align-items:center;gap:4px;max-width:calc(100% - 20px)}',
      '.srow .offb.on{background:#eaf5ee;border-color:#14713d;color:#14713d}',
      '.srow .offb.work{background:#fff8e6;border-color:#d8b25a;color:#8a6a12}',
      '.srow .offb small{opacity:.75;font-weight:500}',
      '.srow.off-miss{opacity:.62}',
      '.srow.off-miss .t::after{content:" · مش متحمّل";font-size:11px;font-weight:600;color:#a4522a}',
      '.off-bar{margin:10px 0 0;font-size:12.5px;color:var(--ink2);display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.off-bar b{color:var(--ink)}',
      '.off-toast{position:fixed;inset-inline:0;bottom:16px;margin:auto;width:max-content;max-width:90vw;background:#16324F;color:#fff;',
      'border-radius:12px;padding:9px 14px;font:14px/1.6 system-ui,Tahoma,sans-serif;z-index:99;box-shadow:0 6px 24px rgba(0,0,0,.25)}'
    ].join('');
    document.head.appendChild(st);
  }

  function toast(t) {
    var el = document.createElement('div');
    el.className = 'off-toast';
    el.textContent = t;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 2600);
  }

  /* ---------- what files an item needs (from assets/files-index.json) ---------- */
  var INDEX = null;
  function indexLoad() {
    if (INDEX) return Promise.resolve(INDEX);
    var cached = read('ztec-off-index-v1', null);
    return fetch('assets/files-index.json', { cache: 'no-cache' }).then(function (r) {
      return r && r.ok ? r.json() : cached || { items: {} };
    }).catch(function () { return cached || { items: {} }; }).then(function (j) {
      INDEX = j || { items: {} };
      write('ztec-off-index-v1', INDEX);
      /* The sizes below are measured from this index. When the index changes (a file
         replaced, a card added) the stored numbers go stale, and the row keeps saying
         «0 بايت» forever because measure() never asks again. So the sizes carry the
         fingerprint of the index they came from: a changed index drops them and the
         rows measure once more. */
      var sig = indexSig(INDEX.items || {});
      if (read(SIG_KEY, '') !== sig) {
        sizes = {};
        write(SIZE_KEY, sizes);
        write(SIG_KEY, sig);
      }
      return INDEX;
    });
  }

  function indexSig(items) {
    var t = '';
    Object.keys(items).sort().forEach(function (k) {
      var r = items[k] || {};
      var fl = (r.files || []).map(function (f) { return String((f && f[0]) || '') + ':' + String((f && f[1]) || ''); }).join(',');
      t += k + ':' + (r.bytes || 0) + ':' + fl + '|';
    });
    var h = 5381;
    for (var i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
    return String(h) + '-' + t.length;
  }

  function filesFor(item) {
    return indexLoad().then(function (ix) {
      var rec = ix.items[item.id];
      if (rec && rec.files && rec.files.length) {
        return { files: rec.files.map(function (f) { return new URL(String(f[0]).replace(/^\//, ''), BASE).href; }), bytes: rec.bytes };
      }
      return { files: [abs(item.href || ('data/' + item.id + '.json'))], bytes: 0 };
    });
  }

  function measure(item) {
    if (sizes[item.id]) return Promise.resolve(sizes[item.id]);
    return filesFor(item).then(function (res) {
      sizes[item.id] = { bytes: res.bytes, files: res.files.length, at: Date.now() };
      write(SIZE_KEY, sizes);
      return sizes[item.id];
    });
  }

  /* ---------- the control ---------- */
  function label(btn, item, size) {
    var got = dl[item.id];
    btn.classList.toggle('on', !!got);
    if (got) {
      btn.innerHTML = '✓ متاح أوفلاين <small>' + fmt(got.bytes || (size && size.bytes) || 0) + '</small>';
      btn.title = 'دوس تشيله من الجهاز';
      return;
    }
    if (size) {
      btn.innerHTML = '⤓ نزّل <small>' + fmt(size.bytes) + '</small>';
      btn.title = 'نزّل العنصر ده عشان يفتح من غير نت';
    } else {
      btn.innerHTML = '⤓ نزّل <small>…</small>';
    }
  }

  function onSwMessage(d) {
    d = d || {};
    var rec = byId[d.id];
    var item = rec && rec.item;
    var btn = rec && rec.btn;
    if (!btn) return;
    if (d.type === 'offline:progress') {
      var pct = d.total ? Math.round(100 * d.done / d.total) : 0;
      btn.innerHTML = 'بنزّل… <small>' + pct + '%</small>';
      return;
    }
    if (d.type === 'offline:done') {
      btn.classList.remove('work');
      if (d.failed && d.failed.length) {
        label(btn, item, sizes[item.id]);
        toast('التنزيل ما كملش (' + d.failed.length + ' ملف) — جرّب تاني.');
        return;
      }
      dl[item.id] = { title: item.title, bytes: d.bytes, files: d.total, at: Date.now() };
      write(DL_KEY, dl);
      label(btn, item, sizes[item.id]);
      bar();
      toast('اتنزّل — يفتح من غير نت');
      return;
    }
    if (d.type === 'offline:error') {
      btn.classList.remove('work');
      label(btn, item, sizes[item.id]);
      toast('التنزيل وقف — اتأكد من النت وجرّب تاني.');
    }
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', function (e) { onSwMessage(e.data); });
  }

  function start(item, btn) {
    if (!netUp) { toast('مفيش نت دلوقتي — نزّل لما النت يرجع.'); return; }
    btn.classList.add('work');
    btn.innerHTML = 'بنزّل… <small>0%</small>';
    filesFor(item).then(function (res) {
      if (!res || !res.files || !res.files.length) {
        btn.classList.remove('work');
        label(btn, item, sizes[item.id]);
        toast('مش لاقي ملفات العنصر ده — جرّب تحديث الصفحة.');
        return;
      }
      navigator.serviceWorker.ready.then(function (reg) {
        var sw = reg.active || navigator.serviceWorker.controller;
        if (!sw) { toast('مش قادر أبدأ التنزيل — جرّب تحديث الصفحة.'); return; }
        sw.postMessage({ type: 'offline:add', id: item.id, urls: res.files });
      });
    });
  }

  function remove(item, btn) {
    navigator.serviceWorker.ready.then(function (reg) {
      var sw = reg.active || navigator.serviceWorker.controller;
      if (sw) sw.postMessage({ type: 'offline:remove', id: item.id });
      delete dl[item.id];
      write(DL_KEY, dl);
      label(btn, item, sizes[item.id]);
      bar();
      toast('اتشال من الجهاز');
    });
  }

  function attach(row, item) {
    if (row.querySelector('.offb')) return;
    /* A row that is just a link (its own page, not a file) gets no download control
       unless the index really lists files for it. Otherwise it would offer
       «نزّل 0 بايت» for something there is nothing to download. */
    if (item.href) {
      indexLoad().then(function (ix) {
        var rec = ix.items[item.id];
        if (!(rec && rec.files && rec.files.length)) { mark(row, item); return; }
        addButton(row, item);
      }).catch(function () {});
      return;
    }
    addButton(row, item);
  }

  function addButton(row, item) {
    if (row.querySelector('.offb')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'offb';
    btn.setAttribute('data-off', item.id);
    label(btn, item, sizes[item.id]);
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (btn.classList.contains('work')) return;
      if (dl[item.id]) remove(item, btn);
      else start(item, btn);
    });
    row.appendChild(btn);
    byId[item.id] = { item: item, btn: btn, row: row };
    if (!sizes[item.id]) measure(item).then(function (s) { if (s) label(btn, item, s); });
    mark(row, item);
  }

  function mark(row, item) {
    var off = !netUp;
    row.classList.toggle('off-miss', off && !dl[item.id]);
  }

  function items() {
    var out = [];
    app.querySelectorAll('.srow[data-id]').forEach(function (row) {
      out.push({ row: row, item: { id: row.getAttribute('data-id'), title: ((row.querySelector('.t') || {}).childNodes[0] || {}).textContent || (row.querySelector('.t') || {}).textContent || '', subject: true } });
    });
    app.querySelectorAll('a.srow[href]').forEach(function (row) {
      var href = row.getAttribute('href');
      if (!href || href.charAt(0) === '#') return;
      var u = new URL(href, location.href);
      out.push({ row: row, item: { id: u.pathname.replace(/^\//, '') + u.search, title: ((row.querySelector('.t') || {}).childNodes[0] || {}).textContent || (row.querySelector('.t') || {}).textContent || '', href: href } });
    });
    return out;
  }

  function bar() {
    var el = document.getElementById('off-bar');
    var n = Object.keys(dl).length;
    var b = 0;
    Object.keys(dl).forEach(function (k) { b += dl[k].bytes || 0; });
    if (!el) {
      var home = app.querySelector('.home');
      if (!home) return;
      el = document.createElement('p');
      el.id = 'off-bar';
      el.className = 'off-bar';
      var anchor = home.querySelector('.bk');
      if (anchor) home.insertBefore(el, anchor); else home.appendChild(el);
    }
    el.innerHTML = n
      ? 'على الجهاز: <b>' + n + '</b> عنصر · <b>' + fmt(b) + '</b>' + (netUp ? '' : ' · أنت من غير نت، اللي متحمّل بس هو اللي هيفتح')
      : 'مفيش حاجة متحمّلة للآن — دوس «نزّل» جنب أي مادة عشان تفتح من غير نت.';
  }

  /* block opening what is not on the device while offline */
  document.addEventListener('click', function (e) {
    if (netUp) return;
    var a = e.target.closest ? e.target.closest('a.srow[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    var id;
    if (href.charAt(0) === '#') {
      id = href.slice(2);                        // an in-app route: the subject's own id
    } else {
      var u = new URL(href, location.href);
      id = u.pathname.replace(/^\//, '') + u.search;
    }
    if (dl[id]) return;
    e.preventDefault();
    toast('العنصر ده مش متحمّل — نزّله الأول وأنت متصل.');
  }, true);

  function scan() {
    style();
    var list = items();
    if (!list.length) return;
    list.forEach(function (x) { attach(x.row, x.item); });
    /* re-mark every row on each scan, not only when its button is first added,
       so a network change shows up without a reload */
    Object.keys(byId).forEach(function (k) { mark(byId[k].row, byId[k].item); });
    bar();
  }

  var t = null;
  function schedule() { clearTimeout(t); t = setTimeout(scan, 120); }

  if (app.childElementCount) scan();
  probe();
  new MutationObserver(schedule).observe(app, { childList: true });
  window.addEventListener('online', function () { probe(); });
  window.addEventListener('offline', function () { netUp = false; scan(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') probe(); });
  setInterval(function () { if (document.visibilityState === 'visible') probe(); }, 30000);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register(SW_URL, { scope: '../' }).catch(function () {});
  }
})();
