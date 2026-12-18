/* صندوق رسالة لزياد: بيتفتح من زر العدسة.
   - اللي بتكتبه بيروح لزياد على تليجرام، وبيتحفظ في messages، وبيتحط كمان في صندوق
     قراءة صغير (students/inbox-<name>) عشان اللي بيتابع رسايلها يقراها ويوصلها له.
   - ردود زياد بتتكتب في data/replies.json وبتظهر هنا فوق مربع الكتابة، كل رد ومكتوب
     جنبه «زياد» ووقته، عشان يبان إنه منّه مش منها.
   - مفيش خيط للمحادثة ومفيش رسايل ليها هي بتترسم: مربع الكتابة وردود زياد وبس.
   - مفيش أي سؤال لتليجرام من الصفحة، فمفيش استهلاك بيانات غير وقت ما تحب تبعت.
   التوكن ومعرّف الشات في assets/msg-config.json وبيتقروا وقت التحميل بس. */
(function () {
  'use strict';
  var SLUG_KEY = 'study-admin-student-slug-v1';
  var ID_KEY = 'study-admin-student-v1';
  var VISIT_KEY = 'study-visit-last-v1';
  var REPLIES = 'data/replies.json';
  var SHOW_LAST = 6;
  var endpoint = '', box = null, ctx = null, sending = false, listEl = null;
  var cfg = { token: '', chatId: '' };

  function student() {
    var s = '';
    try { s = localStorage.getItem(SLUG_KEY) || localStorage.getItem(ID_KEY) || ''; } catch (e) {}
    return s || 'unknown';
  }

  function key() {
    return String(Date.now()) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function clean(v) {
    return String(v == null ? '' : v).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 40);
  }

  function base() {
    return String(endpoint || '').replace(/\/+$/, '');
  }

  function put(path, body) {
    if (!endpoint) return Promise.resolve(false);
    return fetch(base() + path + '.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true
    }).then(function (r) { return !!(r && r.ok); }).catch(function () { return false; });
  }

  /* نسخة زياد: الرسالة على تليجرام */
  function telegram(text, cardTitle) {
    if (!cfg.token || !cfg.chatId) return Promise.resolve(false);
    var msg = cardTitle ? text + '\n\n— ' + cardTitle : text;
    return fetch('https://api.telegram.org/bot' + cfg.token + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: cfg.chatId, text: msg, disable_web_page_preview: true })
    }).then(function (r) { return !!(r && r.ok); }).catch(function () { return false; });
  }

  /* ---------- ردود زياد ---------- */

  function clock(ms) {
    try {
      return new Date(ms).toLocaleTimeString('ar-EG', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }

  function day(ms) {
    try {
      return new Date(ms).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'long' });
    } catch (e) { return ''; }
  }

  function renderReplies(list) {
    if (!listEl) return;
    var me = clean(student());
    var rows = (list || []).filter(function (r) {
      return r && r.text && (!r.student || clean(r.student) === me);
    });
    rows.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    if (rows.length > SHOW_LAST) rows = rows.slice(rows.length - SHOW_LAST);
    listEl.textContent = '';
    if (!rows.length) { listEl.hidden = true; return; }
    listEl.hidden = false;
    rows.forEach(function (r) {
      var row = document.createElement('div');
      row.className = 'ziad-row ziad-row-him';
      var who = document.createElement('div');
      who.className = 'ziad-who';
      who.textContent = 'زياد · ' + day(r.at) + ' ' + clock(r.at);
      var bub = document.createElement('div');
      bub.className = 'ziad-bub';
      bub.textContent = r.text;             /* نص خام، مش HTML */
      row.appendChild(who);
      row.appendChild(bub);
      listEl.appendChild(row);
    });
    listEl.scrollTop = listEl.scrollHeight;
  }

  function loadReplies() {
    return fetch(REPLIES, { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (d) {
      renderReplies((d && d.replies) || []);
    }).catch(function () {});
  }

  /* ---------- تسجيل فتح الصفحة ---------- */

  var VISIT_GAP = 10 * 60 * 1000;
  var BOT_RE = /bot|crawl|spider|slurp|headless|preview|facebookexternalhit|embeddable|monitor/i;

  function cairoTime(d) {
    try {
      return d.toLocaleString('ar-EG', {
        timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long',
        year: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch (e) {
      return d.toISOString();
    }
  }

  function visit() {
    if (!cfg.token || !cfg.chatId) return Promise.resolve(false);
    if (BOT_RE.test(navigator.userAgent || '')) return Promise.resolve(false);
    var now = Date.now(), last = 0, seen = '';
    try { last = parseInt(localStorage.getItem(VISIT_KEY) || '0', 10) || 0; } catch (e) {}
    try { seen = sessionStorage.getItem(VISIT_KEY) || ''; } catch (e) {}
    if (seen) return Promise.resolve(false);                  /* مرة واحدة في التاب */
    if (now - last < VISIT_GAP) return Promise.resolve(false); /* ريفريش ورا بعضه */
    try { localStorage.setItem(VISIT_KEY, String(now)); sessionStorage.setItem(VISIT_KEY, '1'); } catch (e) {}
    var text = '📖 فتح صفحة المادة\n' + (location.pathname + location.search) + '\n' + cairoTime(new Date(now));
    return telegram(text, '');
  }

  /* ---------- الشكل ---------- */

  function injectStyle() {
    var css = [
      '.ziad-wrap{position:fixed;inset:0;z-index:90;display:none}',
      '.ziad-wrap.show{display:block}',
      '.ziad-back{position:absolute;inset:0;background:rgba(22,50,79,.42)}',
      '.ziad-panel{position:absolute;left:10px;right:10px;bottom:10px;max-width:520px;margin:0 auto;background:#FFFCF3;border:1px solid #E6DCC8;border-radius:16px;box-shadow:0 -6px 24px rgba(22,50,79,.25);display:flex;flex-direction:column;max-height:74vh;overflow:hidden}',
      '.ziad-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #E6DCC8}',
      '.ziad-title{font-size:14px;font-weight:700;color:#16324F}',
      '.ziad-status{font-size:12px;font-weight:700;color:#8C8676;margin-right:auto}',
      '.ziad-close{font:inherit;font-size:20px;line-height:1;border:none;background:transparent;color:#8C8676;cursor:pointer;padding:0 2px}',
      '.ziad-replies{overflow-y:auto;padding:10px 12px;display:flex;flex-direction:column;gap:9px;max-height:44vh;-webkit-overflow-scrolling:touch}',
      '.ziad-row{display:flex;flex-direction:column;gap:3px;max-width:90%}',
      '.ziad-row-him{align-self:flex-start}',
      '.ziad-who{font-size:11px;color:#8C8676;padding:0 4px}',
      '.ziad-bub{font-size:14.5px;line-height:1.6;padding:8px 11px;border-radius:14px;white-space:pre-wrap;word-break:break-word;color:#16324F;background:#fff;border:1px solid #E6DCC8}',
      '.ziad-foot{display:flex;gap:9px;align-items:flex-end;padding:9px 11px;border-top:1px solid #E6DCC8}',
      '.ziad-foot textarea{flex:1;box-sizing:border-box;min-height:46px;max-height:140px;font:inherit;font-size:15px;line-height:1.6;padding:10px 12px;border:1px solid #E6DCC8;border-radius:14px;background:#fff;color:#16324F;resize:none}',
      '.ziad-send{font:inherit;font-weight:700;font-size:14px;padding:11px 16px;border-radius:14px;border:none;background:#16324F;color:#fff;cursor:pointer;flex:0 0 auto}',
      '.ziad-send[disabled]{opacity:.45}'
    ].join('');
    var s = document.createElement('style');
    s.textContent = css;
    document.head.appendChild(s);
  }

  function build() {
    box = document.createElement('div');
    box.className = 'ziad-wrap';
    box.innerHTML =
      '<div class="ziad-back"></div>' +
      '<div class="ziad-panel">' +
        '<div class="ziad-head">' +
          '<span class="ziad-title">رسالة لزياد</span>' +
          '<span class="ziad-status"></span>' +
          '<button class="ziad-close" type="button" aria-label="قفل">×</button>' +
        '</div>' +
        '<div class="ziad-replies" hidden></div>' +
        '<div class="ziad-foot">' +
          '<textarea id="ziad-text" rows="1" placeholder="اكتبي رسالتك لزياد"></textarea>' +
          '<button class="ziad-send" type="button">ابعث</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(box);
    listEl = box.querySelector('.ziad-replies');
    box.querySelector('.ziad-back').addEventListener('click', closeBox);
    box.querySelector('.ziad-close').addEventListener('click', closeBox);
    box.querySelector('.ziad-send').addEventListener('click', submit);
  }

  function openBox(c) {
    if (!box) build();
    ctx = c || null;
    var t = box.querySelector('textarea');
    var st = box.querySelector('.ziad-status');
    t.value = '';
    t.style.height = '';
    st.textContent = '';
    loadReplies();
    box.classList.add('show');
    setTimeout(function () { try { t.focus(); } catch (e) {} }, 60);
  }

  function closeBox() {
    if (box) box.classList.remove('show');
  }

  function submit() {
    if (!box || sending) return;
    var t = box.querySelector('textarea');
    var st = box.querySelector('.ziad-status');
    var btn = box.querySelector('.ziad-send');
    var txt = (t.value || '').trim();
    if (!txt) return;
    var cardTitle = (ctx && ctx.title) || '';
    var id = key();
    var at = Date.now();
    var slug = clean(student()) || 'unknown';
    sending = true;
    btn.disabled = true;
    st.style.color = '#8C8676';
    st.textContent = '…';
    var row = put('/messages/' + id, {
      at: at,
      student: student(),
      text: txt,
      page: location.pathname + location.hash,
      card: (ctx && ctx.card) || '',
      cardTitle: cardTitle
    });
    /* صندوق صغير بيتقري من اللي بيتابع رسايلها، وبعد ما يتقري بيتمسح */
    var inbox = put('/students/inbox-' + slug + '/' + id, { at: at, student: slug, text: txt });
    var sent = telegram(txt, cardTitle);
    Promise.all([row, inbox, sent]).then(function (res) {
      sending = false;
      btn.disabled = false;
      if (res[0] || res[1] || res[2]) {
        st.style.color = '#2E6B4F';
        st.textContent = 'اتبعتت';
        t.value = '';
        t.style.height = '';
        setTimeout(function () { if (st.textContent === 'اتبعتت') st.textContent = ''; }, 2500);
      } else {
        st.style.color = '#8C3A2B';
        st.textContent = 'مش عارف أبعت، جرّب تاني';
      }
    });
  }

  /* ---------- التشغيل ---------- */

  function loadCfg() {
    return fetch('assets/msg-config.json', { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (m) {
      cfg.token = String((m && m.token) || '');
      cfg.chatId = String((m && m.chatId) || '');
    }).catch(function () {});
  }

  function start() {
    loadCfg().then(function () { window.__studyVisit = visit(); });
    fetch('sync-config.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (c) {
      endpoint = String((c && c.endpoint) || '');
      if (!endpoint) return;
    }).then(function () {
      if (!endpoint) return;      /* no database: nothing added, page exactly as before */
      injectStyle();
      window.__ziadCompose = openBox;
      window.__studyReplies = loadReplies;
    }).catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
