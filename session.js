/* Session + «خروج» for the study pages.
   These pages have no password: the session is per device and opens on the first
   visit. «خروج» takes the reader back to the subject list. Everything the reader
   has answered stays in localStorage under its own keys, so progress is never lost. */
(function () {
  'use strict';

  /* each page keeps its own session: his feed and her page are separate */
  var SCOPE = location.pathname.indexOf('/study-admin') >= 0 ? ':admin' : ':main';
  var OPEN_KEY = 'study-session-v1' + SCOPE;          /* the open session */
  var CLOSED_KEY = 'study-session-closed-v1' + SCOPE; /* this device is logged out */
  var BTN_ID = 'zx-logout';
  var LOCK_ID = 'zx-lock';

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function makeId() {
    return 's-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }
  function openSession() {
    lsSet(OPEN_KEY, JSON.stringify({ id: makeId(), at: Date.now() }));
  }
  function hasSession() {
    var raw = lsGet(OPEN_KEY);
    if (!raw) return false;
    try { var s = JSON.parse(raw); return !!(s && s.id); } catch (e) { return false; }
  }

  var CSS = [
    '#zx-logout{position:fixed;top:calc(9px + env(safe-area-inset-top));left:9px;z-index:9000;',
    'display:inline-flex;align-items:center;gap:6px;font-family:inherit;font-size:12.5px;',
    'font-weight:600;line-height:1.5;color:var(--ink2,#4B5F72);background:var(--card,#FFFCF3);',
    'border:1px solid var(--line,#E6DCC8);border-radius:999px;padding:4px 11px;cursor:pointer;',
    'box-shadow:0 1px 3px rgba(22,50,79,.07);-webkit-tap-highlight-color:transparent}',
    '#zx-logout:hover{border-color:var(--gold,#C7A032);color:var(--ink,#16324F)}',
    '#zx-logout .zx-ico{font-size:13px;line-height:1}',
    '#zx-lock{position:fixed;inset:0;z-index:9500;display:flex;align-items:center;',
    'justify-content:center;padding:24px;background:#F7F2E6}',
    '#zx-lock .zx-card{width:100%;max-width:330px;text-align:center;background:var(--card,#FFFCF3);',
    'border:1px solid var(--line,#E6DCC8);border-radius:18px;padding:26px 20px 22px;',
    'box-shadow:0 6px 24px rgba(22,50,79,.08)}',
    '#zx-lock .zx-k{margin:0 0 6px;font-size:12.5px;letter-spacing:.4px;color:var(--muted,#8C8676)}',
    '#zx-lock .zx-t{margin:0 0 8px;font-size:20px;font-weight:700;color:var(--ink,#16324F)}',
    '#zx-lock .zx-p{margin:0 0 18px;font-size:13.5px;line-height:1.8;color:var(--ink2,#4B5F72)}',
    '#zx-lock .zx-go{width:100%;border:0;border-radius:12px;padding:12px 18px;font-family:inherit;',
    'font-size:15px;font-weight:700;color:#fff;background:var(--gold,#C7A032);cursor:pointer}',
    '#zx-lock .zx-go:active{transform:translateY(1px)}',
    '#zx-lock .zx-go:focus{outline:none}',
    '#zx-lock .zx-go:focus-visible{outline:2px solid rgba(22,50,79,.35);outline-offset:2px}'
  ].join('');

  function addStyle() {
    if (document.getElementById('zx-style')) return;
    var st = document.createElement('style');
    st.id = 'zx-style';
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  function addButton() {
    if (document.getElementById(BTN_ID) || !hasSession()) return;
    var b = document.createElement('button');
    b.id = BTN_ID;
    b.type = 'button';
    b.setAttribute('aria-label', 'رجوع لقائمة المواد');
    b.innerHTML = '<span class="zx-ico" aria-hidden="true">⎋</span><span>خروج</span>';
    b.addEventListener('click', logout);
    document.body.appendChild(b);
  }

  function removeButton() {
    var b = document.getElementById(BTN_ID);
    if (b && b.parentNode) b.parentNode.removeChild(b);
  }

  function goHome() {
    var d = document.getElementById(LOCK_ID);
    if (d && d.parentNode) d.parentNode.removeChild(d);
    try {
      if (location.pathname.indexOf('/study/') >= 0) {
        location.hash = '#/';
        if (window.scrollTo) window.scrollTo(0, 0);
        return;
      }
    } catch (e) {}
    location.href = '/study-exam/study/';
  }

  function logout() {
    lsDel(OPEN_KEY);
    lsDel(CLOSED_KEY);
    removeButton();
    goHome();
  }

  function showLock() {
    if (document.getElementById(LOCK_ID)) return;
    var d = document.createElement('div');
    d.id = LOCK_ID;
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    d.innerHTML = '<div class="zx-card">' +
      '<p class="zx-k">منهج الترم</p>' +
      '<h2 class="zx-t">الجلسة مقفولة</h2>' +
      '<p class="zx-p">تقدمك في المذاكرة زي ما هو. ادخل تكمّل من نفس المكان.</p>' +
      '<button type="button" class="zx-go" id="zx-go">ادخل</button>' +
      '</div>';
    document.body.appendChild(d);
    var go = d.querySelector('#zx-go');
    if (go) {
      go.addEventListener('click', enter);
      try { go.focus(); } catch (e) {}
    }
  }

  function enter() {
    lsDel(CLOSED_KEY);
    openSession();
    var d = document.getElementById(LOCK_ID);
    if (d && d.parentNode) d.parentNode.removeChild(d);
    addButton();
  }

  function init() {
    addStyle();
    lsDel(CLOSED_KEY);
    if (!hasSession()) openSession();
    addButton();
  }

  try {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  } catch (e) {}
})();
