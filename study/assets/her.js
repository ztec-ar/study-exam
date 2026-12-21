/* موادها في نفس القايمة بتاعته: نفس الملفات من مسار صفحتها، مفيش نسخة.
   بتتقرا للقراءة والسماع بس (ro=1) عشان تقدمها ما يتلمسش. */
(function () {
  'use strict';
  var BASE = '/study-exam/study-admin/';
  var list = null, tries = 0;

  function inject() {
    var app = document.getElementById('app');
    if (!app) return false;
    var home = app.querySelector('.home');
    if (!home) return false;
    if (home.querySelector('[data-her="1"]')) return true;
    if (!window.__herSubjects) return false;
    var anchor = null;
    var rows = home.querySelectorAll('a.srow, .srow');
    if (rows.length) anchor = rows[rows.length - 1].nextSibling;
    window.__herSubjects.forEach(function (s) {
      var a = document.createElement('a');
      a.className = 'srow';
      a.setAttribute('data-her', '1');
      a.setAttribute('data-id', 'her-' + s.id);
      a.href = BASE + 'idx.html?ro=1#/' + s.id;
      var t = document.createElement('p');
      t.className = 't';
      t.textContent = s.title;
      var m = document.createElement('p');
      m.className = 'm';
      m.textContent = s.exam || '';
      a.appendChild(t);
      a.appendChild(m);
      if (anchor && anchor.parentNode === home) home.insertBefore(a, anchor);
      else home.appendChild(a);
    });
    pinNext();
    return true;
  }

  /* الامتحان الجاي هو اللي بيتثبّت أول القايمة، وبيتغيّر لوحده بعد كل امتحان */
  var EXAMS = [['monshaat', '2026-12-22'], ['gov', '2026-12-26'], ['stats', '2026-12-29'],
               ['materials', '2027-01-02'], ['finance', '2027-01-05']];

  function nextExam() {
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    for (var i = 0; i < EXAMS.length; i++) {
      var d = new Date(EXAMS[i][1] + 'T00:00:00');
      if (d.getTime() >= today.getTime()) return EXAMS[i][0];
    }
    return '';
  }

  function markPin(row, label) {
    var t = row.querySelector('.t');
    if (!t) return;
    var sp = document.createElement('span');
    sp.className = 'nx';
    sp.textContent = label || 'الامتحان الجاي';
    t.appendChild(sp);
  }

  /* اللي بيتثبّت فوق: امتحانه الجاي وامتحانها الجاي، الاتنين مع بعض.
     تاريخ امتحانها مش مؤكد عندنا، فمفيش تاريخ مخترع: بنسمّي المادة بس. */
  var HER_NEXT = 'her-auditing-principles';

  function pinNext() {
    var home = document.querySelector('#app .home');
    if (!home) return;
    var pins = [];
    var mine = nextExam();
    if (mine) pins.push({ id: mine, label: 'الامتحان الجاي' });
    pins.push({ id: HER_NEXT, label: 'الجاي عندها' });
    var anchor = home.querySelector('.srow');
    var old = home.querySelectorAll('.srow .nx');
    for (var k = 0; k < old.length; k++) old[k].parentNode.removeChild(old[k]);
    pins.forEach(function (p, idx) {
      var row = home.querySelector('.srow[data-id="' + p.id + '"]');
      if (!row) return;
      var target = home.querySelectorAll('.srow')[idx] || null;
      if (target !== row) home.insertBefore(row, target || anchor);
      markPin(row, p.label);
    });
  }

  function tick() {
    if (inject()) return;
    if (++tries > 60) return;
    setTimeout(tick, 250);
  }

  fetch(BASE + 'data/subjects.json', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (list) {
      if (!list || !list.length) return;
      window.__herSubjects = list;
      tick();
      /* الصفحة بتعيد الرسم مع كل تنقل، فبنرجع نضيف بعد كل رسم */
      var app = document.getElementById('app');
      if (app && window.MutationObserver) {
        var busy = false;
        new MutationObserver(function () {
          if (busy) return;
          busy = true;
          setTimeout(function () { busy = false; inject(); }, 60);
        }).observe(app, { childList: true, subtree: false });
      }
      window.addEventListener('hashchange', function () { setTimeout(inject, 120); });
    })
    .catch(function () {});
})();
