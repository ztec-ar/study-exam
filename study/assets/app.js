/* Study feed: one page, subjects from data/subjects.json, cards from each subject's data file.
   Adding cards or a whole subject is a data change only. */
(function () {
  'use strict';

  var KEY = 'study-v1';          // stable storage key: do not change
  var OLD_KEY = 'cost-feed-v1';  // previous single-subject build, index based

  var state = { answered: {}, last: {} };
  var subjects = [];
  var cache = {};                // id -> subject data
  var app = document.getElementById('app');

  function load() {
    try { state = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { state = {}; }
    if (!state.answered) state.answered = {};
    if (!state.last) state.last = {};
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  function migrate(costSubject) {
    if (localStorage.getItem(KEY)) return;
    var old = null;
    try { old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null'); } catch (e) { old = null; }
    if (!old) return;
    Object.keys(old).forEach(function (k) {
      var i = parseInt(k, 10);
      if (old[k] === true && costSubject.cards[i]) state.answered[costSubject.cards[i].id] = 0;
    });
    save();
  }

  function fetchJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }

  function getSubject(id) {
    if (cache[id]) return Promise.resolve(cache[id]);
    var s = subjects.filter(function (x) { return x.id === id; })[0];
    if (!s || !s.data) return Promise.reject(new Error('unknown subject'));
    return fetchJSON(s.data).then(function (d) { cache[id] = d; return d; });
  }

  function answeredCount(subject) {
    return subject.cards.filter(function (c) { return state.answered[c.id] !== undefined; }).length;
  }

  function esc(s) { return String(s); }

  /* ---------- home ---------- */
  function renderHome() {
    var rows = subjects.map(function (s) {
      if (!s.ready) {
        return '<div class="srow soon"><p class="t">' + esc(s.title) + '</p>' +
               '<p class="m">' + esc(s.exam) + ' · لسه</p></div>';
      }
      return '<a class="srow" href="#/' + s.id + '" data-id="' + s.id + '">' +
             '<p class="t">' + esc(s.title) + '</p>' +
             '<p class="m">' + esc(s.exam) + '</p>' +
             '<div class="p"><i style="width:0%"></i></div>' +
             '<p class="n">0 / 0</p></a>';
    }).join('');
    app.innerHTML = '<div class="home"><h1>منهج الترم</h1>' +
      '<p class="sub">اختار المادة واقرا كارت كارت. إجاباتك بتتسجل لوحدها.</p>' +
      rows + '</div>';
    subjects.filter(function (s) { return s.ready; }).forEach(function (s) {
      getSubject(s.id).then(function (d) {
        var a = answeredCount(d), n = d.cards.length;
        var el = app.querySelector('[data-id="' + s.id + '"]');
        if (!el) return;
        el.querySelector('.p i').style.width = (n ? 100 * a / n : 0) + '%';
        el.querySelector('.n').textContent = a + ' / ' + n;
      }).catch(function () {});
    });
  }

  /* ---------- subject feed ---------- */
  function renderSubject(id) {
    getSubject(id).then(function (d) {
      var s = subjects.filter(function (x) { return x.id === id; })[0];
      app.innerHTML =
        '<div class="bar"><div class="bar-top">' +
        '<a class="bar-title" href="#/">' + esc(d.title) + '</a>' +
        '<span class="bar-count" id="cnt">0 / ' + d.cards.length + '</span>' +
        '</div><div class="track"><div class="fill" id="fill"></div></div></div>' +
        '<div class="wrap" id="feed"></div>' +
        '<div class="wrap" style="padding-top:0"><p class="foot">' +
        esc(d.foot || 'مبني على ملازم المادة وشرح المحاضرات.') + '</p></div>';

      var feed = document.getElementById('feed');
      d.cards.forEach(function (c) {
        var el = document.createElement('section');
        el.className = 'card';
        el.id = c.id;
        el.innerHTML = '<span class="chip">' + c.sec + '</span><h2>' + c.title + '</h2>' +
          c.body.map(function (p) { return '<p>' + p + '</p>'; }).join('') +
          '<div class="ex"><div class="ex-h">' + c.example.title + '</div><ul>' +
          c.example.lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') + '</ul></div>' +
          '<div class="q"><div class="q-h">سؤال سريع</div><div class="q-t">' + c.q.text + '</div>' +
          c.q.options.map(function (o, k) {
            return '<button class="opt" data-id="' + c.id + '" data-k="' + k + '">' + o + '</button>';
          }).join('') +
          '<p class="fb" id="fb-' + c.id + '"></p></div>';
        feed.appendChild(el);
        if (state.answered[c.id] !== undefined) paintAnswer(c, state.answered[c.id]);
      });

      paint();
      feed.addEventListener('click', function (e) {
        var b = e.target.closest('.opt');
        if (b && !b.disabled) answer(b.dataset.id, +b.dataset.k, b);
      });
      window.addEventListener('scroll', function () {
        var cards = feed.querySelectorAll('.card');
        for (var i = 0; i < cards.length; i++) {
          var r = cards[i].getBoundingClientRect();
          if (r.top >= -40) { state.last[id] = cards[i].id; break; }
        }
        save();
      }, { passive: true });

      var lastId = state.last[id];
      if (lastId) {
        var t = document.getElementById(lastId);
        if (t) window.scrollTo(0, t.offsetTop - 8);
      }
    }).catch(function () {
      app.innerHTML = '<div class="home"><p class="sub">المادة دي مش موجودة.</p>' +
        '<a class="srow" href="#/">رجوع</a></div>';
    });
  }

  function paintAnswer(c, k) {
    var card = document.getElementById(c.id);
    if (!card) return;
    var fb = document.getElementById('fb-' + c.id);
    var opts = card.querySelectorAll('.opt');
    opts.forEach(function (b) { b.disabled = true; });
    var right = (k === c.q.correct);
    if (opts[k]) opts[k].classList.add(right ? 'ok' : 'bad');
    if (!right && opts[c.q.correct]) opts[c.q.correct].classList.add('ok');
    fb.className = 'fb show ' + (right ? 'ok' : 'bad');
    fb.innerHTML = (right ? '<b>صح.</b> ' : '<b>مش صح.</b> ') + c.q.why;
  }

  function answer(cid, k, btn) {
    var d = cache[currentId];
    if (!d) return;
    var c = d.cards.filter(function (x) { return x.id === cid; })[0];
    if (!c) return;
    paintAnswer(c, k);
    state.answered[cid] = k;
    save();
    paint();
  }

  function paint() {
    var d = cache[currentId];
    if (!d) return;
    var a = answeredCount(d), n = d.cards.length;
    var cnt = document.getElementById('cnt'), fill = document.getElementById('fill');
    if (cnt) cnt.textContent = a + ' / ' + n;
    if (fill) fill.style.width = (n ? 100 * a / n : 0) + '%';
  }

  /* ---------- router ---------- */
  var currentId = null;
  function route() {
    var m = (location.hash || '').match(/^#\/([A-Za-z0-9_-]+)/);
    window.removeEventListener('scroll', route);
    if (m) { currentId = m[1]; renderSubject(m[1]); }
    else { currentId = null; renderHome(); }
  }

  load();
  fetchJSON('data/subjects.json').then(function (list) {
    subjects = list;
    return getSubject('cost').catch(function () { return null; });
  }).then(function (cost) {
    if (cost) migrate(cost);
    window.addEventListener('hashchange', route);
    route();
  }).catch(function () {
    app.innerHTML = '<div class="home"><p class="sub">مش قادر أحمّل المحتوى.</p></div>';
  });
})();
