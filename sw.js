/* Offline layer: precache everything the pages need, versioned, no half states. */
const VERSION = 'c8bf136529';
const CORE = ["booklets/cost-booklet-1/audio/p001.ogg", "booklets/cost-booklet-1/audio/p002.ogg", "booklets/cost-booklet-1/audio/p003.ogg", "booklets/cost-booklet-1/audio/p004.ogg", "booklets/cost-booklet-1/audio/p005.ogg", "booklets/cost-booklet-1/audio/p006.ogg", "booklets/cost-booklet-1/audio/p007.ogg", "booklets/cost-booklet-1/audio/p008.ogg", "booklets/cost-booklet-1/audio/p009.ogg", "booklets/cost-booklet-1/index.html", "booklets/cost-booklet-1/p001.webp", "booklets/cost-booklet-1/p002.webp", "booklets/cost-booklet-1/p003.webp", "booklets/cost-booklet-1/p004.webp", "booklets/cost-booklet-1/p005.webp", "booklets/cost-booklet-1/p006.webp", "booklets/cost-booklet-1/p007.webp", "booklets/cost-booklet-1/p008.webp", "booklets/cost-booklet-1/p009.webp", "booklets/cost-booklet-2/audio/p001.ogg", "booklets/cost-booklet-2/audio/p002.ogg", "booklets/cost-booklet-2/audio/p003.ogg", "booklets/cost-booklet-2/audio/p004.ogg", "booklets/cost-booklet-2/audio/p005.ogg", "booklets/cost-booklet-2/audio/p006.ogg", "booklets/cost-booklet-2/audio/p007.ogg", "booklets/cost-booklet-2/audio/p008.ogg", "booklets/cost-booklet-2/audio/p009.ogg", "booklets/cost-booklet-2/audio/p010.ogg", "booklets/cost-booklet-2/audio/p011.ogg", "booklets/cost-booklet-2/audio/p012.ogg", "booklets/cost-booklet-2/audio/p013.ogg", "booklets/cost-booklet-2/audio/p014.ogg", "booklets/cost-booklet-2/index.html", "booklets/cost-booklet-2/p001.webp", "booklets/cost-booklet-2/p002.webp", "booklets/cost-booklet-2/p003.webp", "booklets/cost-booklet-2/p004.webp", "booklets/cost-booklet-2/p005.webp", "booklets/cost-booklet-2/p006.webp", "booklets/cost-booklet-2/p007.webp", "booklets/cost-booklet-2/p008.webp", "booklets/cost-booklet-2/p009.webp", "booklets/cost-booklet-2/p010.webp", "booklets/cost-booklet-2/p011.webp", "booklets/cost-booklet-2/p012.webp", "booklets/cost-booklet-2/p013.webp", "booklets/cost-booklet-2/p014.webp", "booklets/cost-booklet-3/audio/p001.ogg", "booklets/cost-booklet-3/audio/p002.ogg", "booklets/cost-booklet-3/audio/p003.ogg", "booklets/cost-booklet-3/audio/p004.ogg", "booklets/cost-booklet-3/audio/p005.ogg", "booklets/cost-booklet-3/audio/p006.ogg", "booklets/cost-booklet-3/audio/p007.ogg", "booklets/cost-booklet-3/audio/p008.ogg", "booklets/cost-booklet-3/audio/p009.ogg", "booklets/cost-booklet-3/audio/p010.ogg", "booklets/cost-booklet-3/audio/p011.ogg", "booklets/cost-booklet-3/audio/p012.ogg", "booklets/cost-booklet-3/audio/p013.ogg", "booklets/cost-booklet-3/index.html", "booklets/cost-booklet-3/p001.webp", "booklets/cost-booklet-3/p002.webp", "booklets/cost-booklet-3/p003.webp", "booklets/cost-booklet-3/p004.webp", "booklets/cost-booklet-3/p005.webp", "booklets/cost-booklet-3/p006.webp", "booklets/cost-booklet-3/p007.webp", "booklets/cost-booklet-3/p008.webp", "booklets/cost-booklet-3/p009.webp", "booklets/cost-booklet-3/p010.webp", "booklets/cost-booklet-3/p011.webp", "booklets/cost-booklet-3/p012.webp", "booklets/cost-booklet-3/p013.webp", "booklets/cost-booklet-4/index.html", "booklets/cost-booklet-4/p001.webp", "booklets/cost-booklet-4/p002.webp", "booklets/cost-booklet-4/p003.webp", "booklets/cost-booklet-4/p004.webp", "booklets/cost-booklet-4/p005.webp", "booklets/cost-booklet-4/p006.webp", "booklets/cost-booklet-4/p007.webp", "booklets/cost-booklet-4/p008.webp", "booklets/cost-booklet-4/p009.webp", "booklets/cost-booklet-4/p010.webp", "booklets/moga-cost/audio/p001.ogg", "booklets/moga-cost/audio/p002.ogg", "booklets/moga-cost/audio/p003.ogg", "booklets/moga-cost/audio/p004.ogg", "booklets/moga-cost/audio/p005.ogg", "booklets/moga-cost/audio/p006.ogg", "booklets/moga-cost/audio/p007.ogg", "booklets/moga-cost/audio/p008.ogg", "booklets/moga-cost/audio/p009.ogg", "booklets/moga-cost/audio/p010.ogg", "booklets/moga-cost/audio/p011.ogg", "booklets/moga-cost/audio/p012.ogg", "booklets/moga-cost/audio/p013.ogg", "booklets/moga-cost/audio/p014.ogg", "booklets/moga-cost/audio/p015.ogg", "booklets/moga-cost/audio/p016.ogg", "booklets/moga-cost/audio/p017.ogg", "booklets/moga-cost/audio/p018.ogg", "booklets/moga-cost/audio/p019.ogg", "booklets/moga-cost/audio/p020.ogg", "booklets/moga-cost/audio/p021.ogg", "booklets/moga-cost/audio/p022.ogg", "booklets/moga-cost/audio/p023.ogg", "booklets/moga-cost/audio/p024.ogg", "booklets/moga-cost/audio/p025.ogg", "booklets/moga-cost/index.html", "booklets/moga-cost/p001.webp", "booklets/moga-cost/p002.webp", "booklets/moga-cost/p003.webp", "booklets/moga-cost/p004.webp", "booklets/moga-cost/p005.webp", "booklets/moga-cost/p006.webp", "booklets/moga-cost/p007.webp", "booklets/moga-cost/p008.webp", "booklets/moga-cost/p009.webp", "booklets/moga-cost/p010.webp", "booklets/moga-cost/p011.webp", "booklets/moga-cost/p012.webp", "booklets/moga-cost/p013.webp", "booklets/moga-cost/p014.webp", "booklets/moga-cost/p015.webp", "booklets/moga-cost/p016.webp", "booklets/moga-cost/p017.webp", "booklets/moga-cost/p018.webp", "booklets/moga-cost/p019.webp", "booklets/moga-cost/p020.webp", "booklets/moga-cost/p021.webp", "booklets/moga-cost/p022.webp", "booklets/moga-cost/p023.webp", "booklets/moga-cost/p024.webp", "booklets/moga-cost/p025.webp", "exams/index.html", "exams/paper.html", "exams/papers.json", "exams/q-cost-03.json", "exams/q-cost-04.json", "exams/q-cost-tf-theory.json", "index.html", "offline.js", "study-admin/assets/app.js", "study-admin/assets/audio-map.json", "study-admin/assets/style.css", "study-admin/assets/sync.js", "study-admin/data/auditing.json", "study-admin/data/public-finance.json", "study-admin/data/public-relations.json", "study-admin/data/subjects.json", "study-admin/data/version.json", "study-admin/index.html", "study-admin/progress/index.html", "study-admin/sync-config.json", "study/README.md", "study/assets/1-app_s21-54caee1e.js", "study/assets/18-study-app-a160753c.js", "study/assets/app.js", "study/assets/audio-map.json", "study/assets/exercises/cost/1-cost-ex3-clean-data.webp", "study/assets/exercises/cost/1-cost-hotel-amal-data.webp", "study/assets/exercises/cost/10-cost-ex23-clean-data.webp", "study/assets/exercises/cost/11-cost-ex24-clean-data.webp", "study/assets/exercises/cost/12-cost-offices-data.webp", "study/assets/exercises/cost/2-cost-ex8-clean-data.webp", "study/assets/exercises/cost/3-cost-ex9-clean-data.webp", "study/assets/exercises/cost/4-cost-ex10-clean-data.webp", "study/assets/exercises/cost/5-cost-ex12-clean-data.webp", "study/assets/exercises/cost/6-cost-ex14-clean-data.webp", "study/assets/exercises/cost/7-cost-ex20-clean-data.webp", "study/assets/exercises/cost/8-cost-ex21-clean-data.webp", "study/assets/exercises/cost/9-cost-ex22-clean-data.webp", "study/assets/exercises/cost/cost-146.webp", "study/assets/exercises/cost/cost-147.webp", "study/assets/exercises/cost/cost-ex1-data.webp", "study/assets/exercises/cost/cost-ex10-data.webp", "study/assets/exercises/cost/cost-ex11-data.webp", "study/assets/exercises/cost/cost-ex12-data.webp", "study/assets/exercises/cost/cost-ex13-data.webp", "study/assets/exercises/cost/cost-ex14-data.webp", "study/assets/exercises/cost/cost-ex15-data.webp", "study/assets/exercises/cost/cost-ex16-data.webp", "study/assets/exercises/cost/cost-ex17-data.webp", "study/assets/exercises/cost/cost-ex18-data.webp", "study/assets/exercises/cost/cost-ex19-data.webp", "study/assets/exercises/cost/cost-ex2-data.webp", "study/assets/exercises/cost/cost-ex20-data.webp", "study/assets/exercises/cost/cost-ex21-data.webp", "study/assets/exercises/cost/cost-ex22-data.webp", "study/assets/exercises/cost/cost-ex23-data.webp", "study/assets/exercises/cost/cost-ex24-data.webp", "study/assets/exercises/cost/cost-ex3-data.webp", "study/assets/exercises/cost/cost-ex4-data.webp", "study/assets/exercises/cost/cost-ex5-data.webp", "study/assets/exercises/cost/cost-ex6-data.webp", "study/assets/exercises/cost/cost-ex7-data.webp", "study/assets/exercises/cost/cost-ex8-data.webp", "study/assets/exercises/cost/cost-ex9-data.webp", "study/assets/exercises/cost/cost-exam2019-data.webp", "study/assets/fix-cost.json", "study/assets/lame.min.js", "study/assets/style.css", "study/data/15-cost.json", "study/data/8-cost.json", "study/data/cost-exams.json", "study/data/cost-old.json", "study/data/cost.json", "study/data/monshaat.json", "study/data/subjects.json", "study/data/version.json", "study/index.html"];
const CACHE = 'ztec-' + VERSION;
const RUNTIME = 'ztec-live-' + VERSION;

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(CACHE);
    let done = 0;
    const total = CORE.length;
    const report = function () {
      self.clients.matchAll({includeUncontrolled: true}).then(function (cs) {
        cs.forEach(function (c) { c.postMessage({type: 'offline-progress', done: done, total: total}); });
      });
    };
    report();
    // fetch in small batches so a slow phone is not hammered
    const BATCH = 4;
    for (let i = 0; i < CORE.length; i += BATCH) {
      const slice = CORE.slice(i, i + BATCH);
      await Promise.all(slice.map(async function (url) {
        try {
          const res = await fetch(new Request(url, {cache: 'reload'}));
          if (res && (res.ok || res.type === 'opaque')) await cache.put(url, res.clone());
        } catch (e) { /* one miss must not abort the whole install */ }
        done++; report();
      }));
    }
    // only claim a complete cache: if a big chunk is missing, fail the install
    const keys = await cache.keys();
    if (keys.length < Math.floor(total * 0.9)) throw new Error('precache incomplete: ' + keys.length + '/' + total);
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const names = await caches.keys();
    await Promise.all(names.map(function (n) {
      if (n !== CACHE && n !== RUNTIME && n.indexOf('ztec-') === 0) return caches.delete(n);
    }));
    await self.clients.claim();
    const cs = await self.clients.matchAll({includeUncontrolled: true});
    cs.forEach(function (c) { c.postMessage({type: 'offline-ready', version: VERSION}); });
  })());
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const rel = url.pathname.replace(/^\/study-exam\//, '').replace(/^\//, '');

  event.respondWith((async function () {
    const cache = await caches.open(CACHE);
    // 1. precached: serve from cache, refresh quietly in the background
    const hit = await cache.match(rel) || await cache.match(url.pathname);
    if (hit) {
      if (req.mode === 'navigate' || /\.(html|json)$/.test(rel)) {
        fetch(req).then(function (r) { if (r && r.ok) cache.put(rel, r.clone()); }).catch(function () {});
      }
      return hit;
    }
    // 2. audio and anything else: network first, keep a copy for next time
    try {
      const res = await fetch(req);
      if (res && res.ok && (/\.(mp3|ogg|webp|js|css)$/.test(rel))) {
        const rc = await caches.open(RUNTIME);
        rc.put(rel, res.clone());
      }
      return res;
    } catch (e) {
      const rc = await caches.open(RUNTIME);
      const saved = await rc.match(rel);
      if (saved) return saved;
      if (req.mode === 'navigate') {
        const shell = await cache.match('study/index.html');
        if (shell) return shell;
      }
      return new Response('', {status: 504, statusText: 'offline'});
    }
  })());
});
