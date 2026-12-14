/* Study feed: one page, subjects from data/subjects.json, cards from each subject's data file.
   Adding cards or a whole subject is a data change only.
   Live updates: data/version.json is polled cheaply while the tab is visible; a changed file is
   fetched once, new cards are appended at the end, and nothing the reader is doing is disturbed.
   Laws view: generated from the cards' `law` field, so it cannot drift from the feed.
   Audio: on-device speech synthesis, reading the card's own text. */
(function () {
  'use strict';

  var KEY = 'study-v1';          // stable storage key: do not change
  var OLD_KEY = 'cost-feed-v1';  // previous single-subject build, index based
  var POLL_MS = window.STUDY_POLL_MS || 300000;  // 5 minutes
  var MIN_GAP_MS = window.STUDY_MIN_GAP_MS || 20000;

  var state = { answered: {}, last: {} };
  var subjects = [];
  var cache = {};                // id -> subject data
  var versions = { build: null, files: {} };
  var currentId = null;
  var view = 'feed';             // 'feed' | 'laws'
  var lastCheck = 0;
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

  function fetchJSON(url, opts) {
    return fetch(url, opts || { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }

  function getSubject(id) {
    if (cache[id]) return Promise.resolve(cache[id]);
    var s = subjects.filter(function (x) { return x.id === id; })[0];
    if (!s || !s.data) return Promise.reject(new Error('unknown subject'));
    var v = versions.files[id];
    return fetchJSON(s.data + (v ? '?v=' + v : '')).then(function (d) { cache[id] = d; return d; });
  }

  function answeredCount(subject) {
    return subject.cards.filter(function (c) { return state.answered[c.id] !== undefined; }).length;
  }

  /* ---------- toast ---------- */
  function toast(text, onClick) {
    var t = document.getElementById('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.className = 'toast';
      document.body.appendChild(t);
    }
    t.textContent = text;
    t.classList.add('show');
    t.onclick = function () { if (onClick) onClick(); t.classList.remove('show'); };
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('show'); }, 12000);
  }

  /* ---------- audio (on-device speech) ---------- */
  var arabicVoice = null, voicesReady = false;

  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    var vs = window.speechSynthesis.getVoices() || [];
    for (var i = 0; i < vs.length; i++) {
      if ((vs[i].lang || '').toLowerCase().indexOf('ar') === 0) { arabicVoice = vs[i]; break; }
    }
    voicesReady = vs.length > 0;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }

  function speakable(card) {
    var strip = function (s) {
      return String(s)
        .replace(/<[^>]+>/g, ' ')
        .replace(/÷/g, ' على ')
        .replace(/×/g, ' في ')
        .replace(/[−–—-]/g, ' ناقص ')
        .replace(/=/g, ' يساوي ')
        .replace(/←/g, ' يعني ')
        .replace(/%/g, ' في المية ')
        .replace(/\s+/g, ' ')
        .trim();
    };
    var parts = [card.title].concat(card.body, [card.example.title], card.example.lines,
      ['سؤال', card.q.text], card.q.options);
    if (card.law) parts.push('القانون', card.law.name || '', card.law.formula || '');
    return parts.map(strip).filter(function (s) { return s; }).join('. ');
  }

  function speakCard(card, btn) {
    if (!('speechSynthesis' in window)) {
      toast('المتصفح ده مش بيدعم القراءة الصوتية');
      return;
    }
    var synth = window.speechSynthesis;
    if (btn.dataset.playing === '1') {
      synth.cancel();
      btn.dataset.playing = '0';
      btn.classList.remove('on');
      return;
    }
    synth.cancel();
    document.querySelectorAll('.say.on').forEach(function (b) { b.classList.remove('on'); b.dataset.playing = '0'; });
    pickVoice();
    if (!arabicVoice) {
      toast('مفيش صوت عربي متسطّب على الجهاز. من إعدادات أندرويد: اللغة والإدخال ← تحويل النص لكلام ← نزّل العربية.');
      return;
    }
    var u = new SpeechSynthesisUtterance(speakable(card));
    u.voice = arabicVoice;
    u.lang = arabicVoice.lang;
    u.rate = 0.95;
    u.onend = function () { btn.dataset.playing = '0'; btn.classList.remove('on'); };
    u.onerror = function () { btn.dataset.playing = '0'; btn.classList.remove('on'); };
    btn.dataset.playing = '1';
    btn.classList.add('on');
    synth.speak(u);
  }

  /* ---------- lens: explain a question before answering ---------- */
  var lensEl = null, lensArmed = false, lensDrag = false, lensStart = null;

  function cardById(cid) {
    var found = null;
    Object.keys(cache).forEach(function (k) {
      if (found) return;
      var d = cache[k];
      if (!d || !d.cards) return;
      found = d.cards.filter(function (x) { return x.id === cid; })[0] || null;
    });
    return found;
  }

  function revealWhy(cid) {
    var c = cardById(cid);
    if (!c) return;
    var fb = document.getElementById('fb-' + cid);
    if (!fb) return;
    fb.className = 'fb show lens';
    fb.innerHTML = '<b>الشرح:</b> ' + c.q.why;
    var card = document.getElementById(cid);
    if (card) {
      card.classList.add('lit');
      setTimeout(function () { card.classList.remove('lit'); }, 1400);
    }
  }
  window.studyReveal = revealWhy;

  function armLens(on) {
    lensArmed = on;
    if (!lensEl) return;
    lensEl.classList.toggle('armed', on);
    lensEl.querySelector('span').textContent = on ? 'دوس على السؤال' : 'عدسة الشرح';
  }

  function ensureLens() {
    if (lensEl) return;
    lensEl = document.createElement('button');
    lensEl.type = 'button';
    lensEl.className = 'lens';
    lensEl.setAttribute('aria-label', 'عدسة الشرح');
    lensEl.innerHTML = '🔍 <span>عدسة الشرح</span>';
    document.body.appendChild(lensEl);

    lensEl.addEventListener('click', function () {
      if (lensDrag) { lensDrag = false; return; }
      armLens(!lensArmed);
      if (lensArmed) toast('دوس على أي سؤال والعدسة هتقولك الشرح قبل ما تجاوب');
    });

    lensEl.addEventListener('pointerdown', function (e) {
      lensStart = { x: e.clientX, y: e.clientY, moved: false };
      try { lensEl.setPointerCapture(e.pointerId); } catch (err) {}
    });
    lensEl.addEventListener('pointermove', function (e) {
      if (!lensStart) return;
      if (!lensStart.moved && Math.abs(e.clientX - lensStart.x) + Math.abs(e.clientY - lensStart.y) > 10) {
        lensStart.moved = true;
        lensEl.classList.add('dragging');
      }
      if (!lensStart.moved) return;
      lensEl.style.left = (e.clientX - 26) + 'px';
      lensEl.style.top = (e.clientY - 26) + 'px';
      lensEl.style.bottom = 'auto';
    });
    lensEl.addEventListener('pointerup', function (e) {
      var moved = lensStart && lensStart.moved;
      lensStart = null;
      lensEl.classList.remove('dragging');
      if (!moved) return;
      lensDrag = true;
      setTimeout(function () { lensDrag = false; }, 300);
      var t = document.elementFromPoint(e.clientX, e.clientY);
      var q = t && t.closest ? t.closest('.q-t') : null;
      if (q) {
        var card = q.closest('.card');
        if (card) { revealWhy(card.id); armLens(false); }
      }
    });
    lensEl.addEventListener('pointercancel', function () { lensStart = null; lensEl.classList.remove('dragging'); });
  }

  document.addEventListener('click', function (e) {
    if (!lensArmed) return;
    var q = e.target.closest ? e.target.closest('.q-t') : null;
    if (!q) return;
    var card = q.closest('.card');
    if (card) { revealWhy(card.id); armLens(false); }
  });

  /* ---------- backup and restore ---------- */
  function two(n) { return (n < 10 ? '0' : '') + n; }

  function exportProgress() {
    var d = new Date();
    var name = 'study-progress-' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + '.json';
    var out = { app: 'study-feed', v: 1, at: d.toISOString(), answered: state.answered, last: state.last };
    var blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 2000);
    toast('نزل ملف ' + name + ' · احتفظ بيه، تقدر ترجع بيه تقدمك في أي وقت');
  }
  window.studyExport = exportProgress;

  function progressCounts(ans) {
    var n = 0;
    Object.keys(ans || {}).forEach(function (k) { if (ans[k] !== undefined) n++; });
    return n;
  }

  function applyImport(data, mode, box) {
    var incoming = data.answered || {};
    if (mode === 'replace') {
      state.answered = incoming;
      state.last = data.last || {};
    } else {
      Object.keys(incoming).forEach(function (k) { state.answered[k] = incoming[k]; });
      Object.keys(data.last || {}).forEach(function (k) { if (!state.last[k]) state.last[k] = data.last[k]; });
    }
    save();
    if (box) box.innerHTML = '<p class="bk-ok">تم. الإجابات اللي على الجهاز بقت ' + progressCounts(state.answered) + ' كارت.</p>';
    toast('تم استرجاع التقدم');
    setTimeout(renderHome, 900);
  }

  function wireBackup() {
    var ex = document.getElementById('bk-export');
    var im = document.getElementById('bk-import');
    var file = document.getElementById('bk-file');
    var box = document.getElementById('bk-box');
    if (ex) ex.addEventListener('click', exportProgress);
    if (im && file) im.addEventListener('click', function () { file.click(); });
    if (!file) return;
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        var data = null;
        try { data = JSON.parse(r.result); } catch (e) { data = null; }
        if (!data || !data.answered || typeof data.answered !== 'object') {
          box.innerHTML = '<p class="bk-warn">الملف ده مش ملف تقدم بتاع الموقع.</p>';
          return;
        }
        var inc = progressCounts(data.answered), cur = progressCounts(state.answered);
        box.innerHTML = '<p class="bk-note">الملف فيه <b>' + inc + '</b> كارت متحل، والجهاز فيه <b>' + cur + '</b>.</p>' +
          (inc < cur ? '<p class="bk-warn">الملف أقل من اللي على الجهاز. لو استبدلت هتخسر ' + (cur - inc) + ' كارت.</p>' : '') +
          '<div class="bk-row"><button class="bk-b" id="bk-merge">دمج</button>' +
          '<button class="bk-b ghost" id="bk-replace">استبدال</button>' +
          '<button class="bk-b ghost" id="bk-cancel">إلغاء</button></div>';
        document.getElementById('bk-merge').onclick = function () { applyImport(data, 'merge', box); };
        document.getElementById('bk-replace').onclick = function () { applyImport(data, 'replace', box); };
        document.getElementById('bk-cancel').onclick = function () { box.innerHTML = ''; };
        file.value = '';
      };
      r.readAsText(f);
    });
  }

  /* ---------- home ---------- */
  function renderHome() {
    var rows = subjects.map(function (s) {
      if (!s.ready) {
        return '<div class="srow soon"><p class="t">' + s.title + '</p>' +
               '<p class="m">' + s.exam + ' · لسه</p></div>';
      }
      return '<a class="srow" href="#/' + s.id + '" data-id="' + s.id + '">' +
             '<p class="t">' + s.title + '</p>' +
             '<p class="m">' + s.exam + '</p>' +
             '<div class="p"><i style="width:0%"></i></div>' +
             '<p class="n">0 / 0</p></a>';
    }).join('');
    app.innerHTML = '<div class="home"><h1>منهج الترم</h1>' +
      '<p class="sub">اختار المادة واقرا كارت كارت. إجاباتك بتتسجل لوحدها.</p>' +
      rows +
      '<div class="bk"><p class="bk-h">تقدمك محفوظ على الجهاز ده</p>' +
      '<p class="bk-p">نزّل نسخة احتياطية لو هتغيّر الموبايل أو المتصفح، وارجعها في أي وقت.</p>' +
      '<div class="bk-row"><button class="bk-b" id="bk-export">نزّل نسخة احتياطية</button>' +
      '<button class="bk-b ghost" id="bk-import">استرجع من ملف</button></div>' +
      '<input type="file" id="bk-file" accept=".json,application/json" hidden>' +
      '<div id="bk-box"></div></div></div>';
    wireBackup();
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

  /* ---------- card ---------- */
  function lawBlock(law) {
    if (!law) return '';
    var rows = '';
    if (law.when) rows += '<p class="lw"><b>بيتستخدم:</b> ' + law.when + '</p>';
    if (law.not) rows += '<p class="lw"><b>ما بيتستخدمش:</b> ' + law.not + '</p>';
    return '<div class="law"><div class="law-h">قانون · ' + (law.name || '') + '</div>' +
      '<div class="law-f">' + (law.formula || '') + '</div>' + rows + '</div>';
  }

  function cardEl(c) {
    var el = document.createElement('section');
    el.className = 'card';
    el.id = c.id;
    el.innerHTML =
      '<div class="card-top"><span class="chip">' + c.sec + '</span>' +
      '<button class="say" data-id="' + c.id + '" aria-label="اسمع الكارت">🔊 اسمع الشرح</button></div>' +
      '<h2>' + c.title + '</h2>' +
      c.body.map(function (p) { return '<p>' + p + '</p>'; }).join('') +
      '<div class="ex"><div class="ex-h">' + c.example.title + '</div><ul>' +
      c.example.lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') + '</ul></div>' +
      lawBlock(c.law) +
      '<div class="q"><div class="q-h">سؤال سريع</div><div class="q-t">' + c.q.text + '</div>' +
      c.q.options.map(function (o, k) {
        return '<button class="opt" data-id="' + c.id + '" data-k="' + k + '">' + o + '</button>';
      }).join('') +
      '<p class="fb" id="fb-' + c.id + '"></p></div>';
    if (state.answered[c.id] !== undefined) paintAnswer(c, state.answered[c.id], el);
    return el;
  }

  function paintAnswer(c, k, scope) {
    var card = scope || document.getElementById(c.id);
    if (!card) return;
    var fb = document.getElementById('fb-' + c.id);
    var opts = card.querySelectorAll('.opt');
    opts.forEach(function (b) { b.disabled = true; });
    var right = (k === c.q.correct);
    if (opts[k]) opts[k].classList.add(right ? 'ok' : 'bad');
    if (!right && opts[c.q.correct]) opts[c.q.correct].classList.add('ok');
    if (fb) {
      fb.className = 'fb show ' + (right ? 'ok' : 'bad');
      fb.innerHTML = (right ? '<b>صح.</b> ' : '<b>مش صح.</b> ') + c.q.why;
    }
  }

  function answer(cid, k) {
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

  /* ---------- feed view ---------- */
  function renderSubject(id) {
    getSubject(id).then(function (d) {
      app.innerHTML =
        '<div class="bar"><div class="bar-top">' +
        '<a class="bar-title" href="#/">' + d.title + '</a>' +
        '<a class="laws-link" href="#/' + id + '/laws">القوانين</a>' +
        '<span class="bar-count" id="cnt">0 / ' + d.cards.length + '</span>' +
        '</div><div class="track"><div class="fill" id="fill"></div></div></div>' +
        '<div class="wrap" id="feed"></div>' +
        '<div class="wrap" style="padding-top:0"><p class="foot">' +
        (d.foot || 'مبني على ملازم المادة وشرح المحاضرات.') + '</p></div>';

      var feed = document.getElementById('feed');
      d.cards.forEach(function (c) { feed.appendChild(cardEl(c)); });
      paint();

      feed.addEventListener('click', function (e) {
        var s = e.target.closest('.say');
        if (s) {
          var card = d.cards.filter(function (x) { return x.id === s.dataset.id; })[0];
          if (card) speakCard(card, s);
          return;
        }
        var b = e.target.closest('.opt');
        if (b && !b.disabled) answer(b.dataset.id, +b.dataset.k);
      });
      window.onscroll = function () {
        var cards = feed.querySelectorAll('.card');
        for (var i = 0; i < cards.length; i++) {
          var r = cards[i].getBoundingClientRect();
          if (r.top >= -40) { state.last[id] = cards[i].id; break; }
        }
        save();
      };

      ensureLens();
      if (!state.lensHint) {
        state.lensHint = 1; save();
        setTimeout(function () {
          toast('فيه عدسة تحت على الشمال: دوس عليها وبعدين على أي سؤال يشرحهولك قبل ما تجاوب');
        }, 1200);
      }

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

  /* ---------- laws view ---------- */
  function renderLaws(id) {
    getSubject(id).then(function (d) {
      var withLaw = d.cards.filter(function (c) { return c.law && (c.law.name || c.law.formula); });
      var rows = withLaw.map(function (c) {
        return '<a class="lrow" href="#/' + id + '" data-jump="' + c.id + '">' +
          '<p class="ln">' + (c.law.name || '') + '</p>' +
          '<p class="lf">' + (c.law.formula || '') + '</p>' +
          (c.law.when ? '<p class="lw"><b>بيتستخدم:</b> ' + c.law.when + '</p>' : '') +
          (c.law.not ? '<p class="lw"><b>ما بيتستخدمش:</b> ' + c.law.not + '</p>' : '') +
          '<p class="lc">' + c.sec + ' · ' + c.title + '</p></a>';
      }).join('');
      app.innerHTML =
        '<div class="bar"><div class="bar-top">' +
        '<a class="bar-title" href="#/' + id + '">' + d.title + '</a>' +
        '<a class="laws-link" href="#/' + id + '">الكروت</a>' +
        '<span class="bar-count">' + withLaw.length + ' قانون</span>' +
        '</div></div>' +
        '<div class="wrap">' + (rows || '<p class="sub">لسه مفيش قوانين في المادة دي.</p>') + '</div>';
      document.querySelectorAll('.lrow').forEach(function (a) {
        a.addEventListener('click', function (ev) {
          ev.preventDefault();
          state.last[id] = a.dataset.jump;
          save();
          var jumpTo = a.dataset.jump;
          function goCard() {
            var el = document.getElementById(jumpTo);
            if (el) window.scrollTo(0, el.offsetTop - 8);
          }
          if (location.hash === '#/' + id) { goCard(); }
          else { location.hash = '#/' + id; setTimeout(goCard, 300); }
        });
      });
    });
  }

  /* ---------- live updates ---------- */
  function sameVersions(a, b) {
    if (!a || !b) return false;
    if (a.build !== b.build) return false;
    var ka = Object.keys(a.files || {}), kb = Object.keys(b.files || {});
    if (ka.length !== kb.length) return false;
    return ka.every(function (k) { return a.files[k] === b.files[k]; });
  }

  function applyFresh(id, fresh) {
    var old = cache[id];
    if (!old) return 0;
    var feed = document.getElementById('feed');
    var oldById = {}, freshIds = {};
    old.cards.forEach(function (c) { oldById[c.id] = c; });
    fresh.cards.forEach(function (c) { freshIds[c.id] = true; });
    var touched = 0;
    fresh.cards.forEach(function (c) {
      var prev = oldById[c.id];
      if (!prev) {
        touched++;
        if (feed) feed.appendChild(cardEl(c));
        return;
      }
      if (JSON.stringify(prev) === JSON.stringify(c)) return;
      touched++;
      var el = document.getElementById(c.id);
      if (el && el.parentNode) {
        var freshEl = cardEl(c);
        el.parentNode.replaceChild(freshEl, el);
        if (state.answered[c.id] !== undefined) paintAnswer(c, state.answered[c.id], freshEl);
      }
    });
    old.cards.forEach(function (c) {
      if (freshIds[c.id]) return;
      var el = document.getElementById(c.id);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    });
    old.cards = fresh.cards;
    paint();
    return touched;
  }

  function checkNow(force) {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    var now = Date.now();
    if (!force && now - lastCheck < MIN_GAP_MS) return;
    lastCheck = now;
    fetchJSON('data/version.json').then(function (v) {
      if (sameVersions(v, versions)) return null;            // nothing changed: no other request at all
      var subjectsChanged = (v.files.subjects !== versions.files.subjects);
      var id = currentId;
      var subjectChanged = !!(id && v.files[id] && v.files[id] !== versions.files[id]);
      versions = v;
      var jobs = [];
      if (subjectsChanged) jobs.push(reloadSubjects());
      if (subjectChanged && view === 'feed') jobs.push(reloadSubject(id));
      return Promise.all(jobs);
    }).catch(function () {});
  }

  function reloadSubjects() {
    return fetchJSON('data/subjects.json?v=' + versions.files.subjects).then(function (list) {
      subjects = list;
      if (!currentId) renderHome();
    });
  }

  function reloadSubject(id) {
    var s = subjects.filter(function (x) { return x.id === id; })[0];
    if (!s || !s.data) return Promise.resolve();
    return fetchJSON(s.data + '?v=' + versions.files[id]).then(function (fresh) {
      applyFresh(id, fresh);
    });
  }

  /* ---------- router ---------- */
  function route() {
    var m = (location.hash || '').match(/^#\/([A-Za-z0-9_-]+)(\/laws)?/);
    window.onscroll = null;
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    if (m) {
      currentId = m[1];
      view = m[2] ? 'laws' : 'feed';
      if (view === 'laws') renderLaws(m[1]); else renderSubject(m[1]);
    } else {
      currentId = null; view = 'feed';
      renderHome();
    }
  }

  load();
  fetchJSON('data/version.json').catch(function () { return { build: null, files: {} }; })
    .then(function (v) {
      versions = v || { build: null, files: {} };
      return fetchJSON('data/subjects.json' + (versions.files.subjects ? '?v=' + versions.files.subjects : ''));
    })
    .then(function (list) {
      subjects = list;
      return getSubject('cost').catch(function () { return null; });
    })
    .then(function (cost) {
      if (cost) migrate(cost);
      window.addEventListener('hashchange', route);
      route();
      lastCheck = Date.now();
      setInterval(function () { checkNow(false); }, POLL_MS);
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') checkNow(false);
      });
      window.addEventListener('focus', function () { checkNow(false); });
      window.studyCheck = function () { checkNow(true); };  // manual check, used by tests
    })
    .catch(function () {
      app.innerHTML = '<div class="home"><p class="sub">مش قادر أحمّل المحتوى.</p></div>';
    });
})();
