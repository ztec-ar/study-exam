/* محادثة مخفية بين الطرفين. مفيش أي أثر ليها على الصفحة: مفيش صندوق رسايل ظاهر،
   ولا كلام في العنوان أو الوصف، ولا أي حاجة في الشكل، ومفيش لينك ليها.
   - الباب واحد: دوسة تلاتة على الشريط اللي فوق الصفحة (أول ٨٠ بكسل). أول مرة على أي جهاز
     بيسأل على الرقم، والجهاز بيفضل مفتوح بعد كده. زر صغير «أنا زياد» بيحدد الناحية.
   - الكلام نفسه مش بيتحفظ زي ما هو: بيتشفّر على الجهاز بمفتاح مشتق من الرقم (PBKDF2 +
     AES-GCM) قبل ما يتكتب في القاعدة، فاللي يقرا القاعدة يلاقي حروف مش مفهومة.
     الأوقات والترتيب بس هما اللي بيفضلوا مقروئين.
   - المزامنة بس وهي مفتوحة وقدام عينها: كل ١٢ ثانية، وبنجيب الجديد بس. أول ما تتقفل أو
     التاب يتخفي التزامن بيقف. جسر تليجرام بيقرا ردوده هناك وبيشفّرها قبل ما يحفظها.
   - الصوت: نغمتين قصيرتين متولّدين جوه الصفحة (مفيش أي ملف)، خافتين جدًا.
   - زر «رجوع للصفحة» كبير وثابت فوق، وبيرجع للصفحة في دوسة واحدة من غير أي تأكيد. */
(function () {
  'use strict';
  var NAME_HER = 'ريم';
  var NAME_HIM = 'زياد';
  var DEV_KEY = 'zk-dev-v1';      /* الجهاز ده مسموح، وأي ناحية */
  var KEY_KEY = 'zk-key-v1';      /* المفتاح المشتق، على الجهاز ده */
  var TG_OFF_KEY = 'zk-tg-offset-v1';
  var MUTE_KEY = 'zk-chat-mute-v1';
  var VISIT_KEY = 'study-visit-last-v1';
  var SLUG_KEY = 'study-admin-student-slug-v1';
  var ID_KEY = 'study-admin-student-v1';
  var PASS_SHA = 'd70ada757917455ce5a436e921854e35871e9e368050c3681c94ca9435c71c66';
  var SALT = 'zk-chat-salt-v1';
  var POLL_MS = 12000;
  var MAX_ROWS = 200;

  var db = '', role = '', slug = '', open = false, wrap = null, bodyEl = null, inputEl = null;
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
  function chatUrl() { return base() + '/students/chat-' + slug; }
  function readUrl() { return base() + '/students/chatread-' + slug; }
  function backupUrl() { return base() + '/students/chatbackup-' + slug; }

  /* نسخة تانية من كل رسالة تحت مسار منفصل، عشان الرسايل متضيعش لو المسار الأساسي اتغيّر.
     الصفحة مش بتقرا من هنا؛ القراية من المسار الأساسي بس. */
  function mirror(k, rec) {
    fetch(backupUrl() + '/' + k + '.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rec)
    }).catch(function () {});
  }

  function clock(ms) {
    try {
      return new Date(ms).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: false });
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
      '.zk-exit{font:inherit;font-weight:700;font-size:15px;padding:11px 14px;border-radius:12px;border:none;background:rgba(255,255,255,.18);color:#fff;cursor:pointer;display:flex;align-items:center;gap:6px;min-height:46px}',
      '.zk-arrow{font-size:17px;line-height:1}',
      '.zk-name{margin-right:auto;font-size:15px;font-weight:700;opacity:.95}',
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
      '.zk-bar{display:flex;align-items:flex-end;gap:6px;background:#fff;border-radius:24px;padding:5px 6px 5px 10px;box-shadow:0 1px 3px rgba(0,0,0,.12)}',
      '.zk-input{flex:1;box-sizing:border-box;min-height:38px;max-height:96px;font:inherit;font-size:15.5px;line-height:1.45;padding:8px 6px;border:0;background:transparent;color:#111;resize:none;overflow-y:auto}',
      '.zk-input:focus{outline:none}',
      '.zk-send{flex:0 0 auto;width:44px;height:44px;border-radius:50%;border:none;background:#075E54;color:#fff;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer}',
      '.zk-gate{position:fixed;inset:0;z-index:260;display:none;align-items:center;justify-content:center;background:rgba(29,43,40,.45)}',
      '.zk-gate.show{display:flex}',
      '.zk-gate-box{background:#fff;border-radius:16px;padding:14px;box-shadow:0 10px 30px rgba(0,0,0,.25);display:flex;flex-direction:column;gap:8px;width:230px}',
      '.zk-gate-in{font:inherit;font-size:18px;text-align:center;letter-spacing:4px;padding:10px;border:1px solid #ddd;border-radius:12px;color:#111}',
      '.zk-gate-who{font:inherit;font-size:13px;padding:8px;border-radius:12px;border:1px solid #ddd;background:#fff;color:#555;cursor:pointer}',
      '.zk-gate-who.on{background:#075E54;color:#fff;border-color:#075E54}',
      '.zk-gate-ok{font:inherit;font-weight:700;padding:10px;border-radius:12px;border:none;background:#075E54;color:#fff;cursor:pointer}',
      '.zk-gate-st{font-size:12.5px;font-weight:700;color:#a52121;text-align:center;min-height:16px}',
      'html.zk-lock,html.zk-lock body{overflow:hidden}'
    ].join('');
    var s = document.createElement('style');
    s.id = 'zk-style';
    s.textContent = css;
    document.head.appendChild(s);
  }

  function render() {
    if (!bodyEl) return;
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
      var col = document.createElement('div');
      col.className = 'zk-col';
      var bub = document.createElement('div');
      bub.className = 'zk-bub';
      bub.textContent = m.text;                 /* نص خام، مش HTML */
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
      row.appendChild(col);
      bodyEl.appendChild(row);
    });
    bodyEl.scrollTop = bodyEl.scrollHeight;
  }

  function paintMute() {
    if (!wrap) return;
    var b = wrap.querySelector('.zk-mute');
    if (!b) return;
    b.textContent = muted ? '🔕' : '🔔';
    b.setAttribute('aria-label', muted ? 'تشغيل الصوت' : 'كتم الصوت');
  }

  function fitViewport() {
    if (!wrap) return;
    var vv = window.visualViewport;
    if (!vv) return;
    wrap.style.height = vv.height + 'px';
    wrap.style.top = vv.offsetTop + 'px';
    wrap.style.bottom = 'auto';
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
        '<span class="zk-name"></span>' +
        '<button class="zk-mute" type="button"></button>' +
      '</div>' +
      '<div class="zk-body"></div>' +
      '<div class="zk-foot"><div class="zk-bar">' +
        '<textarea class="zk-input" rows="1" placeholder="رسالة"></textarea>' +
        '<button class="zk-send" type="button" aria-label="إرسال">➤</button>' +
      '</div></div>';
    document.body.appendChild(wrap);
    bodyEl = wrap.querySelector('.zk-body');
    inputEl = wrap.querySelector('.zk-input');
    wrap.querySelector('.zk-name').textContent = role === 'him' ? NAME_HER : NAME_HIM;
    wrap.querySelector('.zk-exit').addEventListener('click', function () { closeChat(false); });
    wrap.querySelector('.zk-send').addEventListener('click', send);
    wrap.querySelector('.zk-mute').addEventListener('click', toggleMute);
    inputEl.addEventListener('input', grow);
    bodyEl.addEventListener('scroll', function () { if (bodyEl.scrollTop < 40) loadOlder(); });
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
        fetch(chatUrl() + '/' + k + '.json', {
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
        if (!text) return null;
        return { k: k, from: v.from === 'him' ? 'him' : 'her', text: String(text).slice(0, 2000), at: v.at || Date.now() };
      }).catch(function () { return null; });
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

  function loadAll() {
    return fetch(chatUrl() + '.json?orderBy=%22%24key%22&limitToLast=60', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        return collect(d).then(function (list) {
          merge(list);
          if (list.length) { lastKey = list[list.length - 1].k; oldestKey = list[0].k; }
          render();
          return loadRead();
        });
      }).catch(function () {});
  }

  /* التاريخ كله: لما نوصل لأول رسالة محمّلة بنجيب اللي قبلها */
  var oldestKey = '', loadingOlder = false;

  function loadOlder() {
    if (!open || loadingOlder || !oldestKey) return Promise.resolve();
    loadingOlder = true;
    var keep = bodyEl ? bodyEl.scrollHeight : 0;
    return fetch(chatUrl() + '.json?orderBy=%22%24key%22&endBefore=%22' + encodeURIComponent(oldestKey) + '%22&limitToLast=40', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        return collect(d).then(function (list) {
          if (list.length) oldestKey = list[0].k;
          merge(list);
          render();
          if (bodyEl && keep) bodyEl.scrollTop = bodyEl.scrollHeight - keep;
          loadingOlder = false;
        });
      }).catch(function () { loadingOlder = false; });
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
    fetch(readUrl() + '.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ at: now })
    }).catch(function () {});
  }

  function poll() {
    if (!open || !slug) return Promise.resolve(false);
    var u = chatUrl() + '.json?orderBy=%22%24key%22' + (lastKey ? '&startAt=%22' + encodeURIComponent(lastKey) + '%22' : '&limitToLast=60');
    return fetch(u, { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (d) {
      return collect(d).then(function (list) {
        if (list.length) lastKey = list[list.length - 1].k;
        var before = rows.length;
        var added = merge(list);
        if (added) {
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
          return fetch(chatUrl() + '/' + m.k + '.json', {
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

  function send() {
    if (!inputEl) return;
    var txt = String(inputEl.value || '').trim();
    if (!txt) return;
    var at = Date.now();
    var k = String(at) + '-' + Math.random().toString(36).slice(2, 6);
    inputEl.value = '';
    grow();
    merge([{ k: k, from: role, text: txt.slice(0, 2000), at: at }]);
    render();
    beep('out');
    lastKey = k;
    encText(txt.slice(0, 2000)).then(function (e) {
      if (!e) return null;
      var rec = { from: role, at: at, iv: e.iv, ct: e.ct };
      mirror(k, rec);
      return fetch(chatUrl() + '/' + k + '.json', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rec)
      });
    }).catch(function () {});
    if (role === 'her' && cfg.token && cfg.chatId) {
      fetch('https://api.telegram.org/bot' + cfg.token + '/sendMessage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: cfg.chatId, text: txt.slice(0, 2000), disable_web_page_preview: true })
      }).catch(function () {});
    }
  }

  function startPoll() {
    stopPoll();
    pollTimer = setInterval(function () {
      if (document.visibilityState !== 'visible') return;
      poll();
      tgPoll();
    }, POLL_MS);
  }

  function stopPoll() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function toggleMute() {
    muted = !muted;
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (e) {}
    paintMute();
  }

  /* ---------- البوابة والفتح ---------- */

  function gateEl() { return document.getElementById('zk-gate'); }

  function showGate() {
    if (gateEl()) { gateEl().classList.add('show'); return; }
    injectStyle();
    var g = document.createElement('div');
    g.id = 'zk-gate';
    g.className = 'zk-gate';
    g.innerHTML =
      '<div class="zk-gate-box">' +
        '<input class="zk-gate-in" type="tel" inputmode="numeric" autocomplete="off" placeholder="الرقم">' +
        '<button class="zk-gate-who" type="button">أنا زياد</button>' +
        '<button class="zk-gate-ok" type="button">دخول</button>' +
        '<div class="zk-gate-st"></div>' +
      '</div>';
    document.body.appendChild(g);
    var inp = g.querySelector('.zk-gate-in');
    var st = g.querySelector('.zk-gate-st');
    var who = g.querySelector('.zk-gate-who');
    useHim = false;
    who.addEventListener('click', function () {
      useHim = !useHim;
      who.classList.toggle('on', useHim);
    });
    function submit() {
      var v = String(inp.value || '').replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }).replace(/\s+/g, '');
      if (!v) return;
      sha(v).then(function (h) {
        if (h !== PASS_SHA) { st.textContent = 'الرقم غلط'; inp.value = ''; return; }
        return deriveKey(v).then(function (k) {
          keyObj = k;
          return saveKey(k);
        }).then(function () {
          role = useHim ? 'him' : 'her';
          try { localStorage.setItem(DEV_KEY, role); } catch (e) {}
          g.classList.remove('show');
          inp.value = '';
          st.textContent = '';
          openChat();
        });
      });
    }
    g.querySelector('.zk-gate-ok').addEventListener('click', submit);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    g.addEventListener('click', function (e) { if (e.target === g) g.classList.remove('show'); });
    g.classList.add('show');
    setTimeout(function () { try { inp.focus(); } catch (e) {} }, 80);
  }

  function openChat() {
    if (open) return;
    slug = studentSlug();
    if (!slug) return;
    open = true;
    build();
    document.documentElement.classList.add('zk-lock');
    try { history.pushState({ zk: 1 }, '', location.pathname + location.search); } catch (e) {}
    render();
    (keyObj ? Promise.resolve() : loadKey()).then(function () {
      loadAll().then(function () {
        tgPoll();
        startPoll();
        markRead(true);
      });
    });
    setTimeout(function () { try { inputEl.focus(); } catch (e) {} }, 80);
  }

  function closeChat(fromPop) {
    if (!open) return;
    open = false;
    stopPoll();
    if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
    wrap = null; bodyEl = null; inputEl = null;
    document.documentElement.classList.remove('zk-lock');
    var g = document.getElementById('zk-gate'); if (g && g.parentNode) g.parentNode.removeChild(g);
    var st = document.getElementById('zk-style'); if (st && st.parentNode) st.parentNode.removeChild(st);
    rows = []; lastKey = ''; readAt = 0; oldestKey = '';
    if (!fromPop) { try { history.back(); } catch (e) {} }
  }

  /* ---------- تسجيل فتح الصفحة (زي ما هو) ---------- */

  var VISIT_GAP = 10 * 60 * 1000;
  var BOT_RE = /bot|crawl|spider|slurp|headless|preview|facebookexternalhit|embeddable|monitor/i;

  function cairoTime(d) {
    try {
      return d.toLocaleString('ar-EG', {
        timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long',
        year: 'numeric', hour: '2-digit', minute: '2-digit'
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

  /* ---------- التشغيل ---------- */

  function arm() {
    try { role = localStorage.getItem(DEV_KEY) || ''; } catch (e) { role = ''; }
    slug = studentSlug();
    if (role === 'her' || role === 'him') loadKey();

    document.addEventListener('click', function (e) {
      if (open || gateEl()) return;
      if ((e.clientY || 0) > 80) { taps = 0; return; }     /* الشريط العلوي بس */
      var now = Date.now();
      if (now - lastTap > 700) taps = 0;
      taps++;
      lastTap = now;
      if (taps >= 3) {
        taps = 0;
        if (!slug) return;
        if (role === 'her' || role === 'him') openChat();
        else showGate();
      }
    }, true);

    /* زر «السؤال» اللي على جنب الصفحة بيفتح الشات هو كمان، بنفس البوابة */
    window.__ziadCompose = function () {
      if (!slug) slug = studentSlug();
      if (open) return;
      if (role === 'her' || role === 'him') openChat();
      else showGate();
    };

    window.addEventListener('popstate', function () { if (open) closeChat(true); });
    window.addEventListener('resize', fitViewport);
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

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
