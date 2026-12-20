/* Offline layer for the study site.
   Scope: /study-exam/ — so it covers study-admin/, exams/ and booklets/.

   Two kinds of storage:
   - shell cache: the pages and scripts as they are fetched online, network-first so a
     new build always wins and the cache is only a fallback when there is no network.
   - item caches: one per item the reader chose to download (ztec-off-item-<id>).
     Downloaded items are served cache-first, so they open, scroll and play with no network.

   Nothing is downloaded ahead of time: an item is stored only when the page asks for it. */
'use strict';

var SHELL = 'ztec-off-shell-v1';
var ITEM = 'ztec-off-item-';
var PRECACHE = [
  './study-admin/',
  './study-admin/index.html',
  './study-admin/idx.html',
  './study-admin/data/subjects.json',
  './study-admin/assets/app.js',
  './study-admin/assets/style.css',
  './study-admin/assets/sync.js',
  './study-admin/assets/audio-map.json',
  './study-admin/assets/files-index.json'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) {
    return Promise.all(PRECACHE.map(function (u) {
      return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (n) {
      return n.indexOf('ztec-off-shell-') === 0 && n !== SHELL;
    }).map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

function itemNames() {
  return caches.keys().then(function (names) {
    return names.filter(function (n) { return n.indexOf(ITEM) === 0; });
  });
}

function matchItem(req) {
  return itemNames().then(function (names) {
    return Promise.all(names.map(function (n) {
      return caches.open(n).then(function (c) { return c.match(req); }).catch(function () { return null; });
    }));
  }).then(function (rs) {
    for (var i = 0; i < rs.length; i++) if (rs[i]) return rs[i];
    return null;
  });
}

function putShell(req, res) {
  if (!res || !res.ok || res.type === 'opaque') return;
  var copy = res.clone();
  caches.open(SHELL).then(function (c) { c.put(req, copy); }).catch(function () {});
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  var nav = req.mode === 'navigate';

  e.respondWith(
    matchItem(req).then(function (hit) {
      if (hit) return hit;                       // downloaded item: works with no network
      return fetch(req).then(function (res) {
        if (!nav) putShell(req, res);
        return res;
      }).catch(function () {
        return caches.match(req).then(function (c) {
          if (c) return c;
          return caches.match(req, { ignoreSearch: true });
        }).then(function (c) {
          if (c) return c;
          if (nav) {
            return caches.match('./study-admin/index.html').then(function (home) {
              if (home) return home;
              return new Response('<!doctype html><meta charset="utf-8"><title>بدون نت</title>' +
                '<body style="font:16px/1.7 system-ui;padding:24px;direction:rtl">' +
                '<h1>مفيش نت</h1><p>الصفحة دي مش متحمّلة على الجهاز. افتح الصفحة الرئيسية وأنت متصل ونزّل اللي محتاجه.</p>' +
                '</body>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
            });
          }
          return Response.error();
        });
      });
    })
  );
});

/* page -> service worker */
self.addEventListener('message', function (e) {
  var d = e.data || {};
  var port = e.ports && e.ports[0];

  function reply(msg) {
    if (port) { try { port.postMessage(msg); } catch (err) {} }
    self.clients.matchAll({ includeUncontrolled: true }).then(function (cs) {
      cs.forEach(function (c) { c.postMessage(msg); });
    });
  }

  if (d.type === 'offline:add') {
    var id = d.id, urls = d.urls || [];
    e.waitUntil(caches.open(ITEM + id).then(function (c) {
      var done = 0, bytes = 0, failed = [];
      var queue = urls.slice();
      function step() {
        if (!queue.length) {
          return reply({ type: 'offline:done', id: id, total: urls.length, bytes: bytes, failed: failed });
        }
        var u = queue.shift();
        return fetch(new Request(u, { cache: 'reload' })).then(function (res) {
          if (!res || !res.ok) { failed.push(u); return; }
          var len = parseInt(res.headers.get('content-length') || '0', 10) || 0;
          bytes += len;
          return c.put(u, res).then(function () {
            done++;
            reply({ type: 'offline:progress', id: id, done: done, total: urls.length, bytes: bytes });
          });
        }).catch(function () { failed.push(u); }).then(step);
      }
      return step();
    }).catch(function () {
      reply({ type: 'offline:error', id: id });
    }));
  }

  if (d.type === 'offline:remove') {
    e.waitUntil(caches.delete(ITEM + d.id).then(function () {
      reply({ type: 'offline:removed', id: d.id });
    }));
  }

  if (d.type === 'offline:list') {
    e.waitUntil(itemNames().then(function (names) {
      return Promise.all(names.map(function (n) {
        return caches.open(n).then(function (c) { return c.keys(); }).then(function (ks) {
          return { id: n.slice(ITEM.length), files: ks.length };
        });
      }));
    }).then(function (list) { reply({ type: 'offline:list', items: list }); }));
  }
});
