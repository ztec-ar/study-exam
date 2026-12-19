/* Progress mirror: localStorage stays the source of truth on the device, this only copies it out.
   With sync-config.json endpoint empty nothing here runs: no requests, no visible change. */
(function () {
  'use strict';
  var KEY = 'study-admin-v1';            /* his app's storage key, read only */
  var SYNC_KEY = 'study-admin-sync-v1';  /* our timestamps and seen marks */
  var ID_KEY = 'study-admin-student-v1';
  var SLUG_KEY = 'study-admin-student-slug-v1';  /* ?student= name, so a node can say whose it is */
  var SUBJECT = 'public-relations';
  var pushTimer = null, lastPush = 0, correctMap = null, cfg = null, busy = false;

  function read(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
  function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} }
  function now() { return Date.now(); }
  function state() { var s = read(KEY) || {}; if (!s.answered) s.answered = {}; return s; }
  function mine() {
    var m = read(SYNC_KEY) || {};
    if (!m.cards) m.cards = {};
    if (!m.firstSeen) m.firstSeen = now();
    return m;
  }
  /* Who this node belongs to.
     ?student=<slug> on the URL names the student: a fresh phone writes to that node.
     A phone that already has its own node keeps it, so progress is never thrown away;
     the slug is then written inside that node instead, and later visits stay on it. */
  var resolvedId = null, studentSlug = null;

  function cleanSlug(v) {
    v = String(v == null ? '' : v).trim().toLowerCase();
    v = v.replace(/[^a-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
    return v.slice(0, 40);
  }

  function paramSlug() {
    try { return cleanSlug(new URLSearchParams(location.search).get('student')); } catch (e) { return ''; }
  }

  function storedSlug() {
    try { return localStorage.getItem(SLUG_KEY) || ''; } catch (e) { return ''; }
  }

  function setSlug(v) {
    try { if (v) localStorage.setItem(SLUG_KEY, v); } catch (e) {}
  }

  function randomId() {
    return 'st-' + Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6);
  }

  function studentId() {
    if (resolvedId) return resolvedId;
    var fromUrl = paramSlug();
    if (fromUrl) setSlug(fromUrl);
    studentSlug = fromUrl || storedSlug() || null;
    var id = null;
    try { id = localStorage.getItem(ID_KEY); } catch (e) {}
    if (!id) {
      id = studentSlug || randomId();
      try { localStorage.setItem(ID_KEY, id); } catch (e) {}
    } else if (fromUrl && fromUrl !== id) {
      var m = mine(), s = state();
      var hasProgress = Object.keys(s.answered).length > 0 || Object.keys(m.cards).length > 0;
      if (!hasProgress) {
        id = fromUrl;
        try { localStorage.setItem(ID_KEY, id); } catch (e) {}
      }
    }
    resolvedId = id;
    return id;
  }

  /* correct answer index per card, from the same data file the app already loads */
  function loadCorrect() {
    if (correctMap) return Promise.resolve(correctMap);
    return fetch('data/' + SUBJECT + '.json', { cache: 'force-cache' }).then(function (r) { return r.json(); }).then(function (d) {
      var map = {};
      (d.cards || []).forEach(function (c) { if (c && c.id && c.q) map[c.id] = c.q.correct; });
      correctMap = map;
      return map;
    }).catch(function () { correctMap = {}; return correctMap; });
  }

  function snapshot() {
    var s = state(), m = mine(), map = correctMap || {};
    var cards = {}, done = 0, right = 0;
    Object.keys(m.cards).forEach(function (id) { cards[id] = { seen: true }; });
    Object.keys(s.answered).forEach(function (id) {
      var k = s.answered[id], ok = map[id] !== undefined && k === map[id];
      var rec = cards[id] || {};
      rec.seen = true;
      rec.answered = k;
      rec.correct = ok;
      rec.answeredAt = (m.cards[id] && m.cards[id].answeredAt) || now();
      if (!m.cards[id]) m.cards[id] = {};
      if (!m.cards[id].answeredAt) m.cards[id].answeredAt = rec.answeredAt;
      cards[id] = rec;
      done++; if (ok) right++;
    });
    Object.keys(m.cards).forEach(function (id) {
      if (cards[id] && m.cards[id].seenAt) cards[id].seenAt = m.cards[id].seenAt;
      if (cards[id] && m.cards[id].lastAt) cards[id].lastAt = m.cards[id].lastAt;
    });
    m.lastActive = now();
    write(SYNC_KEY, m);
    var out = {
      id: studentId(),
      subject: SUBJECT,
      firstSeen: m.firstSeen,
      lastActive: m.lastActive,
      done: done,
      right: right,
      cards: cards
    };
    if (studentSlug) out.student = studentSlug;
    return out;
  }

  function url(path) {
    var base = String(cfg.endpoint || '').replace(/\/+$/, '');
    var auth = cfg.token ? ('?auth=' + encodeURIComponent(cfg.token)) : '';
    return base + path + (path.indexOf('?') < 0 ? '.json' : '') + auth;
  }

  /* كل تغيير بيتكتب لوحده على مساره، مش الصفحة كلها مرة واحدة.
     القيمة المطلقة (مش فرق) فإعادة الإرسال آمنة ومبتكررش حاجة، والـ PATCH بيخلط
     فمش بيمسح كروت جهاز تاني. print=silent بيرجع 204 من غير ما يبعت نسخة من الداتا. */
  var lastSent = null;

  function flatten(prefix, obj, out) {
    Object.keys(obj || {}).forEach(function (k) {
      var v = obj[k], p = prefix ? prefix + '/' + k : k;
      if (v && typeof v === 'object') flatten(p, v, out);
      else out[p] = v;
    });
    return out;
  }

  function silentUrl(path) {
    var u = url(path);
    return u + (u.indexOf('?') < 0 ? '?print=silent' : '&print=silent');
  }

  function push(force) {
    if (!cfg || !cfg.endpoint || busy) return Promise.resolve(false);
    var t = now();
    if (!force && t - lastPush < 4000) { schedule(4000); return Promise.resolve(false); }
    var flat = flatten('', snapshot(), {});
    var batch = {}, n = 0;
    Object.keys(flat).forEach(function (p) {
      if (!lastSent || lastSent[p] !== flat[p]) { batch[p] = flat[p]; n++; }
    });
    if (!n) return Promise.resolve(true);
    busy = true; lastPush = t;
    return fetch(silentUrl('/students/' + studentId()), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(batch),
      keepalive: true
    }).then(function (r) {
      busy = false;
      if (r.ok) { lastSent = flat; return true; }
      return false;
    }).catch(function () { busy = false; return false; });
  }

  function schedule(ms) {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { push(true); }, ms || 1500);
  }

  /* pull: only fills a device that has nothing yet, never overwrites her answers */
  function pullOnce() {
    if (!cfg || !cfg.endpoint) return Promise.resolve();
    if (Object.keys(state().answered).length) return Promise.resolve();
    return fetch(url('/students/' + studentId()), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !d.cards) return;
      var s = state(), added = 0;
      Object.keys(d.cards).forEach(function (id) {
        var c = d.cards[id];
        if (c && c.answered !== undefined && s.answered[id] === undefined) { s.answered[id] = c.answered; added++; }
      });
      if (added) {
        try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {}
        if (!sessionStorage.getItem('study-admin-pulled')) {
          sessionStorage.setItem('study-admin-pulled', '1');
          location.reload();
        }
      }
    }).catch(function () {});
  }

  /* watch what the app writes to its own key, and mark cards that come into view */
  function hookStorage() {
    try {
      var proto = Object.getPrototypeOf(localStorage);
      var orig = proto.setItem;
      proto.setItem = function (k, v) {
        var out = orig.apply(this, arguments);
        if (k === KEY) schedule(1200);
        return out;
      };
    } catch (e) {}
  }

  function watchSeen() {
    var m = mine(), dirty = false;
    var io = new IntersectionObserver(function (rows) {
      rows.forEach(function (row) {
        if (!row.isIntersecting) return;
        var el = row.target, id = el.id;
        if (!id) return;
        m = mine();
        if (!m.cards[id]) m.cards[id] = {};
        if (!m.cards[id].seenAt) { m.cards[id].seenAt = now(); m.cards[id].seen = true; dirty = true; }
        else if (now() - (m.cards[id].lastAt || 0) > 60000) { m.cards[id].lastAt = now(); dirty = true; }
      });
      if (dirty) { write(SYNC_KEY, m); dirty = false; schedule(2000); }
    }, { threshold: 0.35 });
    var bind = function () { document.querySelectorAll('.card[id]').forEach(function (el) { io.observe(el); }); };
    bind();
    new MutationObserver(bind).observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
  }

  function start() {
    fetch('sync-config.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (c) {
      cfg = c || {};
      window.__adminSync = { off: !cfg.endpoint, id: studentId(), push: push, snapshot: snapshot };
      if (!cfg.endpoint) return;              /* offline exactly as today */
      studentId();
      loadCorrect().then(function () {
        hookStorage(); watchSeen();
        pullOnce().then(function () { push(true); });
        setInterval(function () { if (document.visibilityState === 'visible') push(true); }, 60000);
        document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') push(true); });
      });
    }).catch(function () { window.__adminSync = { off: true }; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
