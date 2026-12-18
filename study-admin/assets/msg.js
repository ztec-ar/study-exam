/* صندوق رسالة لزياد: بيتفتح من زر العدسة. مفيش أي نص جوه الصندوق غير مربع الكتابة
   وزرار الإبعات. الصفحة بتكتب الرسالة في messages، وتبعت نفس الرسالة على تليجرام
   على طول عشان توصل في نفس اللحظة. لو تليجرام وقع، الرسالة بتتحفظ في messages
   برضه فمفيش حاجة بتضيع.
   التوكن ومعرّف الشات في assets/msg-config.json وبيتقروا وقت التحميل بس. */
(function () {
  'use strict';
  var SLUG_KEY = 'study-admin-student-slug-v1';
  var ID_KEY = 'study-admin-student-v1';
  var endpoint = '', box = null, ctx = null, sending = false;
  var cfg = { token: '', chatId: '' };

  function student() {
    var s = '';
    try { s = localStorage.getItem(SLUG_KEY) || localStorage.getItem(ID_KEY) || ''; } catch (e) {}
    return s || 'unknown';
  }

  function key() {
    return String(Date.now()) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function push(text) {
    var body = {
      at: Date.now(),
      student: student(),
      text: text,
      page: location.pathname + location.hash,
      card: (ctx && ctx.card) || '',
      cardTitle: (ctx && ctx.title) || ''
    };
    return fetch(endpoint.replace(/\/+$/, '') + '/messages/' + key() + '.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true
    });
  }

  function telegram(text, cardTitle) {
    if (!cfg.token || !cfg.chatId) return Promise.resolve(false);
    var msg = cardTitle ? text + '\n\n— ' + cardTitle : text;
    return fetch('https://api.telegram.org/bot' + cfg.token + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: cfg.chatId, text: msg, disable_web_page_preview: true })
    }).then(function (r) { return !!(r && r.ok); }).catch(function () { return false; });
  }

  /* Visit ping: one line to Telegram each time the page is opened. The page path, the time,
     and nothing else: no IP, no fingerprint, no ids. A refresh inside VISIT_GAP minutes and a
     repeat inside the same tab session are skipped, and obvious bots never send. */
  var VISIT_KEY = 'study-visit-last-v1';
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
    if (seen) return Promise.resolve(false);                  /* one per tab session */
    if (now - last < VISIT_GAP) return Promise.resolve(false); /* refresh storm */
    try { localStorage.setItem(VISIT_KEY, String(now)); sessionStorage.setItem(VISIT_KEY, '1'); } catch (e) {}
    var text = '📖 فتح صفحة المذاكرة\n' + (location.pathname + location.search) + '\n' + cairoTime(new Date(now));
    return telegram(text, '');
  }

  function injectStyle() {
    var css = [
      '.ziad-wrap{position:fixed;inset:0;z-index:90;display:none}',
      '.ziad-wrap.show{display:block}',
      '.ziad-back{position:absolute;inset:0;background:rgba(22,50,79,.42)}',
      '.ziad-sheet{position:absolute;left:10px;right:10px;bottom:10px;max-width:520px;margin:0 auto;background:#FFFCF3;border:1px solid #E6DCC8;border-radius:16px;padding:11px;box-shadow:0 -6px 24px rgba(22,50,79,.25);display:flex;gap:9px;align-items:flex-end}',
      '.ziad-sheet textarea{flex:1;box-sizing:border-box;min-height:46px;max-height:140px;font:inherit;font-size:15px;line-height:1.6;padding:10px 12px;border:1px solid #E6DCC8;border-radius:14px;background:#fff;color:#16324F;resize:none}',
      '.ziad-send{font:inherit;font-weight:700;font-size:14px;padding:11px 16px;border-radius:14px;border:none;background:#16324F;color:#fff;cursor:pointer;flex:0 0 auto}',
      '.ziad-send[disabled]{opacity:.45}',
      '.ziad-status{position:absolute;left:0;right:0;bottom:100%;margin-bottom:6px;text-align:center;font-size:13px;font-weight:700;color:#2E6B4F}'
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
      '<div class="ziad-sheet"><span class="ziad-status"></span>' +
        '<textarea id="ziad-text" rows="1"></textarea>' +
        '<button class="ziad-send" type="button">ابعث</button>' +
      '</div>';
    document.body.appendChild(box);
    box.querySelector('.ziad-back').addEventListener('click', closeBox);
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
    sending = true;
    btn.disabled = true;
    st.style.color = '#8C8676';
    st.textContent = '…';
    var row = push(txt).then(function (r) { return !!(r && r.ok); }).catch(function () { return false; });
    var sent = telegram(txt, cardTitle);
    Promise.all([row, sent]).then(function (res) {
      sending = false;
      btn.disabled = false;
      if (res[0] || res[1]) {
        st.style.color = '#2E6B4F';
        st.textContent = 'اتبعتت';
        t.value = '';
        setTimeout(closeBox, 1100);
      } else {
        st.style.color = '#8C3A2B';
        st.textContent = 'مش عارف أبعت، جرّب تاني';
      }
    });
  }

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
    }).catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
