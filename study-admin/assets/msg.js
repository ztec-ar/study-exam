/* كل سؤال بتكتبه في صندوق «اسأل أي حاجة في الكارت ده» بيتبعت لزياد في الداتابيز.
   مفيش أي توكن أو سر هنا، والصفحة بتكتب في messages وبس.
   الإجابة من المدرّس بتشتغل زي ما هي؛ الكتابة هنا مش متوقفة عليها. */
(function () {
  'use strict';
  var SLUG_KEY = 'study-admin-student-slug-v1';
  var ID_KEY = 'study-admin-student-v1';
  var endpoint = '';
  var lastSent = { text: '', at: 0 };

  function student() {
    var s = '';
    try { s = localStorage.getItem(SLUG_KEY) || localStorage.getItem(ID_KEY) || ''; } catch (e) {}
    return s || 'unknown';
  }

  function cardId() {
    if (window.__studyCard) return String(window.__studyCard);
    /* fallback: match the sheet's card title against the cards on the page */
    var sub = document.getElementById('ai-sub');
    var title = sub ? (sub.textContent || '').trim() : '';
    if (!title) return '';
    var cards = document.querySelectorAll('.card[id]');
    for (var i = 0; i < cards.length; i++) {
      if ((cards[i].textContent || '').indexOf(title) > -1) return String(cards[i].id);
    }
    return '';
  }

  function key() {
    return String(Date.now()) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function push(text, card, title) {
    if (!endpoint || !text) return;
    var t = Date.now();
    if (text === lastSent.text && t - lastSent.at < 1500) return;   /* Enter + click on the same send */
    lastSent = { text: text, at: t };
    var body = {
      student: student(),
      text: text,
      at: t,
      card: card || '',
      cardTitle: title || '',
      page: location.pathname
    };
    fetch(endpoint.replace(/\/+$/, '') + '/messages/' + key() + '.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true
    }).catch(function () {});
  }

  function capture() {
    var q = document.getElementById('ai-q');
    if (!q) return;
    var text = (q.value || '').trim();
    if (!text) return;
    var sub = document.getElementById('ai-sub');
    push(text, cardId(), sub ? (sub.textContent || '').trim() : '');
  }

  function hook() {
    /* capture phase: runs before the app's own handler clears the box */
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('#ai-send')) capture();
    }, true);
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.shiftKey) return;
      var t = e.target;
      if (t && t.id === 'ai-q') capture();
    }, true);
  }

  function start() {
    fetch('sync-config.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (c) {
      endpoint = String((c && c.endpoint) || '');
      if (!endpoint) return;      /* no database: nothing hooked, page exactly as before */
      hook();
    }).catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
