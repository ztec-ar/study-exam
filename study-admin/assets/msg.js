/* محادثة مخفية بين الطرفين. مفيش أي أثر ليها على الصفحة: مفيش صندوق رسايل ظاهر،
   ولا كلام في العنوان أو الوصف، ولا أي حاجة في الشكل، ومفيش لينك ليها.
   - الباب واحد: زر «السؤال» اللي على جنب الصفحة، أو «عدسة السؤال» جوه الامتحان. دوسة واحدة
     من غير أي سؤال ولا كلمة سر. اللي بيكتب من الصفحة هو ناحيتها، ورسايله هو بتيجي من تليجرام.
   - الكلام نفسه مش بيتحفظ زي ما هو: بيتشفّر على الجهاز بمفتاح مشتق من الرقم (PBKDF2 +
     AES-GCM) قبل ما يتكتب في القاعدة، فاللي يقرا القاعدة يلاقي حروف مش مفهومة.
     الأوقات والترتيب بس هما اللي بيفضلوا مقروئين.
   - المزامنة بس وهي مفتوحة وقدام عينها: كل ١٢ ثانية، وبنجيب الجديد بس. أول ما تتقفل أو
     التاب يتخفي التزامن بيقف. جسر تليجرام بيقرا ردوده هناك وبيشفّرها قبل ما يحفظها.
   - الصوت: نغمتين قصيرتين متولّدين جوه الصفحة (مفيش أي ملف)، خافتين جدًا.
   - زر «رجوع للصفحة» كبير وثابت فوق، وبيرجع للصفحة في دوسة واحدة من غير أي تأكيد. */
(function () {
  'use strict';
  var TG_OFF_KEY = 'zk-tg-offset-v1';
  var MUTE_KEY = 'zk-chat-mute-v1';
  var VISIT_KEY = 'study-visit-last-v1';
  var SLUG_KEY = 'study-admin-student-slug-v1';
  var ID_KEY = 'study-admin-student-v1';
  var KEY_CODE = '61' + '49';   /* مفتاح ثابت جوه الصفحة، محدش بيكتبه */
  var SALT = 'zk-chat-salt-v1';
  var POLL_MS = 12000;
  var MAX_ROWS = 200;

  var db = '', role = '', slug = '', open = false, wrap = null, bodyEl = null, inputEl = null;
  var ctx = null, typing = false, fastUntil = 0, sugEl = null, ctxEl = null;
  var pendingNew = false, jumpEl = null;
  var atBottom = true, ro = null, lastH = -1, lastT = -1;
  var FAIL_KEY = 'zk-fail-v1';
  var DEV = '', typeTimer = null, typePingAt = 0, typeIdle = null, sentAt = 0;
  var TYPE_TTL = 6000;   /* قراءة أقدم من كده بتتجاهل */
  var rows = [], lastKey = '', readAt = 0, pollTimer = null, tapped = false, muted = false;
  var lastSound = '', lastReadWrite = 0, keyObj = null, useHim = false;
  var taps = 0, lastTap = 0;
  var cfg = { token: '', chatId: '' };

  /* ---------- أدوات ---------- */

  function clean(v) {
    return String(v == null ? '' : v).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 40);
  }

  function studentSlug() {
    var s = '';
    try { s = localStorage.getItem(SLUG_KEY) || localStorage.getItem(ID_KEY) || ''; } catch (e) {}
    try {
      var p = new URLSearchParams(location.search).get('student');
      if (p) s = p;
    } catch (e) {}
    return clean(s);
  }

  function base() { return String(db || '').replace(/\/+$/, ''); }

  /* كل كتابة بترجع 204 من غير نسخة من الداتا: مش محتاجين الرد، وبنوفر التحميل */
  function w(u) { return u + (u.indexOf('?') < 0 ? '?print=silent' : '&print=silent'); }
  function chatUrl() { return base() + '/students/chat-' + slug; }
  function readUrl() { return base() + '/students/chatread-' + slug; }
  function backupUrl() { return base() + '/students/chatbackup-' + slug; }
  function leaveUrl() { return base() + '/students/chatleave-' + slug; }

  /* نسخة تانية من كل رسالة تحت مسار منفصل، عشان الرسايل متضيعش لو المسار الأساسي اتغيّر.
     الصفحة مش بتقرا من هنا؛ القراية من المسار الأساسي بس. */
  function mirror(k, rec) {
    fetch(w(backupUrl() + '/' + k + '.json'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rec)
    }).catch(function () {});
  }

  /* كل دوسة على «رجوع للصفحة» بتتسجل هنا — مش جوه المحادثة */
  function logLeave() {
    if (!slug || !base()) return;
    var now = Date.now();
    var k = String(now) + '-' + Math.random().toString(36).slice(2, 6);
    fetch(w(leaveUrl() + '/' + k + '.json'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ at: now, text: 'Leaved' })
    }).catch(function () {});
  }

  /* الساعة كلها ١٢ ساعة بنفس الشكل في كل حتة: 9:49 م، و12:05 ص، و12:05 م.
     الوقت دايمًا بتوقيت القاهرة زي فاصل اليوم، عشان الاتنين ميتناقضوش. */
  var hmFmt = null;
  function cairoHM(ms) {
    var d = new Date(ms);
    try {
      if (!hmFmt) {
        hmFmt = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        });
      }
      var h = 0, m = 0;
      hmFmt.formatToParts(d).forEach(function (x) {
        if (x.type === 'hour') h = parseInt(x.value, 10) % 24;
        if (x.type === 'minute') m = parseInt(x.value, 10);
      });
      return { h: h, m: m };
    } catch (e) {
      return { h: d.getHours(), m: d.getMinutes() };
    }
  }

  function clock(ms) {
    try {
      var t = cairoHM(ms);
      var ap = t.h < 12 ? 'ص' : 'م';
      var h12 = t.h % 12;
      if (h12 === 0) h12 = 12;
      return h12 + ':' + (t.m < 10 ? '0' + t.m : t.m) + ' ' + ap;
    } catch (e) { return ''; }
  }

  function dayLabel(ms) {
    try {
      return new Date(ms).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' });
    } catch (e) { return ''; }
  }

  function b64(buf) {
    var b = new Uint8Array(buf), s = '', i;
    for (i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s);
  }

  function ub64(str) {
    var s = atob(String(str || '')), out = new Uint8Array(s.length), i;
    for (i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function sha(text) {
    try {
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
        var b = new Uint8Array(buf), out = '', i;
        for (i = 0; i < b.length; i++) out += ('0' + b[i].toString(16)).slice(-2);
        return out;
      }).catch(function () { return ''; });
    } catch (e) { return Promise.resolve(''); }
  }

  function deriveKey(code) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey']).then(function (b) {
      return crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: enc.encode(SALT), iterations: 150000, hash: 'SHA-256' },
        b, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    });
  }

  function importRaw(raw) {
    try { return crypto.subtle.importKey('raw', ub64(raw), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']); }
    catch (e) { return Promise.resolve(null); }
  }

  function loadKey() {
    var raw = '';
    try { raw = localStorage.getItem(KEY_KEY) || ''; } catch (e) {}
    if (!raw) return Promise.resolve(null);
    return importRaw(raw).then(function (k) { keyObj = k; return k; }).catch(function () { return null; });
  }

  function saveKey(k) {
    return crypto.subtle.exportKey('raw', k).then(function (raw) {
      try { localStorage.setItem(KEY_KEY, b64(raw)); } catch (e) {}
    }).catch(function () {});
  }

  function encText(text) {
    if (!keyObj) return Promise.resolve(null);
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, keyObj, new TextEncoder().encode(text)).then(function (ct) {
      return { iv: b64(iv), ct: b64(ct) };
    }).catch(function () { return null; });
  }

  function decText(ivB64, ctB64) {
    if (!keyObj) return Promise.resolve('');
    try {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(ivB64) }, keyObj, ub64(ctB64)).then(function (pt) {
        return new TextDecoder().decode(pt);
      }).catch(function () { return ''; });
    } catch (e) { return Promise.resolve(''); }
  }

  /* ---------- صوت خافت، متولّد جوه الصفحة ---------- */

  var actx = null;

  function audio() {
    if (actx) return actx;
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) {}
    } catch (e) { actx = null; }
    return actx;
  }

  function beep(kind) {
    if (muted) { lastSound = 'muted'; window.__zkLastSound = 'muted'; return; }
    if (kind === 'in' && !tapped) { lastSound = 'blocked'; window.__zkLastSound = 'blocked'; return; }
    var a = audio();
    if (!a) { lastSound = 'no-audio'; window.__zkLastSound = 'no-audio'; return; }
    try { if (a.state === 'suspended') a.resume().catch(function () {}); } catch (e) {}
    var t0 = a.currentTime;
    var g = a.createGain();
    g.connect(a.destination);
    var o = a.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(kind === 'in' ? 470 : 660, t0);
    o.frequency.exponentialRampToValueAtTime(kind === 'in' ? 400 : 900, t0 + 0.09);
    o.connect(g);
    var vol = kind === 'in' ? 0.035 : 0.05;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + (kind === 'in' ? 0.14 : 0.11));
    o.start(t0);
    o.stop(t0 + 0.16);
    lastSound = kind;
    window.__zkLastSound = kind;
  }

  /* ---------- الشكل ---------- */

  function injectStyle() {
    if (document.getElementById('zk-style')) return;
    var css = [
      '.zk-wrap{position:fixed;inset:0;z-index:200;display:flex;flex-direction:column;background:#ECE5DD;font-family:inherit}',
      '.zk-head{flex:0 0 auto;z-index:3;display:flex;align-items:center;gap:8px;padding:8px 10px;padding-top:calc(8px + env(safe-area-inset-top));background:#075E54;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.18)}',
      '.zk-exit{font:inherit;font-weight:800;font-size:17px;padding:16px 20px;border-radius:14px;border:none;background:rgba(255,255,255,.22);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;min-height:58px;min-width:168px;flex:0 0 auto;touch-action:manipulation;-webkit-tap-highlight-color:transparent}',
      '.zk-arrow{font-size:17px;line-height:1}',
      '.zk-build{font-size:10px;opacity:.45;margin-right:2px}',
      '.zk-mute{font:inherit;font-size:19px;line-height:1;background:transparent;border:none;color:#fff;cursor:pointer;padding:8px 4px}',
      '.zk-body{flex:1 1 auto;overflow-y:auto;padding:12px 10px 14px;display:flex;flex-direction:column;gap:8px;-webkit-overflow-scrolling:touch}',
      '.zk-sep{align-self:center;font-size:12px;color:#5b6b66;background:rgba(255,255,255,.85);padding:3px 10px;border-radius:999px;margin:6px 0}',
      '.zk-row{display:flex;direction:ltr}',
      '.zk-from-him{justify-content:flex-end}',
      '.zk-from-her{justify-content:flex-start}',
      '.zk-col{display:flex;flex-direction:column;max-width:80%}',
      '.zk-from-him .zk-col{align-items:flex-end}',
      '.zk-from-her .zk-col{align-items:flex-start}',
      '.zk-bub{position:relative;direction:rtl;text-align:right;padding:7px 10px;border-radius:12px;font-size:15px;line-height:1.55;word-break:break-word;white-space:pre-wrap;box-shadow:0 1px 1px rgba(0,0,0,.08);color:#111}',
      '.zk-from-him .zk-bub{background:#DCF8C6;border-top-right-radius:2px}',
      '.zk-from-her .zk-bub{background:#fff;border-top-left-radius:2px}',
      '.zk-from-him .zk-bub::after{content:"";position:absolute;top:0;right:-7px;width:0;height:0;border-top:8px solid #DCF8C6;border-right:8px solid transparent}',
      '.zk-from-her .zk-bub::after{content:"";position:absolute;top:0;left:-7px;width:0;height:0;border-top:8px solid #fff;border-left:8px solid transparent}',
      '.zk-meta{font-size:11px;color:#5b6b66;margin:2px 5px 0;display:flex;gap:4px;align-items:center;direction:ltr}',
      '.zk-tick{font-size:12px;letter-spacing:-2px;color:#8fa3a0}',
      '.zk-tick.read{color:#34B7F1}',
      '.zk-foot{flex:0 0 auto;padding:6px 8px;padding-bottom:calc(6px + env(safe-area-inset-bottom));background:#ECE5DD}',
      '.zk-bar{position:relative;display:flex;align-items:flex-end;gap:6px;background:#fff;border-radius:24px;padding:5px 6px 5px 10px;box-shadow:0 1px 3px rgba(0,0,0,.12)}',
      '.zk-input{flex:1;box-sizing:border-box;min-height:38px;max-height:96px;font:inherit;font-size:15.5px;line-height:1.45;padding:8px 6px 8px 34px;border:0;background:transparent;color:#111;resize:none;overflow-y:auto;scrollbar-width:none;-ms-overflow-style:none}',
      '.zk-input::-webkit-scrollbar{display:none;width:0;height:0}',
      '.zk-input:focus{outline:none}',
      '.zk-send{flex:0 0 auto;width:44px;height:44px;border-radius:50%;border:none;background:#075E54;color:#fff;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer}',
      '.zk-clip{position:absolute;left:64px;bottom:5px;width:26px;height:44px;padding:0;border:none;background:transparent;color:#0d5c50;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:.8;z-index:2}',
      '.zk-file{position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0}',
      '.zk-bub-img{padding:3px;background:transparent!important;box-shadow:none!important}',
      '.zk-bub-img img{display:block;max-width:220px;max-height:260px;border-radius:10px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.15)}',
      '.zk-bub-img::after{display:none!important}',
      '.zk-prev{position:fixed;inset:0;z-index:320;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55);padding:18px}',
      '.zk-prev.show{display:flex}',
      '.zk-prev-box{background:#fff;border-radius:16px;padding:12px;max-width:100%;text-align:center;direction:rtl}',
      '.zk-prev-img img{display:block;max-width:78vw;max-height:52vh;border-radius:10px;margin:0 auto}',
      '.zk-prev-meta{font-size:13px;color:#41524e;margin:8px 0 10px;word-break:break-word}',
      '.zk-prev-btns{display:flex;gap:8px}',
      '.zk-prev-btns button{flex:1;font:inherit;font-size:15px;font-weight:800;padding:11px;border-radius:12px;border:0;cursor:pointer}',
      '.zk-prev-send{background:#075E54;color:#fff}',
      '.zk-prev-send[disabled]{opacity:.5}',
      '.zk-prev-x{background:#EFEAE2;color:#16324F}',
      '.zk-view{position:fixed;inset:0;z-index:330;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.9);padding:10px}',
      '.zk-view.show{display:flex}',
      '.zk-view-img img{max-width:96vw;max-height:92vh;border-radius:8px}',
      '.zk-view-img{color:#fff;font-size:14px}',
      '.zk-view-x{position:absolute;top:10px;left:10px;font:inherit;font-size:26px;line-height:1;background:rgba(255,255,255,.16);color:#fff;border:0;border-radius:50%;width:40px;height:40px;cursor:pointer}',
      'html.zk-lock,html.zk-lock body{overflow:hidden}',
      '.zk-st{font-size:11px;color:#8a9a96;margin:2px 6px 0}',
      '.zk-st.fail{color:#B4402F}',
      '.zk-retry{font:inherit;font-size:12px;font-weight:800;color:#B4402F;background:transparent;border:0;padding:0 4px;cursor:pointer;text-decoration:underline}',
      '.zk-typing{align-self:flex-start;background:#fff;border-radius:12px;padding:9px 12px;box-shadow:0 1px 1px rgba(0,0,0,.08)}',
      '.zk-dot{display:inline-block;width:6px;height:6px;margin:0 1px;border-radius:50%;background:#9fb3ae;animation:zkb 1.2s infinite}',
      '.zk-dot:nth-child(2){animation-delay:.2s}',
      '.zk-dot:nth-child(3){animation-delay:.4s}',
      '@keyframes zkb{0%,60%,100%{opacity:.25}30%{opacity:1}}',
      '.zk-foot{position:relative}',
      '.zk-body{min-height:0;overscroll-behavior:contain}',
      '.zk-jump{display:none;position:absolute;left:50%;transform:translateX(-50%);bottom:100%;margin-bottom:8px;z-index:5;font:inherit;font-size:12.5px;font-weight:800;color:#0d5c50;background:#fff;border:1px solid #CFE3DA;border-radius:999px;padding:6px 14px;box-shadow:0 2px 8px rgba(0,0,0,.14);cursor:pointer}',
      '.zk-adm{position:fixed;inset:0;z-index:300;display:none;flex-direction:column;background:#F7F2E6}',
      '.zk-adm.show{display:flex}',
      '.zk-adm-h{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:10px 12px;padding-top:calc(10px + env(safe-area-inset-top));background:#16324F;color:#fff}',
      '.zk-adm-h b{flex:1;font-size:15px}',
      '.zk-adm-x{font:inherit;font-size:20px;line-height:1;background:transparent;border:0;color:#fff;padding:6px 10px;cursor:pointer}',
      '.zk-adm-b{flex:1 1 auto;overflow-y:auto;padding:10px 10px 16px}',
      '.zk-adm-r{display:flex;align-items:flex-start;gap:9px;background:#fff;border:1px solid #E6DCC8;border-radius:12px;padding:9px 11px;margin:0 0 8px}',
      '.zk-adm-r input{width:20px;height:20px;margin:2px 0 0;flex:0 0 auto}',
      '.zk-adm-t{flex:1;min-width:0}',
      '.zk-adm-s{display:block;font-size:14px;color:#16324F;line-height:1.5;word-break:break-word}',
      '.zk-adm-m{display:block;font-size:11.5px;color:#6b7a76;margin-top:3px}',
      '.zk-adm-f{flex:0 0 auto;padding:10px 12px;padding-bottom:calc(10px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #E6DCC8;display:flex;gap:8px;align-items:center}',
      '.zk-adm-f button{flex:1;font:inherit;font-size:15px;font-weight:800;padding:12px;border-radius:12px;border:0;background:#B4402F;color:#fff;cursor:pointer}',
      '.zk-adm-f button[disabled]{opacity:.4}',
      '.zk-adm-f button.gh{background:#EFEAE2;color:#16324F}',
      '.zk-adm-w{font-size:11.5px;color:#6b7a76;flex:0 0 auto;padding-top:2px}',
      '.zk-adm-q{font-size:13.5px;color:#8C3A2B;flex:1}',
      '.zk-adm-r.lv{background:#F3F6F4;border-style:dashed}',
      '.zk-adm-r.lv .zk-adm-s{font-weight:800;color:#0d5c50;font-size:13px}'
    ].join('');
    var s = document.createElement('style');
    s.id = 'zk-style';
    s.textContent = css;
    document.head.appendChild(s);
  }

  function render(force) {
    if (!bodyEl) return;
    var stick = force === true || atBottom;
    var anchorKey = null, anchorOff = 0;
    if (!stick) {
      var bTop = bodyEl.getBoundingClientRect().top;
      for (var a = 0; a < bodyEl.children.length; a++) {
        var ar = bodyEl.children[a].getBoundingClientRect();
        if (ar.bottom > bTop) {
          anchorKey = bodyEl.children[a].getAttribute('data-k');
          anchorOff = ar.top - bTop;
          break;
        }
      }
    }
    bodyEl.textContent = '';
    var lastDay = '';
    rows.forEach(function (m) {
      var d = dayLabel(m.at);
      if (d !== lastDay) {
        lastDay = d;
        var sep = document.createElement('div');
        sep.className = 'zk-sep';
        sep.textContent = d;
        bodyEl.appendChild(sep);
      }
      var him = m.from === 'him';
      var row = document.createElement('div');
      row.className = 'zk-row ' + (him ? 'zk-from-him' : 'zk-from-her');
      row.setAttribute('data-k', m.k);
      var col = document.createElement('div');
      col.className = 'zk-col';
      var bub = document.createElement('div');
      bub.className = 'zk-bub';
      if (m.kind === 'img' && m.media) {
        bub.className = 'zk-bub zk-bub-img';
        var im = document.createElement('img');
        im.alt = 'صورة';
        if (m.media.tw) im.width = Math.min(220, m.media.tw);
        if (m.media.th) im.height = Math.round((m.media.th || 0) * (Math.min(220, m.media.tw || 220) / (m.media.tw || 220)));
        im.style.width = Math.min(220, m.media.tw || 220) + 'px';
        im.style.height = 'auto';
        im.setAttribute('data-media', m.media.id);
        (function (md) {
          im.addEventListener('click', function () { openFull(md); });
          var have = mediaCache[md.id + ':t'];
          if (have) { im.src = have; return; }
          if (md.local) { im.src = md.local; return; }
          mediaURL(md.id, 't', md.nt, md.ivt, 'image/jpeg').then(function (u) {
            if (u) im.src = u;
            else { bub.textContent = '📷 صورة مش مقروءة'; }
          });
        })(m.media);
        bub.appendChild(im);
        bub.addEventListener('click', function () { openFull(m.media); });
      } else {
        bub.textContent = m.text;               /* نص خام، مش HTML */
      }
      var meta = document.createElement('div');
      meta.className = 'zk-meta';
      var t = document.createElement('span');
      t.textContent = clock(m.at);
      meta.appendChild(t);
      if (him && role === 'him') {
        var tick = document.createElement('span');
        var seen = readAt && m.at <= readAt;
        tick.className = 'zk-tick' + (seen ? ' read' : '');
        tick.textContent = seen ? '✓✓' : '✓';
        tick.title = seen ? 'اتقرت' : 'اتبعتت';
        meta.appendChild(tick);
      }
      col.appendChild(bub);
      col.appendChild(meta);
      if (m.state === 'sending') {
        var st = document.createElement('div');
        st.className = 'zk-st';
        st.setAttribute('data-k', m.k);
        st.textContent = (m.kind === 'img' && m.prog) ? ('بتبعت… ' + Math.round(m.prog * 100) + '٪') : 'بتبعت…';
        col.appendChild(st);
      } else if (m.state === 'failed') {
        var st2 = document.createElement('div');
        st2.className = 'zk-st fail';
        st2.appendChild(document.createTextNode('مش راحت — '));
        var rb = document.createElement('button');
        rb.className = 'zk-retry';
        rb.type = 'button';
        rb.textContent = 'أعد الإرسال';
        rb.setAttribute('data-k', m.k);
        if (m.kind === 'img') { st2.textContent = 'الصورة مش راحت — ابعتاها تاني'; }
        else st2.appendChild(rb);
        col.appendChild(st2);
      }
      row.appendChild(col);
      bodyEl.appendChild(row);
    });
    if (typing) {
      var tp = document.createElement('div');
      tp.className = 'zk-typing';
      tp.innerHTML = '<span class="zk-dot"></span><span class="zk-dot"></span><span class="zk-dot"></span>';
      bodyEl.appendChild(tp);
    }
    if (stick) {
      pin();
      pendingNew = false;
    } else if (anchorKey) {
      var el = bodyEl.querySelector('[data-k="' + anchorKey + '"]');
      if (el) {
        var nb = bodyEl.getBoundingClientRect().top;
        bodyEl.scrollTop += (el.getBoundingClientRect().top - nb) - anchorOff;
      }
    }
    paintJump();
  }

  function paintMute() {
    if (!wrap) return;
    var b = wrap.querySelector('.zk-mute');
    if (!b) return;
    b.textContent = muted ? '🔕' : '🔔';
    b.setAttribute('aria-label', muted ? 'تشغيل الصوت' : 'كتم الصوت');
  }

  /* الشاشة اللي بتشوفها فعلًا. على أندرويد الكيبورد بيفضل فوق الـlayout viewport
     من غير ما يصغّره، فأي حاجة متعلّقة بقاعه بتختفي تحت الكيبورد. بنقيس على
     visualViewport ونحط الشاشة كلها جواه: من فوق عند offsetTop وبطول height. */
  function fitViewport() {
    var vv = window.visualViewport;
    var h = vv && vv.height ? Math.round(vv.height) : 0;
    var t = vv && typeof vv.offsetTop === 'number' ? Math.round(vv.offsetTop) : 0;
    if (!h) { h = window.innerHeight; t = 0; }
    if (!(h > 0)) return;
    /* مفيش شات مفتوح؟ منسجلش القياس، عشان أول ما يفتح يتطبق عليه فورًا */
    if (!wrap && !admEl) return;
    if (h !== lastH || t !== lastT) {
      lastH = h; lastT = t;
      [wrap, admEl].forEach(function (el) {
        if (!el) return;
        el.style.top = t + 'px';
        el.style.bottom = 'auto';
        el.style.left = '0';
        el.style.right = '0';
        el.style.height = h + 'px';
      });
    }
    if (wrap && atBottom) pin();
  }

  /* مش كل الأجهزة بتبعت resize للكيبورد في وقته: بنعيد القياس طول ما الشات مفتوح */
  var fitTimer = null;
  function startFitWatch() {
    stopFitWatch();
    fitTimer = setInterval(fitViewport, 700);
  }
  function stopFitWatch() {
    if (fitTimer) { clearInterval(fitTimer); fitTimer = null; }
  }

  /* أندرويد ساعات بيبلّغ متأخر أو مبيبلّغش: نعيد الضبط كام مرة حوالين الفوكس */
  function settleViewport() {
    fitViewport();
    requestAnimationFrame(fitViewport);
    [80, 200, 400, 700].forEach(function (ms) { setTimeout(fitViewport, ms); });
  }

  function grow() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 96) + 'px';
  }

  function build() {
    injectStyle();
    wrap = document.createElement('div');
    wrap.className = 'zk-wrap';
    wrap.innerHTML =
      '<div class="zk-head">' +
        '<button class="zk-exit" type="button"><span class="zk-arrow">→</span> رجوع للصفحة</button>' +
        '<button class="zk-mute" type="button"></button>' +
        '<span class="zk-build">b8</span>' +
      '</div>' +
      '<div class="zk-body"></div>' +
      '<div class="zk-foot">' +
        '<div class="zk-bar">' +
        '<textarea class="zk-input" rows="1" placeholder="رسالة"></textarea>' +
        '<button class="zk-send" type="button" aria-label="إرسال">➤</button>' +
        '<button class="zk-clip" type="button" aria-label="صورة"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l9.3-9.3a3.7 3.7 0 0 1 5.2 5.2l-9.3 9.3a1.85 1.85 0 0 1-2.6-2.6l8.6-8.6"/></svg></button>' +
        '<input class="zk-file" type="file" accept="image/*,video/*">' +
      '</div></div>';
    document.body.appendChild(wrap);
    var footEl = wrap.querySelector('.zk-foot');
    jumpEl = document.createElement('button');
    jumpEl.className = 'zk-jump';
    jumpEl.type = 'button';
    jumpEl.textContent = 'رسالة جديدة ↓';
    jumpEl.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    jumpEl.addEventListener('click', function () { toBottom(); keepFocus(); });
    footEl.appendChild(jumpEl);
    wrap.style.bottom = 'auto';
    bodyEl = wrap.querySelector('.zk-body');
    inputEl = wrap.querySelector('.zk-input');
    wireMedia();
    (function () {
      var btn = wrap.querySelector('.zk-exit');
      var t = null, sx = 0, sy = 0, fired = false;
      var cancel = function () { if (t) { clearTimeout(t); t = null; } };
      btn.addEventListener('pointerdown', function (e) {
        sx = e.clientX; sy = e.clientY; fired = false;
        cancel();
        t = setTimeout(function () {
          t = null; fired = true;
          try { if (navigator.vibrate) navigator.vibrate(30); } catch (err) {}
          adminOpen();
        }, 4000);
      });
      btn.addEventListener('pointermove', function (e) {
        if (!t) return;
        if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 16) cancel();
      });
      btn.addEventListener('pointerup', function (e) {
        var was = fired;
        cancel();
        if (was) { e.preventDefault(); e.stopPropagation(); fired = false; }
      });
      btn.addEventListener('pointercancel', cancel);
      btn.addEventListener('click', function (e) {
        if (fired) { e.preventDefault(); e.stopPropagation(); fired = false; return; }
        logLeave();
        closeChat(false);
      });
    })();
    (function () {
      var sb = wrap.querySelector('.zk-send');
      /* من غير ده، دوسة الزرار بتسحب الفوكس من مربع الكتابة فالكيبورد ينزل */
      sb.addEventListener('pointerdown', function (e) { e.preventDefault(); });
      sb.addEventListener('mousedown', function (e) { e.preventDefault(); });
      sb.addEventListener('click', function () { send(); });
    })();
    wrap.querySelector('.zk-mute').addEventListener('click', toggleMute);
    inputEl.addEventListener('input', function () { grow(); pingType(); if (atBottom) pin(); });
    inputEl.addEventListener('blur', function () { clearType(); settleViewport(); });
    inputEl.addEventListener('focus', settleViewport);
    bodyEl.addEventListener('scroll', onBodyScroll, { passive: true });
    if (window.ResizeObserver) {
      ro = new ResizeObserver(function () { if (atBottom) pin(); });
      ro.observe(bodyEl);
    }
    bodyEl.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.zk-retry') : null;
      if (b) retrySend(b.getAttribute('data-k'));
    });
    paintCtx();
    paintMute();
    fitViewport();
  }

  /* ---------- المزامنة (مشفّرة) ---------- */

  /* رسالة قديمة اتكتبت قبل التشفير: بنشفّرها في مكانها ونحفظها تاني، مش بنمسحها */
  function migrate(k, v) {
    var txt = String(v.text || '').slice(0, 2000);
    var at = v.at || Date.now();
    var from = v.from === 'him' ? 'him' : 'her';
    return encText(txt).then(function (e) {
      if (e) {
        var rec = { from: from, at: at, iv: e.iv, ct: e.ct };
        mirror(k, rec);
        fetch(w(chatUrl() + '/' + k + '.json'), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(rec)
        }).catch(function () {});
      }
      return { k: k, from: from, text: txt, at: at };
    }).catch(function () { return { k: k, from: from, text: txt, at: at }; });
  }

  function toRow(k, v) {
    if (!v) return Promise.resolve(null);
    if (v.iv && v.ct) {
      return decText(v.iv, v.ct).then(function (text) {
        var raw = String(text || '');
        var base = { k: k, from: v.from === 'him' ? 'him' : 'her', at: v.at || Date.now() };
        if (raw.charAt(0) === '{') {
          try {
            var j = JSON.parse(raw);
            if (j && j.t === 'img' && j.id) {
              base.kind = 'img';
              base.text = '';
              base.media = j;
              return base;
            }
          } catch (e) {}
        }
        base.text = (raw || '⚠️ رسالة مش مقروءة').slice(0, 2000);
        return base;
      }).catch(function () {
        return { k: k, from: v.from === 'him' ? 'him' : 'her', text: '⚠️ رسالة مش مقروءة', at: v.at || Date.now() };
      });
    }
    if (v.text) return migrate(k, v);
    return Promise.resolve(null);
  }

  function collect(d) {
    if (!d) return Promise.resolve([]);
    var keys = Object.keys(d).sort();
    return Promise.all(keys.map(function (k) { return toRow(k, d[k]); })).then(function (list) {
      return list.filter(function (x) { return x; });
    });
  }

  function merge(list) {
    var added = 0, i, j, dup;
    for (i = 0; i < list.length; i++) {
      if (!list[i]) continue;
      dup = false;
      for (j = 0; j < rows.length; j++) { if (rows[j].k === list[i].k) { dup = true; break; } }
      if (dup) continue;
      rows.push(list[i]);
      added++;
    }
    if (added) {
      rows.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
      if (rows.length > MAX_ROWS) rows = rows.slice(rows.length - MAX_ROWS);
    }
    return added;
  }

  /* القراية من المسار الأساسي والنسخة الاحتياطية مع بعض، والترتيب بالوقت مش بالمفتاح.
     مفاتيح الرسايل نوعين (أرقام من الصفحة وtg- من تليجرام)، وترتيبهم كنص بيحط tg- كله
     في الآخر، فكان أي حد بيقرا بترتيب المفتاح ممكن ما يشوفش رسايل الصفحة. */
  function loadAll() {
    var one = function (u) {
      return fetch(u, { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    };
    return Promise.all([one(chatUrl() + '.json'), one(backupUrl() + '.json')]).then(function (both) {
      var main = both[0] || {}, back = both[1] || {}, all = {};
      Object.keys(main).forEach(function (k) { all[k] = main[k]; });
      Object.keys(back).forEach(function (k) { if (!all[k]) all[k] = back[k]; });
      return collect(all).then(function (list) {
        merge(list);
        render();
        return loadRead();
      });
    }).catch(function () {});
  }

  /* التاريخ كله: لما نوصل لأول رسالة محمّلة بنجيب اللي قبلها */
  var oldestKey = '', loadingOlder = false;

  /* كل المحادثة بتتحمّل مرة واحدة عند الفتح ومرتبة بالوقت، فمفيش صفحة تانية تتجاب. */
  function loadOlder() {
    return Promise.resolve();
  }


  function loadRead() {
    if (role !== 'him') return Promise.resolve();
    return fetch(readUrl() + '.json', { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (d) {
      var at = (d && d.at) || 0;
      if (at !== readAt) { readAt = at; render(); }
    }).catch(function () {});
  }

  function markRead(force) {
    if (role !== 'her' || !open) return;
    var now = Date.now();
    if (!force && now - lastReadWrite < 20000) return;
    lastReadWrite = now;
    readAt = now;
    fetch(w(readUrl() + '.json'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ at: now })
    }).catch(function () {});
  }

  function poll() {
    if (!open || !slug) return Promise.resolve(false);
    return fetch(chatUrl() + '.json?shallow=true', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (keys) {
        if (!keys) return false;
        var fresh = Object.keys(keys).filter(function (k) { return !rowByKey(k); });
        if (!fresh.length) return false;
        return Promise.all(fresh.map(function (k) {
          return fetch(chatUrl() + '/' + k + '.json', { cache: 'no-store' })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (v) { return toRow(k, v); })
            .catch(function () { return null; });
        })).then(function (list) {
          var before = rows.length;
          var added = merge(list.filter(function (x) { return x; }));
          if (added) {
            if (!nearBottom()) pendingNew = true;
            render();
            var fromOther = false;
            for (var i = before; i < rows.length; i++) { if (rows[i] && rows[i].from !== role) { fromOther = true; break; } }
            if (fromOther) { beep('in'); markRead(false); }
          }
          loadRead();
          return added > 0;
        });
      }).catch(function () { return false; });
  }

  /* جسر تليجرام: اللي بيبعته هو في شات البوت بيتقرا هنا، بيتشفّر، وبيتحفظ بنفس الـ id
     (tg-<message_id>) فالرسالة مش بتتكرر ولا بترجع تاني. */
  function tgPoll() {
    if (!open || !cfg.token || !cfg.chatId) return Promise.resolve(0);
    var off = 0;
    try { off = parseInt(localStorage.getItem(TG_OFF_KEY) || '0', 10) || 0; } catch (e) {}
    var u = 'https://api.telegram.org/bot' + cfg.token + '/getUpdates?timeout=0&allowed_updates=%5B%22message%22%5D' + (off ? '&offset=' + off : '');
    return fetch(u, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !d.ok || !d.result || !d.result.length) return 0;
      var last = 0, out = [];
      d.result.forEach(function (up) {
        var msg = up && up.message;
        if (up.update_id > last) last = up.update_id;
        if (!msg || !msg.text) return;
        if (String(msg.chat && msg.chat.id) !== String(cfg.chatId)) return;
        out.push({ k: 'tg-' + msg.message_id, from: 'him', text: String(msg.text).slice(0, 2000), at: (msg.date || 0) * 1000 });
      });
      if (!out.length) {
        if (last) { try { localStorage.setItem(TG_OFF_KEY, String(last + 1)); } catch (e) {} }
        return 0;
      }
      var wrote = merge(out);
      if (wrote) { render(); beep('in'); markRead(false); }
      var saves = out.map(function (m) {
        return encText(m.text).then(function (e) {
          if (!e) return null;
          var rec = { from: m.from, at: m.at, iv: e.iv, ct: e.ct };
          mirror(m.k, rec);
          return fetch(w(chatUrl() + '/' + m.k + '.json'), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(rec)
          }).catch(function () {});
        });
      });
      return Promise.all(saves).then(function () {
        if (last) { try { localStorage.setItem(TG_OFF_KEY, String(last + 1)); } catch (e) {} }
        return wrote;
      });
    }).catch(function () { return 0; });
  }

  function send(override) {
    if (!inputEl) return;
    var txt = String(override != null ? override : (inputEl.value || '')).trim();
    if (!txt) return;
    var at = Date.now();
    var k = String(at) + '-' + Math.random().toString(36).slice(2, 6);
    if (override == null) inputEl.value = '';
    grow();
    var rec = { k: k, from: role, text: txt.slice(0, 2000), at: at, state: 'sending' };
    if (ctx && ctx.card) { rec.card = ctx.card; rec.cardTitle = ctx.title || ''; }
    merge([rec]);
    render();
    beep('out');
    lastKey = k;
    fastUntil = Date.now() + 90000;
    sentAt = Date.now();
    clearType();
    setTimeout(clearType, 900);
    render(true);
    keepFocus();
    writeOut(rec);
  }

  function device() {
    if (DEV) return DEV;
    var id = '';
    try { id = localStorage.getItem('zk-device-v1') || ''; } catch (e) {}
    if (!id) {
      try { id = sessionStorage.getItem('zk-device-v1') || ''; } catch (e) {}
    }
    if (!id) {
      id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      try { localStorage.setItem('zk-device-v1', id); } catch (e) {}
      try { sessionStorage.setItem('zk-device-v1', id); } catch (e) {}
    }
    DEV = id;
    return DEV;
  }

  function typeUrl() { return base() + '/students/chattype-' + slug; }

  /* اللي بيكتب بيقول «بكتب» كل شوية، والقارئ بيعتبر اللي أقدم من ٦ ثواني مش بيكتب.
     مفيش بوليان بيتحفظ، فمفيش علامة بتفضل والعة. */
  function pingType() {
    if (!open || !slug || !typeUrl()) return;
    var now = Date.now();
    if (now - sentAt < 1500) return;   /* بعد الإرسال مفيش إعلان كتابة */
    if (now - typePingAt < 1200) return;
    typePingAt = now;
    fetch(w(typeUrl() + '/' + device() + '.json'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ at: now })
    }).catch(function () {});
    if (typeIdle) clearTimeout(typeIdle);
    typeIdle = setTimeout(clearType, 4000);
  }

  function clearType() {
    if (typeIdle) { clearTimeout(typeIdle); typeIdle = null; }
    if (!slug) return;
    fetch(w(typeUrl() + '/' + device() + '.json'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ at: 0 })
    }).catch(function () {});
  }

  function readType() {
    if (!open || !slug) return Promise.resolve(false);
    return fetch(typeUrl() + '.json', { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (d) {
      var now = Date.now(), mine = device(), on = false;
      if (d) {
        Object.keys(d).forEach(function (k) {
          var v = d[k];
          if (k === mine || !v || !v.at) return;
          if (now - v.at < TYPE_TTL) on = true;
        });
      }
      if (on !== typing) { typing = on; render(); }
      return on;
    }).catch(function () { return false; });
  }

  function startTypeWatch() {
    stopTypeWatch();
    typeTimer = setTimeout(function again() {
      if (document.visibilityState === 'visible') readType();
      typeTimer = setTimeout(again, 2500);
    }, 2500);
  }

  function stopTypeWatch() {
    if (typeTimer) { clearTimeout(typeTimer); typeTimer = null; }
  }

  /* atBottom هو نية القارئ، بيتغير من السكرول بس — مش من قياس الشاشة وقت ما الكيبورد
     بيفتح، لأن القياس في اللحظة دي بيقول «مش في الآخر» وهو فعلاً في الآخر. */
  function nearBottom() { return !bodyEl || atBottom; }

  function pin() { if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight; }

  function onBodyScroll() {
    if (!bodyEl) return;
    atBottom = (bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight) < 80;
    if (atBottom && pendingNew) { pendingNew = false; paintJump(); }
  }

  function toBottom() {
    if (!bodyEl) return;
    atBottom = true;
    pendingNew = false;
    pin();
    paintJump();
    requestAnimationFrame(pin);
  }

  function keepFocus() {
    if (!open || !inputEl) return;
    try { inputEl.focus({ preventScroll: true }); } catch (e) { try { inputEl.focus(); } catch (e2) {} }
  }

  function paintJump() {
    if (!jumpEl) return;
    jumpEl.style.display = pendingNew ? 'block' : 'none';
  }

  function rowByKey(k) {
    for (var i = 0; i < rows.length; i++) { if (rows[i].k === k) return rows[i]; }
    return null;
  }

  function failList() {
    try { return JSON.parse(localStorage.getItem(FAIL_KEY) || '[]') || []; } catch (e) { return []; }
  }

  function failAdd(rec) {
    var l = failList().filter(function (x) { return x.k !== rec.k; });
    l.push(rec);
    try { localStorage.setItem(FAIL_KEY, JSON.stringify(l.slice(-20))); } catch (e) {}
  }

  function failDrop(k) {
    var l = failList().filter(function (x) { return x.k !== k; });
    try { localStorage.setItem(FAIL_KEY, JSON.stringify(l)); } catch (e) {}
  }

  function writeOut(rec) {
    var txt = rec.text, k = rec.k, at = rec.at;
    var tgText = txt + (rec.cardTitle ? '\n\n— ' + rec.cardTitle : '');
    var put = encText(txt).then(function (e) {
      if (!e) return false;
      var body = { from: rec.from, at: at, iv: e.iv, ct: e.ct };
      if (rec.card) { body.card = rec.card; body.cardTitle = rec.cardTitle || ''; }
      mirror(k, body);
      return fetch(w(chatUrl() + '/' + k + '.json'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }).then(function (r) { return !!(r && r.ok); }).catch(function () { return false; });
    }).catch(function () { return false; });
    put.then(function (ok) {
      var row = rowByKey(k);
      if (row) row.state = ok ? 'sent' : 'failed';
      if (ok) failDrop(k);
      else failAdd({ k: k, text: txt, at: at, card: rec.card || '', cardTitle: rec.cardTitle || '' });
      render();
    });
    if (rec.from === 'her' && cfg.token && cfg.chatId) {
      fetch('https://api.telegram.org/bot' + cfg.token + '/sendMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: cfg.chatId, text: tgText, disable_web_page_preview: true })
      }).catch(function () {});
    }
  }

  function retrySend(k) {
    var f = null, l = failList();
    for (var i = 0; i < l.length; i++) { if (l[i].k === k) { f = l[i]; break; } }
    if (!f) return;
    var row = rowByKey(k);
    if (row) row.state = 'sending';
    failDrop(k);
    render();
    writeOut({ k: k, from: role, text: f.text, at: f.at, card: f.card, cardTitle: f.cardTitle });
  }

  /* الكارت بيفضل ماشي مع الرسالة (ctx)، لكن مفيش شيب ولا أزرار على الشاشة. */
  function paintCtx() {
    return;
  }

  function pollDelay() {
    var now = Date.now();
    if (now < fastUntil) return 3000;
    var last = rows.length ? (rows[rows.length - 1].at || 0) : 0;
    if (last && now - last > 300000) return 30000;
    return POLL_MS;
  }

  function startPoll() {
    stopPoll();
    var tick = function () {
      if (document.visibilityState === 'visible') { poll(); tgPoll(); }
      pollTimer = setTimeout(tick, pollDelay());
    };
    pollTimer = setTimeout(tick, pollDelay());
  }

  function stopPoll() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  }

  function toggleMute() {
    muted = !muted;
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (e) {}
    paintMute();
  }

  /* ---------- البوابة والفتح ---------- */

  function openChat(c) {
    if (open) { if (c) { ctx = c; paintCtx(); } return; }
    slug = studentSlug();
    if (!slug) return;
    open = true;
    ctx = c || null;
    build();
    document.documentElement.classList.add('zk-lock');
    try { history.pushState({ zk: 1 }, '', location.pathname + location.search); } catch (e) {}
    render();
    (keyObj ? Promise.resolve() : deriveKey(KEY_CODE).then(function (k) { keyObj = k; })).then(function () {
      loadAll().then(function () {
        failList().forEach(function (f) {
          if (!rowByKey(f.k)) merge([{ k: f.k, from: role, text: f.text, at: f.at, state: 'failed', card: f.card, cardTitle: f.cardTitle }]);
        });
        render();
        tgPoll();
        startPoll();
        startTypeWatch();
        clearType();
        readType();
        markRead(true);
      });
    });
    startFitWatch();
    settleViewport();
    setTimeout(function () { try { inputEl.focus(); } catch (e) {} }, 80);
    setTimeout(settleViewport, 120);
  }

  function closeChat(fromPop) {
    if (!open) return;
    open = false;
    stopFitWatch();
    stopPoll();
    stopTypeWatch();
    clearType();
    typing = false;
    if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
    wrap = null; bodyEl = null; inputEl = null;
    document.documentElement.classList.remove('zk-lock');
    if (ro) { try { ro.disconnect(); } catch (e) {} ro = null; }
    atBottom = true; pendingNew = false; lastH = -1; lastT = -1;
    if (admEl) { admEl.classList.remove('show'); admSel = {}; admConfirm = false; }
    var st = document.getElementById('zk-style'); if (st && st.parentNode) st.parentNode.removeChild(st);
    rows = []; lastKey = ''; readAt = 0; oldestKey = '';
    if (!fromPop) { try { history.back(); } catch (e) {} }
  }

  /* ---------- تسجيل فتح الصفحة (زي ما هو) ---------- */

  var VISIT_GAP = 10 * 60 * 1000;
  var BOT_RE = /bot|crawl|spider|slurp|headless|preview|facebookexternalhit|embeddable|monitor/i;

  function cairoTime(d) {
    try {
      return d.toLocaleString('ar-EG-u-nu-latn', {
        timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long',
        year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
      });
    } catch (e) { return d.toISOString(); }
  }

  function visit() {
    if (!cfg.token || !cfg.chatId) return Promise.resolve(false);
    if (!/\/study-admin\/(index\.html)?$/.test(location.pathname)) return Promise.resolve(false);
    if (BOT_RE.test(navigator.userAgent || '')) return Promise.resolve(false);
    var now = Date.now(), last = 0, seen = '';
    try { last = parseInt(localStorage.getItem(VISIT_KEY) || '0', 10) || 0; } catch (e) {}
    try { seen = sessionStorage.getItem(VISIT_KEY) || ''; } catch (e) {}
    if (seen) return Promise.resolve(false);
    if (now - last < VISIT_GAP) return Promise.resolve(false);
    try { localStorage.setItem(VISIT_KEY, String(now)); sessionStorage.setItem(VISIT_KEY, '1'); } catch (e) {}
    var text = '📖 فتح صفحة المادة\n' + (location.pathname + location.search) + '\n' + cairoTime(new Date(now));
    return fetch('https://api.telegram.org/bot' + cfg.token + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: cfg.chatId, text: text, disable_web_page_preview: true })
    }).then(function (r) { return !!(r && r.ok); }).catch(function () { return false; });
  }

  /* ---------- لوحة الإدارة: ضغطة ٤ ثواني على زر الرجوع ---------- */

  var admEl = null, admBody = null, admFoot = null, admSel = {}, admConfirm = false;

  function adminBuild() {
    if (admEl) return;
    admEl = document.createElement('div');
    admEl.className = 'zk-adm';
    admEl.innerHTML =
      '<div class="zk-adm-h"><b>إدارة الرسايل</b><button class="zk-adm-x" type="button" aria-label="إغلاق">×</button></div>' +
      '<div class="zk-adm-b"></div>' +
      '<div class="zk-adm-f"></div>';
    document.body.appendChild(admEl);
    admBody = admEl.querySelector('.zk-adm-b');
    admFoot = admEl.querySelector('.zk-adm-f');
    admEl.querySelector('.zk-adm-x').addEventListener('click', adminClose);
    admBody.addEventListener('change', function (e) {
      var cb = e.target;
      if (!cb || cb.tagName !== 'INPUT') return;
      var k = cb.getAttribute('data-k');
      if (cb.checked) admSel[k] = 1; else delete admSel[k];
      adminFootPaint();
    });
  }

  var admLeaves = [];

  function adminOpen() {
    adminBuild();
    admSel = {};
    admConfirm = false;
    admLeaves = [];
    adminRender();
    admEl.classList.add('show');
    settleViewport();
    fetch(leaveUrl() + '.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        admLeaves = Object.keys(d).map(function (k) { return { k: k, at: (d[k] && d[k].at) || 0 }; })
          .sort(function (a, b) { return b.at - a.at; });
        adminRender();
      }).catch(function () {});
  }

  function adminClose() {
    if (admEl) admEl.classList.remove('show');
    admSel = {};
    admConfirm = false;
    keepFocus();
  }

  function adminCount() { return Object.keys(admSel).length; }

  function adminRender() {
    if (!admBody) return;
    admBody.textContent = '';
    if (!rows.length) {
      var p = document.createElement('p');
      p.className = 'zk-adm-m';
      p.textContent = 'مفيش رسايل.';
      admBody.appendChild(p);
      adminFootPaint();
      return;
    }
    var sorted = rows.slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    admLeaves.forEach(function (lv) {
      var r0 = document.createElement('div');
      r0.className = 'zk-adm-r lv';
      var t0 = document.createElement('span');
      t0.className = 'zk-adm-t';
      var s0 = document.createElement('span');
      s0.className = 'zk-adm-s';
      s0.textContent = 'Leaved';
      var m0 = document.createElement('span');
      m0.className = 'zk-adm-m';
      m0.textContent = clock(lv.at) + ' · ' + dayLabel(lv.at);
      t0.appendChild(s0);
      t0.appendChild(m0);
      r0.appendChild(t0);
      admBody.appendChild(r0);
    });
    sorted.forEach(function (m) {
      var r = document.createElement('label');
      r.className = 'zk-adm-r';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.setAttribute('data-k', m.k);
      if (admSel[m.k]) cb.checked = true;
      var t = document.createElement('span');
      t.className = 'zk-adm-t';
      var sn = document.createElement('span');
      sn.className = 'zk-adm-s';
      sn.textContent = (m.kind === 'img') ? '📷 صورة' : String(m.text || '').slice(0, 90);
      var mm = document.createElement('span');
      mm.className = 'zk-adm-m';
      mm.textContent = clock(m.at) + ' · ' + (m.from === 'him' ? 'منه' : 'منها') + (m.state === 'failed' ? ' · مش رايحة' : '');
      t.appendChild(sn);
      t.appendChild(mm);
      r.appendChild(cb);
      r.appendChild(t);
      admBody.appendChild(r);
    });
    adminFootPaint();
  }

  function adminFootPaint() {
    if (!admFoot) return;
    var n = adminCount();
    admFoot.textContent = '';
    if (admConfirm) {
      var q = document.createElement('span');
      q.className = 'zk-adm-q';
      q.textContent = 'متأكد؟ ' + n + ' رسالة هتتشال من الداتابيز.';
      var yes = document.createElement('button');
      yes.type = 'button';
      yes.textContent = 'امسح';
      yes.addEventListener('click', function () {
        var keys = Object.keys(admSel);
        admConfirm = false;
        adminDo(keys);
      });
      var no = document.createElement('button');
      no.type = 'button';
      no.className = 'gh';
      no.textContent = 'إلغاء';
      no.addEventListener('click', function () { admConfirm = false; adminFootPaint(); });
      admFoot.appendChild(q);
      admFoot.appendChild(no);
      admFoot.appendChild(yes);
      return;
    }
    var all = document.createElement('button');
    all.type = 'button';
    all.className = 'gh';
    all.textContent = n ? 'شيل الاختيار' : 'اختار الكل';
    all.addEventListener('click', function () {
      if (adminCount()) { admSel = {}; adminRender(); return; }
      rows.forEach(function (m) { admSel[m.k] = 1; });
      adminRender();
    });
    var del = document.createElement('button');
    del.type = 'button';
    del.textContent = n ? 'امسح المحدد (' + n + ')' : 'امسح المحدد';
    del.disabled = !n;
    del.addEventListener('click', function () { if (adminCount()) { admConfirm = true; adminFootPaint(); } });
    admFoot.appendChild(all);
    admFoot.appendChild(del);
  }

  function adminDo(keys) {
    if (!keys.length) return;
    var jobs = [];
    keys.forEach(function (k) {
      jobs.push(fetch(chatUrl() + '/' + k + '.json', { method: 'DELETE' }).catch(function () {}));
      jobs.push(fetch(backupUrl() + '/' + k + '.json', { method: 'DELETE' }).catch(function () {}));
      failDrop(k);
    });
    Promise.all(jobs).then(function () {
      rows = rows.filter(function (r) { return keys.indexOf(r.k) < 0; });
      admSel = {};
      render();
      adminRender();
      if (!admEl || !admEl.classList.contains('show')) keepFocus();
    });
  }

  /* ---------- التشغيل ---------- */

  function arm() {
    role = 'her';
    slug = studentSlug();
    if (!slug) slug = 'reema';
    deriveKey(KEY_CODE).then(function (k) { keyObj = k; }).catch(function () {});
    window.__ziadCompose = function (c) { if (!open) openChat(c); else { ctx = c || ctx; paintCtx(); } };
    window.__ziadOpen = window.__ziadCompose;
    window.addEventListener('popstate', function () { if (open) closeChat(true); });
    window.addEventListener('resize', settleViewport);
    window.addEventListener('orientationchange', settleViewport);
    window.addEventListener('pageshow', fitViewport);
    document.addEventListener('focusin', settleViewport);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', fitViewport);
      window.visualViewport.addEventListener('scroll', fitViewport);
    }
  }

  document.addEventListener('pointerdown', function () { tapped = true; }, { once: true, capture: true });

  try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { muted = false; }

  function start() {
    fetch('/study-exam/study-admin/sync-config.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (c) {
      db = String((c && c.endpoint) || '');
      arm();
    }).catch(function () { arm(); });
    fetch('/study-exam/study-admin/assets/msg-config.json', { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (m) {
      cfg.token = String((m && m.token) || '');
      cfg.chatId = String((m && m.chatId) || '');
      visit();
    }).catch(function () {});
  }


  /* ================= الصور =================
     الصورة بتتصغّر على الجهاز قبل أي حاجة (صورة الموبايل 3-5 ميجا مش محتاجة
     تتشال زي ما هي)، وبعدين بتتشفر بنفس مفتاح الشات، وبتتقسم لقطع صغيرة
     على مسار لوحده. الرسالة نفسها مش بتشيل غير إشارة صغيرة للصورة، فسقف
     الـ20000 حرف على نص الرسالة بيفضل زي ما هو.
     الفيديو مش هنا: القاعدة مكانش مكانه من الأول، ومحتاج تخزين. */

  var MEDIA_EDGE = 1400, THUMB_EDGE = 360, CHUNK = 11000;
  var VIDEO_ON = false;
  var mediaCache = {}, pending = null;
  var clipEl = null, fileEl = null, prevEl = null, viewEl = null;

  function mediaUrl() { return base() + '/students/media-' + slug; }

  function encBuf(buf) {
    if (!keyObj) return Promise.resolve(null);
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, keyObj, buf).then(function (ct) {
      return { iv: b64(iv), ct: b64(new Uint8Array(ct)) };
    }).catch(function () { return null; });
  }

  function decBuf(ivB64, ctB64) {
    if (!keyObj) return Promise.resolve(null);
    try {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(ivB64) }, keyObj, ub64(ctB64))
        .catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  function viaImg(file) {
    return new Promise(function (res, rej) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { URL.revokeObjectURL(u); res(im); };
      im.onerror = function () { URL.revokeObjectURL(u); rej(new Error('img')); };
      im.src = u;
    });
  }

  function shrink(file, edge, q) {
    var paint = function (bmp) {
      var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
      var sc = Math.min(1, edge / Math.max(w, h));
      var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
      var c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      c.getContext('2d').drawImage(bmp, 0, 0, cw, ch);
      return new Promise(function (res) {
        c.toBlob(function (b) { res(b ? { blob: b, w: cw, h: ch } : null); }, 'image/jpeg', q);
      });
    };
    var go = (window.createImageBitmap)
      ? createImageBitmap(file).then(paint).catch(function () { return viaImg(file).then(paint); })
      : viaImg(file).then(paint);
    return go.catch(function () { return null; });
  }

  function chunksOf(str, n) {
    var out = [], i;
    for (i = 0; i < str.length; i += n) out.push(str.slice(i, i + n));
    return out;
  }

  function putChunks(id, tag, b64str, onStep) {
    var parts = chunksOf(b64str, CHUNK), i = 0;
    var step = function () {
      if (i >= parts.length) return Promise.resolve(true);
      var n = i++;
      return fetch(w(mediaUrl() + '/' + id + '/' + tag + n + '.json'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parts[n])
      }).then(function (r) {
        if (!r || !r.ok) throw new Error('put ' + (r ? r.status : 'x'));
        if (onStep) onStep(i, parts.length);
        return step();
      });
    };
    return step();
  }

  function mediaURL(id, tag, count, ivB64, mime) {
    var key = id + ':' + tag;
    if (mediaCache[key]) return Promise.resolve(mediaCache[key]);
    return fetch(mediaUrl() + '/' + id + '.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return null;
        var str = '', i, v;
        for (i = 0; i < count; i++) {
          v = d[tag + i];
          if (typeof v !== 'string') return null;
          str += v;
        }
        return decBuf(ivB64, str);
      })
      .then(function (buf) {
        if (!buf) return null;
        var u = URL.createObjectURL(new Blob([buf], { type: mime || 'image/jpeg' }));
        mediaCache[key] = u;
        return u;
      })
      .catch(function () { return null; });
  }

  function kb(n) {
    if (n < 1024) return n + ' بايت';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' كيلو';
    return (n / (1024 * 1024)).toFixed(1) + ' ميجا';
  }

  function pickFile() {
    if (!fileEl) return;
    try { fileEl.value = ''; } catch (e) {}
    fileEl.click();
  }

  function onPick() {
    var f = fileEl && fileEl.files && fileEl.files[0];
    if (!f) return;
    if (/^video\//.test(f.type)) { showPrev(null, 'الفيديو لسه مش متاح هنا — ابعته على التليجرام.'); return; }
    if (!/^image\//.test(f.type)) { showPrev(null, 'الملف ده مش صورة.'); return; }
    showPrev({ busy: true });
    shrink(f, MEDIA_EDGE, 0.72).then(function (full) {
      if (!full) { showPrev(null, 'مش قادر أقرا الصورة دي.'); return; }
      return shrink(f, THUMB_EDGE, 0.6).then(function (th) {
        pending = {
          name: f.name || 'صورة', size: full.blob.size, origSize: f.size,
          full: full.blob, w: full.w, h: full.h,
          thumb: (th || full).blob, tw: (th || full).w, th: (th || full).h
        };
        showPrev(pending);
      });
    }).catch(function () { showPrev(null, 'حصلت مشكلة في تجهيز الصورة.'); });
  }

  function showPrev(p, errText) {
    if (!prevEl) {
      prevEl = document.createElement('div');
      prevEl.className = 'zk-prev';
      prevEl.innerHTML =
        '<div class="zk-prev-box">' +
          '<div class="zk-prev-img"></div>' +
          '<div class="zk-prev-meta"></div>' +
          '<div class="zk-prev-btns">' +
            '<button type="button" class="zk-prev-send">إرسال</button>' +
            '<button type="button" class="zk-prev-x">إلغاء</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(prevEl);
      prevEl.querySelector('.zk-prev-x').addEventListener('click', function () { closePrev(); });
      prevEl.querySelector('.zk-prev-send').addEventListener('click', function () { sendPhoto(); });
    }
    prevEl.classList.add('show');
    var imgBox = prevEl.querySelector('.zk-prev-img');
    var meta = prevEl.querySelector('.zk-prev-meta');
    var sendBtn = prevEl.querySelector('.zk-prev-send');
    imgBox.textContent = '';
    if (errText) {
      meta.textContent = errText;
      sendBtn.style.display = 'none';
      return;
    }
    sendBtn.style.display = '';
    if (!p || p.busy) { meta.textContent = 'بجهّز الصورة…'; sendBtn.disabled = true; return; }
    sendBtn.disabled = false;
    var im = document.createElement('img');
    im.src = URL.createObjectURL(p.thumb);
    imgBox.appendChild(im);
    meta.textContent = p.name + ' · ' + kb(p.size) + (p.size !== p.origSize && p.origSize ? ' (كانت ' + kb(p.origSize) + ')' : '');
  }

  function closePrev() {
    pending = null;
    if (prevEl) prevEl.classList.remove('show');
  }

  function sendPhoto() {
    if (!pending) return;
    var p = pending;
    closePrev();
    var id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var k = String(Date.now()) + '-' + Math.random().toString(36).slice(2, 6);
    var row = { k: k, from: role, text: '', at: Date.now(), state: 'sending', prog: 0,
                kind: 'img', media: { id: id, w: p.w, h: p.h, tw: p.tw, th: p.th,
                                      local: URL.createObjectURL(p.thumb) } };
    merge([row]);
    render();
    var full64 = null, thumb64 = null, ivF = '', ivT = '';
    var readBuf = function (blob) {
      return blob.arrayBuffer ? blob.arrayBuffer() : new Promise(function (res) {
        var fr = new FileReader();
        fr.onload = function () { res(fr.result); };
        fr.readAsArrayBuffer(blob);
      });
    };
    readBuf(p.full).then(encBuf).then(function (e) {
      if (!e) throw new Error('enc');
      full64 = e.ct; ivF = e.iv;
      return readBuf(p.thumb);
    }).then(encBuf).then(function (e) {
      if (!e) throw new Error('enc');
      thumb64 = e.ct; ivT = e.iv;
      var total = chunksOf(full64, CHUNK).length + chunksOf(thumb64, CHUNK).length;
      var seen = 0;
      var bump = function (i, n) { seen++; row.prog = Math.min(0.99, seen / total); paintProg(row); };
      return putChunks(id, 't', thumb64, bump).then(function () { return putChunks(id, 'f', full64, bump); });
    }).then(function () {
      var payload = { t: 'img', id: id, w: p.w, h: p.h, nf: chunksOf(full64, CHUNK).length, nt: chunksOf(thumb64, CHUNK).length, ivf: ivF, ivt: ivT };
      return encText(JSON.stringify(payload)).then(function (e) {
        if (!e) throw new Error('enc');
        var body = { from: role, at: row.at, iv: e.iv, ct: e.ct };
        mirror(k, body);
        return fetch(w(chatUrl() + '/' + k + '.json'), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        }).then(function (r) { if (!r || !r.ok) throw new Error('msg'); });
      });
    }).then(function () {
      row.state = 'sent';
      row.media.nf = chunksOf(full64, CHUNK).length;
      row.media.nt = chunksOf(thumb64, CHUNK).length;
      row.media.ivf = ivF; row.media.ivt = ivT;
      render();
      if (role === 'her') tgPhoto(p.full);
      keepFocus();
    }).catch(function (e) {
      row.state = 'failed';
      try { window.__zkMediaErr = String((e && e.message) || e); } catch (x) {}
      render();
    });
  }

  function paintProg(row) {
    if (!bodyEl) return;
    var el = bodyEl.querySelector('.zk-st[data-k="' + row.k + '"]');
    if (el) el.textContent = 'بتبعت… ' + Math.round((row.prog || 0) * 100) + '٪';
  }

  function tgPhoto(blob) {
    if (!cfg.token || !cfg.chatId || !blob) return;
    var fd = new FormData();
    fd.append('chat_id', cfg.chatId);
    fd.append('photo', blob, 'photo.jpg');
    fetch('https://api.telegram.org/bot' + cfg.token + '/sendPhoto', { method: 'POST', body: fd }).catch(function () {});
  }

  function openFull(m) {
    if (!viewEl) {
      viewEl = document.createElement('div');
      viewEl.className = 'zk-view';
      viewEl.innerHTML = '<button type="button" class="zk-view-x" aria-label="إغلاق">×</button><div class="zk-view-img"></div>';
      document.body.appendChild(viewEl);
      viewEl.addEventListener('click', function (e) {
        if (e.target === viewEl || e.target.className === 'zk-view-x') viewEl.classList.remove('show');
      });
    }
    viewEl.classList.add('show');
    var box = viewEl.querySelector('.zk-view-img');
    box.textContent = 'بحمّل…';
    mediaURL(m.id, 'f', m.nf, m.ivf, 'image/jpeg').then(function (u) {
      if (!u) { box.textContent = 'مش قادر أفتح الصورة.'; return; }
      box.textContent = '';
      var im = document.createElement('img');
      im.src = u;
      box.appendChild(im);
    });
  }

  function wireMedia() {
    fileEl = wrap.querySelector('.zk-file');
    clipEl = wrap.querySelector('.zk-clip');
    if (clipEl) {
      clipEl.addEventListener('pointerdown', function (e) { e.preventDefault(); });
      clipEl.addEventListener('click', function () { pickFile(); });
    }
    if (fileEl) fileEl.addEventListener('change', onPick);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
