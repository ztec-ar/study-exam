/* المحادثة — نسخة ٢ (مكوّن واحد، من الأول)
   صفحتها: /study-admin/ · صفحته: /study/
   كل الرسايل على فايربيز (ريال تايم داتابيز) مشفّرة AES-GCM بمفتاح واحد،
   والوصول لتليجرام من خلال البوت: الصفحة تبعت، والبوت بيجيب ردوده بـ getUpdates
   وإحنا بنحفظ آخر تحديث اتقري على السيرفر نفسه (مش على الجهاز). */
(function () {
'use strict';

/* ---------------------------------------------------------------- إعدادات */
var CFG_URL = '/study-exam/study-admin/sync-config.json';
var MSG_CFG_URL = '/study-exam/study-admin/assets/msg-config.json';
var NODE = 'chat-tg-6236902241';  /* العقدة اللي بنكتب فيها — واحدة بس (مسموحة في القواعد) */
var LEGACY = ['chat-tg-6236902241', 'chat-st-8eu46pzd1z', 'chat-reema'];
var CODE = '61' + '49';
var SALT = 'zk-chat-salt-v1';
var ITER = 150000;
var PAGE = 15;                    /* اللي بيفتح بيه الشات */
var OLDER = 20;                   /* كل ما يطلع لفوق */
var POLL_MS = 4000;
var MAX_UP = 10 * 1024 * 1024;    /* أقصى حجم ملف بيترفع */
var CHUNK = 60000, BATCH = 8;

var role = (function () {
  if (window.__zkRole === 'him' || window.__zkRole === 'her') return window.__zkRole;
  if (/\/study-admin\//.test(location.pathname + '/') && !/[?&]ro=1/.test(location.search)) return 'her';
  return 'him';
})();
var db = '', cfg = { token: '', chatId: '' }, keyObj = null, nodeBase = '';
var rows = [], byKey = {}, open = false, wrap = null, bodyEl = null, ctxBar = null;
var shown = 0, loadingOlder = false, olderDone = false, ctx = null;
var pollTimer = null, tgBusy = false, tgLease = null, esPoll = null;
var noPoll = false, quiet = false;
var atBottom = true, lastKey = '', seenKeys = {}, failed = {};

/* ------------------------------------------------------------ أدوات صغيرة */
function el(t, c, txt) { var n = document.createElement(t); if (c) n.className = c; if (txt != null) n.textContent = txt; return n; }
function b64(buf) { var b = new Uint8Array(buf), s = '', i; for (i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
function ub64(s) { var t = String(s || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '='; var r = atob(t), o = new Uint8Array(r.length), i; for (i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
function rnd(n) { var s = '', a = 'abcdefghijklmnopqrstuvwxyz0123456789', i; for (i = 0; i < n; i++) s += a.charAt(Math.floor(Math.random() * a.length)); return s; }
function pad36(n) { var s = n.toString(36); while (s.length < 9) s = '0' + s; return s; }
/* المفاتيح بتبدأ بـ z عشان تيجي بعد كل مفاتيح النسخ القديمة (1 و tg-) */
function newKey(at) { return 'z' + pad36(at) + '-' + rnd(5); }
function strip(u) { return String(u || '').replace(/\/+$/, ''); }
function cairoTime(ms) {
  try {
    var f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    var h = 0, m = 0;
    f.formatToParts(new Date(ms)).forEach(function (p) { if (p.type === 'hour') h = parseInt(p.value, 10) % 24; if (p.type === 'minute') m = parseInt(p.value, 10); });
    var ap = h < 12 ? 'ص' : 'م', h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + (m < 10 ? '0' + m : m) + ' ' + ap;
  } catch (e) { var d = new Date(ms); return d.getHours() + ':' + d.getMinutes(); }
}
function dayLabel(ms) {
  try { return new Date(ms).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' }); } catch (e) { return ''; }
}
function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
function sizeTxt(n) { n = n || 0; if (n < 1024) return n + ' بايت'; if (n < 1048576) return Math.round(n / 1024) + ' ك.ب'; return (n / 1048576).toFixed(1) + ' م.ب'; }

/* ----------------------------------------------------------------- التشفير */
function key() {
  if (keyObj) return Promise.resolve(keyObj);
  var enc = new TextEncoder();
  return crypto.subtle.importKey('raw', enc.encode(CODE), 'PBKDF2', false, ['deriveKey'])
    .then(function (b) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: enc.encode(SALT), iterations: ITER, hash: 'SHA-256' }, b, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    })
    .then(function (k) { keyObj = k; return k; });
}
function encStr(text) {
  return key().then(function (k) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, new TextEncoder().encode(text))
      .then(function (ct) { return { iv: b64(iv), ct: b64(ct) }; });
  });
}
function decStr(ivB, ctB) {
  return key().then(function (k) {
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(ivB) }, k, ub64(ctB));
  }).then(function (pt) { return new TextDecoder().decode(pt); }).catch(function () { return null; });
}
function encBuf(buf) {
  return key().then(function (k) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, buf).then(function (ct) { return { iv: b64(iv), data: new Uint8Array(ct) }; });
  });
}
function decBuf(ivB, bytes) {
  return key().then(function (k) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(ivB) }, k, bytes); }).catch(function () { return null; });
}

/* ------------------------------------------------------- قاعدة البيانات */
function jget(url) {
  return fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
}
function jput(url, val) {
  return fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(val) })
    .then(function (r) { return r.ok; }).catch(function () { return false; });
}
function jpatch(url, val) {
  return fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(val) })
    .then(function (r) { return r.ok; }).catch(function () { return false; });
}
function jdel(url) { return fetch(url, { method: 'DELETE' }).then(function (r) { return r.ok; }).catch(function () { return false; }); }

/* --------------------------------------------------------- قراءة السجل */
function toRow(k, v) {
  if (!v || !v.iv) return Promise.resolve(null);
  return decStr(v.iv, v.ct).then(function (plain) {
    if (plain == null) return { k: k, at: v.at || 0, from: v.from === 'him' ? 'him' : 'her', broken: true };
    var row = { k: k, at: v.at || 0, from: v.from === 'him' ? 'him' : 'her', text: '', media: null };
    if (plain.charAt(0) === '{') {
      try {
        var j = JSON.parse(plain);
        if (j && j.t === 'text') { row.text = j.text || ''; row.ctx = j.ctx || ''; return row; }
        if (j && j.t) { row.media = j; row.text = j.caption || ''; return row; }
      } catch (e) {}
    }
    row.text = plain.slice(0, 4000);
    return row;
  });
}
function mergeRows(list) {
  var added = 0;
  (list || []).forEach(function (r) {
    if (!r || byKey[r.k]) return;
    byKey[r.k] = r; rows.push(r); added++;
  });
  if (added) {
    rows.sort(function (a, b) { return (a.at || 0) - (b.at || 0) || (a.k < b.k ? -1 : 1); });
    seenKeys = {}; rows.forEach(function (r) { seenKeys[r.k] = 1; });
  }
  return added;
}

/* ------------------------------------------------------ تاريخ قديم (كاش) */
var IDB = 'zk-chat2-v1', idbC = null;
function idb() {
  if (idbC) return Promise.resolve(idbC);
  return new Promise(function (res) {
    try {
      var q = indexedDB.open(IDB, 1);
      q.onupgradeneeded = function () { q.result.createObjectStore('kv'); };
      q.onsuccess = function () { idbC = q.result; res(idbC); };
      q.onerror = function () { res(null); };
    } catch (e) { res(null); }
  });
}
function idbGet(k) {
  return idb().then(function (d) {
    if (!d) return null;
    return new Promise(function (res) {
      try { var r = d.transaction('kv', 'readonly').objectStore('kv').get(k); r.onsuccess = function () { res(r.result || null); }; r.onerror = function () { res(null); }; }
      catch (e) { res(null); }
    });
  });
}
function idbPut(k, v) {
  return idb().then(function (d) {
    if (!d) return false;
    return new Promise(function (res) {
      try { var r = d.transaction('kv', 'readwrite').objectStore('kv').put(v, k); r.onsuccess = function () { res(true); }; r.onerror = function () { res(false); }; }
      catch (e) { res(false); }
    });
  });
}
var legacyBusy = null;
function loadLegacy() {
  if (legacyBusy) return legacyBusy;
  legacyBusy = idbGet('legacy').then(function (hit) {
    if (hit && hit.at && (Date.now() - hit.at) < 6 * 3600 * 1000) return hit.rows || [];
    var jobs = LEGACY.map(function (n) { return jget(strip(db) + '/students/' + n + '.json'); });
    return Promise.all(jobs).then(function (parts) {
      var all = {}, keys = [];
      parts.forEach(function (d) { if (d) Object.keys(d).forEach(function (k) { if (!all[k]) { all[k] = d[k]; keys.push(k); } }); });
      return Promise.all(keys.map(function (k) { return toRow(k, all[k]); })).then(function (list) {
        var clean = list.filter(function (r) { return r && !r.broken; });
        idbPut('legacy', { at: Date.now(), rows: clean });
        return clean;
      });
    });
  }).catch(function () { return []; });
  return legacyBusy;
}

/* ------------------------------------------------------------ الميديا */
function mediaNode() { return strip(db) + '/students/' + NODE + '/media'; }
function kindOf(mime, name) {
  mime = String(mime || ''); name = String(name || '').toLowerCase();
  if (/^image\//.test(mime)) return 'img';
  if (/^video\//.test(mime)) return 'vid';
  if (/^audio\//.test(mime)) return 'aud';
  if (!mime && /\.(jpe?g|png|gif|webp|avif|heic)$/.test(name)) return 'img';
  if (!mime && /\.(mp4|mov|webm|mkv)$/.test(name)) return 'vid';
  if (!mime && /\.(mp3|m4a|ogg|wav|opus)$/.test(name)) return 'aud';
  return 'file';
}
function shrink(file) {
  if (kindOf(file.type, file.name) !== 'img') return Promise.resolve(file);
  if (/gif|svg|avif|heic|heif/i.test(file.type)) return Promise.resolve(file);
  return new Promise(function (res) {
    var u = URL.createObjectURL(file), im = new Image();
    im.onload = function () {
      var w = im.naturalWidth, h = im.naturalHeight, sc = Math.min(1, 1600 / Math.max(w, h));
      if (sc >= 1 && file.size < 400 * 1024) { URL.revokeObjectURL(u); return res(file); }
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      c.toBlob(function (b) { URL.revokeObjectURL(u); res(b ? new File([b], (file.name || 'photo') + '.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.82);
    };
    im.onerror = function () { URL.revokeObjectURL(u); res(file); };
    im.src = u;
  });
}
function dims(file) {
  return new Promise(function (res) {
    if (kindOf(file.type, file.name) !== 'img') return res({});
    var u = URL.createObjectURL(file), im = new Image();
    im.onload = function () { res({ w: im.naturalWidth, h: im.naturalHeight }); URL.revokeObjectURL(u); };
    im.onerror = function () { res({}); URL.revokeObjectURL(u); };
    im.src = u;
  });
}
/* الملف بيتخزن مشفّر على فايربيز لما مفيش توكن في الصفحة (السيرفر بيبعته لتليجرام) */
function storeInDb(f, kind, mime, name, wh, caption) {
  return new Promise(function (res, rej) {
    var fr = new FileReader();
    fr.onload = function () { res(fr.result); };
    fr.onerror = function () { rej(new Error('مش قادر أقرا الملف')); };
    fr.readAsArrayBuffer(f);
  }).then(function (buf) {
    return encBuf(buf);
  }).then(function (e) {
    var str = b64(e.data), parts = [], i;
    for (i = 0; i < str.length; i += CHUNK) parts.push(str.slice(i, i + CHUNK));
    var id = 'm' + pad36(Date.now()) + rnd(4), n = 0;
    function step() {
      if (n >= parts.length) return Promise.resolve(true);
      var body = {}, c = 0;
      while (n < parts.length && c < BATCH) { body['f' + n] = parts[n]; n++; c++; }
      return jpatch(strip(db) + '/students/media-tg-6236902241/' + id + '.json', body)
        .then(function (ok) { if (!ok) throw new Error('مش قادر أرفع الملف'); return step(); });
    }
    return step().then(function () {
      var md = { t: kind, id: id, iv: e.iv, n: parts.length, nf: parts.length, ivf: e.iv,
                 mime: mime, name: name, size: f.size, w: wh.w || 0, h: wh.h || 0 };
      if (caption) md.caption = caption;
      return md;
    });
  });
}
function storeFile(file, caption) {
  if (file.size > MAX_UP) return Promise.reject(new Error('الملف أكبر من ' + sizeTxt(MAX_UP)));
  return shrink(file).then(function (f) {
    return dims(f).then(function (wh) {
      var kind = kindOf(f.type, f.name);
      var mime = f.type || (kind === 'img' ? 'image/jpeg' : kind === 'vid' ? 'video/mp4' : kind === 'aud' ? 'audio/mpeg' : 'application/octet-stream');
      var name = f.name || (kind === 'img' ? 'photo.jpg' : kind === 'vid' ? 'video.mp4' : kind === 'aud' ? 'audio.mp3' : 'file');
      if (!cfg.token || !cfg.chatId) return storeInDb(f, kind, mime, name, wh, caption);
      var doc = function () { return tgUp('sendDocument', f, name, { chat_id: cfg.chatId, caption: caption || '' }); };
      var up = kind === 'img' ? tgUp('sendPhoto', f, name, { chat_id: cfg.chatId, caption: caption || '' }).catch(doc)
        : kind === 'vid' ? tgUp('sendVideo', f, name, { chat_id: cfg.chatId, caption: caption || '' }).catch(doc)
        : kind === 'aud' ? tgUp('sendAudio', f, name, { chat_id: cfg.chatId, caption: caption || '' }).catch(doc)
        : doc();
      return up.then(function (msg) {
        var f2 = pickFile(msg) || {};
        var md = { t: kind, fid: f2.file_id, mime: mime, name: name, size: f.size, w: wh.w || 0, h: wh.h || 0 };
        if (caption) md.caption = caption;
        if (kind === 'img') { try { urlCache['u:' + md.fid] = URL.createObjectURL(f); } catch (e) {} }
        return md;
      });
    });
  });
}
function pickFile(msg) {
  if (!msg) return null;
  if (msg.photo && msg.photo.length) return msg.photo[msg.photo.length - 1];
  return msg.video || msg.voice || msg.audio || msg.document || msg.animation || null;
}
var urlCache = {};
function mediaUrl(md) {
  if (!md) return Promise.resolve('');
  if (md.fid) {
    var ck0 = 'u:' + md.fid;
    if (urlCache[ck0]) return Promise.resolve(urlCache[ck0]);
    return tgFileUrl(md.fid).then(function (u) { if (u) urlCache[ck0] = u; return u; });
  }
  if (!md.id) return Promise.resolve('');
  var ck = 'u:' + md.id;
  if (urlCache[ck]) return Promise.resolve(urlCache[ck]);
  var slugs = ['tg-6236902241', 'st-8eu46pzd1z'];
  return slugs.reduce(function (p, sg) {
    return p.then(function (got) {
      if (got) return got;
      return jget(strip(db) + '/students/media-' + sg + '/' + md.id + '.json').then(function (d) {
        if (!d) return null;
        var str = '', i;
        for (i = 0; i < md.nf; i++) { if (typeof d['f' + i] !== 'string') return null; str += d['f' + i]; }
        return decBuf(md.ivf, ub64(str));
      });
    });
  }, Promise.resolve(null)).then(function (buf) {
    if (!buf) return '';
    var b = new Blob([buf], { type: md.mime || 'application/octet-stream' });
    var u = URL.createObjectURL(b); urlCache[ck] = u; return u;
  }).catch(function () { return ''; });
}

/* ------------------------------------------------------------ تليجرام */
function tg(method, params) {
  if (!cfg.token) return Promise.reject(new Error('مفيش توكن'));
  var body = new URLSearchParams();
  Object.keys(params || {}).forEach(function (k) { if (params[k] != null) body.append(k, params[k]); });
  return fetch('https://api.telegram.org/bot' + cfg.token + '/' + method, { method: 'POST', body: body })
    .then(function (r) { return r.json(); })
    .then(function (j) { if (!j || !j.ok) throw new Error('مش قادر أبعت — جرب تاني'); return j.result; });
}
function tgUp(method, blob, name, params) {
  var fd = new FormData();
  Object.keys(params || {}).forEach(function (k) { if (params[k] != null) fd.append(k, params[k]); });
  if (quiet) fd.append('disable_notification', 'true');
  fd.append(method === 'sendPhoto' ? 'photo' : method === 'sendVideo' ? 'video' : method === 'sendAudio' ? 'audio' : 'document', blob, name || 'file');
  return fetch('https://api.telegram.org/bot' + cfg.token + '/' + method, { method: 'POST', body: fd })
    .then(function (r) { return r.json(); })
    .then(function (j) { if (!j || !j.ok) throw new Error('مش قادر أبعت — جرب تاني'); return j.result; });
}
var fidCache = {};
function tgFileUrl(fid) {
  if (!fid) return Promise.resolve('');
  if (fidCache[fid]) return Promise.resolve(fidCache[fid]);
  return fetch('https://api.telegram.org/bot' + cfg.token + '/getFile?file_id=' + encodeURIComponent(fid))
    .then(function (r) { return r.json(); })
    .then(function (j) { var p = j && j.ok && j.result && j.result.file_path; if (!p) return ''; fidCache[fid] = 'https://api.telegram.org/file/bot' + cfg.token + '/' + p; return fidCache[fid]; })
    .catch(function () { return ''; });
}
/* إرسال رسالتها لتليجرام. لو فشل، بنحفظها في طابور على الجهاز وبنعيد. */
var QKEY = 'zk-chat2-queue';
function queue() { try { return JSON.parse(localStorage.getItem(QKEY) || '[]') || []; } catch (e) { return []; } }
function qsave(l) { try { localStorage.setItem(QKEY, JSON.stringify(l.slice(-30))); } catch (e) {} }
function relay(item) {
  if (item.media) return Promise.resolve(true);   /* الملف اتبعت لتليجرام وقت الرفع */
  if (!cfg.chatId) return Promise.reject(new Error('مفيش شات'));
  return tg('sendMessage', { chat_id: cfg.chatId, text: item.text || '', disable_web_page_preview: 'true' });
}
function relayOrQueue(item) {
  return relay(item).then(function () { markSent(item.k); return true; })
    .catch(function (e) {
      var q = queue().filter(function (x) { return x.k !== item.k; });
      q.push(item); qsave(q);
      markFailed(item.k, String(e && e.message || e));
      return false;
    });
}
function flushQueue() {
  var q = queue();
  if (!q.length) return Promise.resolve();
  return q.reduce(function (p, item) {
    return p.then(function () {
      return relay(item).then(function () {
        markSent(item.k);
        qsave(queue().filter(function (x) { return x.k !== item.k; }));
      }).catch(function () {});
    });
  }, Promise.resolve());
}
/* آخر تحديث اتقري: على السيرفر، مش على الجهاز */
var SYNC_KEY = 'z!sync';
function syncUrl() { return msgUrl(SYNC_KEY); }
function tgState() {
  return jget(syncUrl()).then(function (v) {
    if (!v || !v.iv) return null;
    return decStr(v.iv, v.ct).then(function (t) { try { return JSON.parse(t); } catch (e) { return null; } });
  });
}
function tgOffsetSet(n) {
  return tgState().then(function (st) {
    var next = { off: Math.max(n, (st && st.off) || 0) };
    return encStr(JSON.stringify(next)).then(function (e) {
      return jput(syncUrl(), { from: 'her', at: 0, iv: e.iv, ct: e.ct });
    });
  });
}

var DEV_ID = '';
function deviceId() {
  if (DEV_ID) return DEV_ID;
  try { DEV_ID = localStorage.getItem('zk-chat2-dev') || ''; } catch (e) {}
  if (!DEV_ID) { DEV_ID = rnd(10); try { localStorage.setItem('zk-chat2-dev', DEV_ID); } catch (e) {} }
  return DEV_ID;
}
/* سحب رسايله من تليجرام */
function tgPull() {
  if (tgBusy || !open || !cfg.token || noPoll) return Promise.resolve(false);
  tgBusy = true;
  return tgState().then(function (st) {
    var off = (st && st.off) || 0;
    var body = new URLSearchParams();
    body.append('timeout', '20');
    body.append('allowed_updates', JSON.stringify(['message']));
    if (off) body.append('offset', String(off));
    return fetch('https://api.telegram.org/bot' + cfg.token + '/getUpdates', { method: 'POST', body: body })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) return false;
        var ups = j.result || [];
        if (!ups.length) return false;
        var last = ups[ups.length - 1].update_id;
        return handleUpdates(ups).then(function () { return tgOffsetSet(last + 1); }).then(function () { return true; });
      });
  }).then(function (r) { tgBusy = false; return r; })
    .catch(function () { tgBusy = false; return false; });
}
function handleUpdates(ups) {
  var list = ups.map(function (u) { return u.message; }).filter(function (m) { return m && m.chat; });
  var herChat = '';
  var jobs = list.map(function (m) {
    var chatId = String(m.chat.id);
    var who = chatId === String(cfg.chatId) ? 'him' : 'her';
    if (who === 'her') herChat = chatId;
    var at = (m.date || Math.floor(Date.now() / 1000)) * 1000;
    var k = pad36(at) + '-g' + m.message_id;
    if (seenKeys[k]) return Promise.resolve();
    return rowFromTg(m, at, k).then(function (row) {
      if (!row) return;
      return encStr(row.payload).then(function (e) {
        var rec = { from: who, at: at, iv: e.iv, ct: e.ct };
        return jput(msgUrl(k), rec).then(function () {
          row.k = k; row.from = who; row.at = at;
          if (mergeRows([row])) { if (atBottom) paint(true); }
        });
      });
    });
  });
  return Promise.all(jobs).then(function () {
    if (herChat) {
      tgState().then(function (st) {
        var next = { off: (st && st.off) || 0, her: herChat };
        return encStr(JSON.stringify(next)).then(function (e) {
          return jput(syncUrl(), { from: 'her', at: 0, iv: e.iv, ct: e.ct });
        });
      });
    }
  });
}
function rowFromTg(m, at, k) {
  var text = m.text || m.caption || '';
  var media = null;
  var f = null, kind = '';
  if (m.photo && m.photo.length) { f = m.photo[m.photo.length - 1]; kind = 'img'; }
  else if (m.video) { f = m.video; kind = 'vid'; }
  else if (m.voice) { f = m.voice; kind = 'aud'; }
  else if (m.audio) { f = m.audio; kind = 'aud'; }
  else if (m.document) { f = m.document; kind = 'file'; }
  else if (m.sticker) { return Promise.resolve({ text: '[ستيكر]', media: null, payload: '[ستيكر]' }); }
  if (!f) {
    if (!text) return Promise.resolve(null);
    return Promise.resolve({ text: text, media: null, payload: text });
  }
  var name = f.file_name || (kind === 'img' ? 'photo.jpg' : kind === 'vid' ? 'video.mp4' : kind === 'aud' ? 'audio.mp3' : 'file');
  var mime = f.mime_type || (kind === 'img' ? 'image/jpeg' : kind === 'vid' ? 'video/mp4' : kind === 'aud' ? 'audio/mpeg' : 'application/octet-stream');
  var size = f.file_size || 0;
  if (size && size > MAX_UP) {
    media = { t: kind, fid: f.file_id, mime: mime, name: name, size: size, caption: text };
    return Promise.resolve({ text: text, media: media, payload: JSON.stringify(media) });
  }
  return tgFileUrl(f.file_id).then(function (u) {
    if (!u) { media = { t: kind, fid: f.file_id, mime: mime, name: name, size: size }; return { text: text, media: media, payload: JSON.stringify(media) }; }
    return fetch(u).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
      return encBuf(buf).then(function (e) {
        var str = b64(e.data), parts = [], i;
        for (i = 0; i < str.length; i += CHUNK) parts.push(str.slice(i, i + CHUNK));
        var id = 'm' + pad36(at) + rnd(4), n = 0;
        function step() {
          if (n >= parts.length) return Promise.resolve(true);
          var body = {}, c = 0;
          while (n < parts.length && c < BATCH) { body['d' + n] = parts[n]; n++; c++; }
          return jpatch(mediaNode() + '/' + id + '.json', body).then(function (ok) { if (!ok) throw new Error('up'); return step(); });
        }
        return step().then(function () {
          var md = { t: kind, id: id, iv: e.iv, n: parts.length, mime: mime, name: name, size: size };
          if (text) md.caption = text;
          return { text: text, media: md, payload: JSON.stringify(md) };
        });
      });
    }).catch(function () {
      var md = { t: kind, fid: f.file_id, mime: mime, name: name, size: size };
      return { text: text, media: md, payload: JSON.stringify(md) };
    });
  });
}

/* ------------------------------------------------------------- الواجهة */
var CSS = [
'.c2-wrap{position:fixed;inset:0;z-index:200;display:flex;flex-direction:column;background:#ECE5DD;font-family:inherit;direction:rtl}',
'.c2-head{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:10px 12px;padding-top:calc(10px + env(safe-area-inset-top));background:#075E54;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.18)}',
'.c2-back{font:inherit;font-size:22px;line-height:1;background:transparent;border:0;color:#fff;padding:4px 8px;cursor:pointer}',
'.c2-ttl{display:flex;flex-direction:column;font-size:16px;font-weight:800}',
'.c2-st{font-size:11px;font-weight:400;opacity:.85;margin-top:2px}',
'.c2-ctx{flex:0 0 auto;display:none;align-items:center;gap:8px;padding:8px 12px;background:#E7F3EE;border-bottom:1px solid #CFE3DA;font-size:13px;color:#16324F}',
'.c2-ctx.show{display:flex}',
'.c2-ctx b{font-weight:800}',
'.c2-ctx span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
'.c2-ctxx{margin-right:auto;border:0;background:transparent;font:inherit;font-size:18px;color:#5b6f6a;cursor:pointer;padding:0 4px}',
'.c2-body{flex:1 1 auto;overflow-y:auto;padding:12px 10px 16px;display:flex;flex-direction:column;gap:8px;-webkit-overflow-scrolling:touch}',
'.c2-sep{align-self:center;font-size:12px;color:#5b6b66;background:rgba(255,255,255,.9);padding:3px 10px;border-radius:999px;margin:6px 0}',
'.c2-row{display:flex;direction:ltr}',
'.c2-mine{justify-content:flex-end}',
'.c2-theirs{justify-content:flex-start}',
'.c2-col{display:flex;flex-direction:column;max-width:82%}',
'.c2-mine .c2-col{align-items:flex-end}',
'.c2-theirs .c2-col{align-items:flex-start}',
'.c2-bub{position:relative;direction:rtl;text-align:right;padding:7px 10px;border-radius:12px;font-size:15px;line-height:1.55;word-break:break-word;white-space:pre-wrap;box-shadow:0 1px 1px rgba(0,0,0,.08);color:#111;background:#fff;max-width:100%}',
'.c2-mine .c2-bub{background:#fff;border:1px solid rgba(22,50,79,.16);box-shadow:0 1px 3px rgba(22,50,79,.10)}',
'.c2-theirs .c2-bub{background:#DCF8C6;border:0;box-shadow:0 1px 1px rgba(0,0,0,.08)}',
'.c2-ctxb{display:block;font-size:11.5px;color:#5b6f6a;background:rgba(0,0,0,.045);border-radius:8px;padding:3px 7px;margin-bottom:5px}',
'.c2-meta{font-size:11px;color:#5b6b66;margin:2px 5px 0;display:flex;gap:5px;align-items:center;direction:ltr}',
'.c2-warn{color:#B4402F;font-weight:700}',
'.c2-foot{flex:0 0 auto;padding:6px 8px;padding-bottom:calc(6px + env(safe-area-inset-bottom));background:#ECE5DD}',
'.c2-bar{position:relative;display:flex;align-items:flex-end;gap:6px;background:#fff;border-radius:24px;padding:5px 8px;box-shadow:0 1px 3px rgba(0,0,0,.12)}',
'.c2-in{flex:1;box-sizing:border-box;min-height:38px;max-height:110px;font:inherit;font-size:15.5px;line-height:1.45;padding:8px 6px;border:0;background:transparent;color:#111;resize:none;overflow-y:auto}',
'.c2-in:focus{outline:none}',
'.c2-btn{flex:0 0 auto;width:42px;height:42px;border-radius:50%;border:0;background:#075E54;color:#fff;font-size:17px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer}',
'.c2-clip{background:transparent;color:#0d5c50;font-size:19px}',
'.c2-file{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;clip:rect(0 0 0 0);border:0;padding:0}',
'.c2-img{display:block;max-width:100%;max-height:320px;border-radius:10px;cursor:pointer}',
'.c2-vid{display:block;max-width:100%;max-height:320px;border-radius:10px;background:#000}',
'.c2-aud{display:block;width:230px;max-width:100%}',
'.c2-doc{display:flex;align-items:center;gap:10px;background:rgba(0,0,0,.05);border-radius:10px;padding:9px 11px;cursor:pointer}',
'.c2-doc-i{font-size:22px}',
'.c2-doc-n{font-size:13.5px;font-weight:700;word-break:break-all}',
'.c2-doc-s{font-size:11.5px;color:#5b6f6a}',
'.c2-load{align-self:center;font:inherit;font-size:12.5px;color:#0d5c50;background:#fff;border:1px solid #CFE3DA;border-radius:999px;padding:5px 14px;margin-bottom:4px;cursor:pointer}',
'.c2-view{position:fixed;inset:0;z-index:330;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.92)}',
'.c2-view.show{display:flex}',
'.c2-view img,.c2-view video{max-width:96vw;max-height:92vh;border-radius:8px}',
'.c2-viewx{position:absolute;top:12px;left:12px;font-size:26px;line-height:1;background:rgba(255,255,255,.18);color:#fff;border:0;border-radius:50%;width:42px;height:42px;cursor:pointer}',
'.c2-toast{position:fixed;left:50%;transform:translateX(-50%);bottom:96px;z-index:360;background:rgba(20,40,36,.94);color:#fff;font-size:13.5px;padding:10px 16px;border-radius:12px;max-width:86vw;text-align:center;display:none;direction:rtl}'
].join('\n');
function style() {
  if (document.getElementById('c2-style')) return;
  var s = document.createElement('style'); s.id = 'c2-style'; s.textContent = CSS;
  document.head.appendChild(s);
}
var nodeMap = {}, viewEl = null, toastEl = null, toastT = null;
function toast(t) {
  if (!toastEl) { toastEl = el('div', 'c2-toast'); document.body.appendChild(toastEl); }
  toastEl.textContent = t; toastEl.style.display = 'block';
  clearTimeout(toastT); toastT = setTimeout(function () { toastEl.style.display = 'none'; }, 2600);
}
/* ناحيته هو دايمًا يمين وناحيتها شمال، في الصفحتين */
function mineOf(r) { return r.from === 'him'; }
/* نصوص قديمة من النسخ اللي فاتت: منعرضهاش زي ما هي */
function showText(t) {
  var s = String(t || '');
  if (!s) return '';
  if (s.indexOf('تليجرام') > -1) return 'رسالة قديمة';
  if (s.indexOf('مش مقروءة') > -1) return 'رسالة قديمة';
  return s;
}
function typeOf(md) {
  var t = String(md.t || '');
  if (t === 'img' || t === 'tgimg') return 'img';
  if (t === 'vid' || t === 'tgvid') return 'vid';
  if (t === 'aud' || t === 'tgaud') return 'aud';
  return 'file';
}

function nodeFor(r) {
  var hit = nodeMap[r.k];
  if (hit) return hit;
  var row = el('div', 'c2-row ' + (mineOf(r) ? 'c2-mine' : 'c2-theirs'));
  row.dataset.k = r.k;
  var col = el('div', 'c2-col');
  var bub = el('div', 'c2-bub');
  if (r.ctx) bub.appendChild(el('span', 'c2-ctxb', '📌 ' + r.ctx));
  if (r.text) bub.appendChild(document.createTextNode(showText(r.text)));
  if (r.media) bub.appendChild(mediaEl(r.media));
  if (!r.text && !r.media) bub.textContent = 'رسالة قديمة';
  var meta = el('div', 'c2-meta');
  meta.appendChild(el('span', null, cairoTime(r.at)));
  meta.appendChild(el('span', 'c2-stt', ''));
  col.appendChild(bub); col.appendChild(meta);
  row.appendChild(col);
  nodeMap[r.k] = row;
  paintState(r);
  return row;
}
function paintState(r) {
  var row = nodeMap[r.k]; if (!row) return;
  var st = row.querySelector('.c2-stt'); if (!st) return;
  if (failed[r.k]) { st.textContent = '⚠️ مخدتش'; st.className = 'c2-stt c2-warn'; st.title = failed[r.k]; }
  else if (r.pending) { st.textContent = '⏳'; st.className = 'c2-stt'; }
  else { st.textContent = ''; st.className = 'c2-stt'; }
}
var io = null;
function lazy(elm, md, prop) {
  function go() { mediaUrl(md).then(function (u) { if (u) elm[prop] = u; else elm.setAttribute('data-bad', '1'); }); }
  if (!window.IntersectionObserver) return go();
  if (!io) {
    io = new IntersectionObserver(function (ents) {
      ents.forEach(function (e) { if (!e.isIntersecting) return; io.unobserve(e.target); if (e.target.__go) e.target.__go(); });
    }, { root: bodyEl || null, rootMargin: '300px' });
  }
  elm.__go = go;
  io.observe(elm);
}
function mediaEl(md) {
  var t = typeOf(md), box;
  if (t === 'img') {
    box = el('img', 'c2-img'); box.alt = '';
    lazy(box, md, 'src');
    box.addEventListener('click', function () { fullView(md, 'img'); });
  } else if (t === 'vid') {
    box = el('video', 'c2-vid'); box.controls = true; box.playsInline = true; box.preload = 'metadata';
    lazy(box, md, 'src');
  } else if (t === 'aud') {
    box = el('audio', 'c2-aud'); box.controls = true; box.preload = 'none';
    lazy(box, md, 'src');
  } else {
    box = el('div', 'c2-doc');
    box.appendChild(el('span', 'c2-doc-i', '📄'));
    var info = el('span', null);
    info.appendChild(el('div', 'c2-doc-n', md.name || 'ملف'));
    info.appendChild(el('div', 'c2-doc-s', sizeTxt(md.size)));
    box.appendChild(info);
    box.addEventListener('click', function () { download(md); });
  }
  return box;
}
function download(md) {
  mediaUrl(md).then(function (u) {
    if (!u) return toast('الملف مش متاح دلوقتي');
    var a = document.createElement('a');
    a.href = u; a.download = md.name || 'file'; a.target = '_blank';
    document.body.appendChild(a); a.click(); a.remove();
  });
}
function fullView(md, kind) {
  if (!viewEl) {
    viewEl = el('div', 'c2-view');
    var x = el('button', 'c2-viewx', '×');
    x.addEventListener('click', function () { viewEl.classList.remove('show'); viewEl.innerHTML = ''; });
    viewEl.appendChild(x);
    document.body.appendChild(viewEl);
    viewEl.addEventListener('click', function (e) { if (e.target === viewEl) { viewEl.classList.remove('show'); viewEl.innerHTML = ''; } });
  }
  mediaUrl(md).then(function (u) {
    if (!u) return toast('الملف مش متاح دلوقتي');
    var n = el(kind === 'vid' ? 'video' : 'img');
    n.src = u; if (kind === 'vid') n.controls = true;
    var old = viewEl.querySelector('img,video'); if (old) old.remove();
    viewEl.appendChild(n); viewEl.classList.add('show');
  });
}
function sepFor(at) { return el('div', 'c2-sep', dayLabel(at)); }
function olderPossible() { return rows.length > shown || !olderDone; }
function paint(force) {
  if (!bodyEl) return;
  var want = rows.slice(Math.max(0, rows.length - shown));
  var wasBottom = atBottom, keep = bodyEl.scrollTop;
  var frag = document.createDocumentFragment();
  if (olderPossible()) {
    var b = el('button', 'c2-load', loadingOlder ? 'بيجيب…' : 'الرسايل الأقدم');
    b.addEventListener('click', function () { loadOlder(); });
    frag.appendChild(b);
  }
  var lastDay = '';
  want.forEach(function (r) {
    var dk = dayKey(r.at);
    if (dk !== lastDay) { frag.appendChild(sepFor(r.at)); lastDay = dk; }
    frag.appendChild(nodeFor(r));
  });
  bodyEl.innerHTML = '';
  bodyEl.appendChild(frag);
  if (force || wasBottom) { bodyEl.scrollTop = bodyEl.scrollHeight; atBottom = true; }
  else bodyEl.scrollTop = keep;
  setStatus();
}
function setStatus() {
  var s = wrap && wrap.querySelector('.c2-st');
  if (!s) return;
  var t = 'المحادثة';
  if (!navigator.onLine) t = 'أوفلاين — الرسايل هتتبعت لما النت يرجع';
  else t = 'المحادثة مفتوحة';
  s.textContent = t;
}

/* ------------------------------------------------------------ فتح/قفل */
var inputEl = null, fileEl = null, pendingFile = null, msgBase = '';
function msgUrl(k) { return strip(db) + '/students/' + NODE + '/' + k + '.json'; }
function paintCtx() {
  if (!ctxBar) return;
  if (!ctx || !ctx.title) { ctxBar.className = 'c2-ctx'; ctxBar.innerHTML = ''; return; }
  ctxBar.className = 'c2-ctx show';
  ctxBar.innerHTML = '';
  ctxBar.appendChild(el('b', null, 'بتسأل عن:'));
  ctxBar.appendChild(el('span', null, ctx.title));
  var x = el('button', 'c2-ctxx', '×');
  x.addEventListener('click', function () { ctx = null; paintCtx(); });
  ctxBar.appendChild(x);
}
function build() {
  style();
  wrap = el('div', 'c2-wrap');
  var head = el('div', 'c2-head');
  var back = el('button', 'c2-back', '›');
  back.setAttribute('aria-label', 'رجوع');
  back.addEventListener('click', function () { close(); });
  var ttl = el('div', 'c2-ttl');
  ttl.appendChild(el('div', null, 'المحادثة'));
  ttl.appendChild(el('div', 'c2-st', ''));
  head.appendChild(back); head.appendChild(ttl);
  ctxBar = el('div', 'c2-ctx');
  bodyEl = el('div', 'c2-body');
  bodyEl.addEventListener('scroll', onScroll);
  var foot = el('div', 'c2-foot');
  var bar = el('div', 'c2-bar');
  var clip = el('button', 'c2-btn c2-clip', '📎');
  clip.setAttribute('aria-label', 'ملف');
  fileEl = el('input', 'c2-file');
  fileEl.type = 'file';
  fileEl.multiple = false;
  clip.addEventListener('click', function () { fileEl.click(); });
  fileEl.addEventListener('change', function () {
    var f = fileEl.files && fileEl.files[0];
    fileEl.value = '';
    if (!f) return;
    if (f.size > MAX_UP) return toast('الملف أكبر من ' + sizeTxt(MAX_UP));
    pendingFile = f;
    send();
  });
  inputEl = el('textarea', 'c2-in');
  inputEl.rows = 1;
  inputEl.placeholder = 'اكتب رسالة…';
  inputEl.addEventListener('input', grow);
  inputEl.addEventListener('focus', keepAboveKeyboard);
  inputEl.addEventListener('blur', function () { setTimeout(fitViewport, 150); });
  inputEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
  var snd = el('button', 'c2-btn', '➤');
  snd.setAttribute('aria-label', 'إرسال');
  snd.addEventListener('click', function () { send(); });
  bar.appendChild(clip); bar.appendChild(inputEl); bar.appendChild(snd);
  foot.appendChild(bar); foot.appendChild(fileEl);
  wrap.appendChild(head); wrap.appendChild(ctxBar); wrap.appendChild(bodyEl); wrap.appendChild(foot);
  document.body.appendChild(wrap);
}
/* الشات بيتظبط على الجزء الظاهر من الشاشة، مش على طول الشاشة —
   عشان خانة الكتابة تفضل فوق الكيبورد لما يفتح. */
/* على أندرويد بنخلي الكيبورد يصغّر الصفحة نفسها بدل ما يغطيها */
function tuneViewportMeta() {
  try {
    var m = document.querySelector('meta[name=viewport]');
    if (!m) return;
    var c = m.getAttribute('content') || '';
    if (c.indexOf('interactive-widget') > -1) return;
    m.setAttribute('content', c + ',interactive-widget=resizes-content');
  } catch (e) {}
}
function fitViewport() {
  if (!wrap) return;
  var vv = window.visualViewport;
  if (!vv) { wrap.style.top = '0px'; wrap.style.height = '100%'; return; }
  wrap.style.top = vv.offsetTop + 'px';
  wrap.style.height = vv.height + 'px';
  wrap.style.left = '0px';
  wrap.style.width = '100%';
  wrap.style.bottom = 'auto';
}
function keepAboveKeyboard() {
  fitViewport();
  setTimeout(fitViewport, 120);
  setTimeout(fitViewport, 350);
  setTimeout(function () { fitViewport(); if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight; }, 600);
}
function grow() {
  if (!inputEl) return;
  inputEl.style.height = 'auto';
  inputEl.style.height = Math.min(110, inputEl.scrollHeight) + 'px';
}
function onScroll() {
  if (!bodyEl) return;
  atBottom = (bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight) < 40;
  if (bodyEl.scrollTop < 60) loadOlder();
}
function openChat(c) {
  ctx = c && (c.title || c.card || c.text) ? { card: c.card || '', title: c.title || '', text: c.text || '' } : null;
  if (!open) {
    if (!wrap) build();
    open = true;
    try { history.pushState({ zkChat: 1 }, ''); } catch (e) {}
  }
  wrap.style.display = 'flex';
  document.body.style.overflow = 'hidden';
  fitViewport();
  setTimeout(fitViewport, 200);
  paintCtx();
  if (!db || !rows.length) { start(); return; }
  paint();
  if (!restorePos()) paint(true);
  start();
}
function close(fromPop) {
  if (!open) return;
  savePos();
  open = false;
  if (wrap) { wrap.style.display = 'none'; wrap.style.top = '0px'; wrap.style.height = '100%'; }
  document.body.style.overflow = '';
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  if (!fromPop) { try { history.back(); } catch (e) {} }
}
function savePos() {
  if (!bodyEl) return;
  try {
    var top = '', bt = bodyEl.getBoundingClientRect().top + 4;
    Array.prototype.forEach.call(bodyEl.children, function (n) {
      if (top) return;
      if (n.dataset && n.dataset.k && n.getBoundingClientRect().bottom > bt) top = n.dataset.k;
    });
    localStorage.setItem('zk-chat2-pos', JSON.stringify({ k: top, shown: shown }));
  } catch (e) {}
}
function restorePos() {
  var p = null;
  try { p = JSON.parse(localStorage.getItem('zk-chat2-pos') || 'null'); } catch (e) {}
  if (!p || !p.k) { atBottom = true; return false; }
  shown = Math.max(PAGE, p.shown || PAGE);
  paint();
  var n = nodeMap[p.k];
  if (!n) { atBottom = true; return false; }
  bodyEl.scrollTop = Math.max(0, n.offsetTop - 6);
  atBottom = false;
  return true;
}

/* --------------------------------------------------------- التحميل */
function start() {
  return loadCfg().then(function () {
    if (!db) { toast('إعدادات قاعدة البيانات مش موجودة'); return; }
    if (!rows.length) return firstLoad().then(function () { tick(); });
    /* كل فتحة بنجيب آخر الرسايل من العقدة الجديدة، عشان مايفتحش على التاريخ القديم لوحده */
    return pollNew().then(function () { if (atBottom) paint(true); tick(); });
  });
}
function firstLoad() {
  var q = msgBase + '?orderBy=' + encodeURIComponent('"$key"') + '&limitToLast=' + PAGE;
  return jget(q).then(function (d) {
    if (d) {
      var ks = Object.keys(d).sort();
      return Promise.all(ks.map(function (k) { return toRow(k, d[k]); })).then(function (list) {
        var clean = list.filter(function (r) { return r; });
        mergeRows(clean);
        clean.forEach(function (r) { newKeys[r.k] = 1; });
        lastKey = ks[ks.length - 1] || '';
        shown = Math.max(PAGE, clean.length);
        paint(true);
      });
    }
  }).then(function () {
    return rows.length ? null : jget(legacyTail());
  }).then(function (d) {
    if (d && !rows.length) {
      var ks = Object.keys(d).sort();
      return Promise.all(ks.map(function (k) { return toRow(k, d[k]); })).then(function (list) {
        var clean = list.filter(function (r) { return r; });
        mergeRows(clean); shown = Math.max(PAGE, clean.length); paint(true);
      });
    }
  }).then(function () {
    paint(); if (!restorePos()) paint(true);
    loadLegacy().then(function (list) {
      if (mergeRows(list)) { paint(); if (atBottom) bodyEl.scrollTop = bodyEl.scrollHeight; }
    });
    flushQueue();
  });
}
function legacyTail() {
  return strip(db) + '/students/' + LEGACY[1] + '.json?orderBy=' + encodeURIComponent('"$key"') + '&limitToLast=30';
}
var newKeys = {};
function pollNew() {
  if (!db || !open) return Promise.resolve();
  var q = msgBase + '?orderBy=' + encodeURIComponent('"$key"');
  q += lastKey ? ('&startAt=' + encodeURIComponent('"' + lastKey + '"') + '&limitToFirst=120') : '&limitToLast=60';
  return jget(q).then(function (d) {
    if (!d) return;
    var ks = Object.keys(d).sort().filter(function (k) { return !newKeys[k]; });
    if (!ks.length) return;
    return Promise.all(ks.map(function (k) { return toRow(k, d[k]); })).then(function (list) {
      var clean = list.filter(function (r) { return r; });
      clean.forEach(function (r) { newKeys[r.k] = 1; });
      var top = Object.keys(d).sort();
      if (top.length) lastKey = top[top.length - 1];
      if (mergeRows(clean)) {
        if (atBottom || clean.some(function (r) { return r.from !== role; })) paint();
      }
    });
  });
}
function loadOlder() {
  if (loadingOlder) return;
  if (rows.length > shown) {
    shown += OLDER;
    paint();
    bodyEl.scrollTop = 260;
    return;
  }
  if (olderDone) return;
  var ks = rows.filter(function (r) { return newKeys[r.k]; }).map(function (r) { return r.k; }).sort();
  var oldest = ks[0];
  if (!oldest) { olderDone = true; paint(); return; }
  loadingOlder = true;
  var q = msgBase + '?orderBy=' + encodeURIComponent('"$key"') + '&endAt=' + encodeURIComponent('"' + oldest + '"') + '&limitToLast=' + (OLDER + 1);
  jget(q).then(function (d) {
    loadingOlder = false;
    var keys = Object.keys(d || {}).filter(function (k) { return k !== oldest && !newKeys[k]; });
    if (!keys.length) { olderDone = true; paint(); return; }
    return Promise.all(keys.map(function (k) { return toRow(k, d[k]); })).then(function (list) {
      var clean = list.filter(function (r) { return r; });
      clean.forEach(function (r) { newKeys[r.k] = 1; });
      mergeRows(clean);
      shown = Math.min(rows.length, shown + clean.length);
      paint();
      bodyEl.scrollTop = 300;
    });
  }).catch(function () { loadingOlder = false; });
}

/* ------------------------------------------------------------- الإرسال */
function markSent(k) { delete failed[k]; var r = byKey[k]; if (r) { r.pending = false; paintState(r); } }
function markFailed(k, why) { failed[k] = why || 'مش راضية تتبعت'; var r = byKey[k]; if (r) { r.pending = false; paintState(r); } }
function send() {
  if (!db) return toast('لسه بيجهز…');
  var text = (inputEl && inputEl.value || '').trim();
  var file = pendingFile;
  pendingFile = null;
  if (!text && !file) return;
  if (inputEl) { inputEl.value = ''; grow(); }
  var at = Date.now(), k = newKey(at);
  var row = { k: k, at: at, from: role, text: text, media: null, pending: true };
  var prep = file ? storeFile(file, text).then(function (md) {
    row.media = md;
  }) : Promise.resolve(null);
  prep.then(function () {
    var plain;
    if (row.media) plain = JSON.stringify(row.media);
    else if (ctx && ctx.title) plain = JSON.stringify({ t: 'text', text: text, ctx: ctx.title });
    else plain = text;
    return encStr(plain).then(function (e) {
      var rec = { from: role, at: at, iv: e.iv, ct: e.ct };
      if (ctx && ctx.title && !row.media) row.ctx = ctx.title;
      mergeRows([row]); newKeys[k] = 1; lastKey = k > lastKey ? k : lastKey;
      paint(true);
      return jput(msgUrl(k), rec).then(function (ok) {
        row.pending = false;
        if (!ok) { markFailed(k, 'مش متحفوظة على السيرفر'); toast('الرسالة متحفظتش على السيرفر'); }
        else paintState(row);
        if (role === 'her') relayOrQueue({ k: k, text: text, media: row.media });
      });
    });
  }).catch(function (e) {
    row.pending = false; row.failed = true;
    toast(String((e && e.message) || e || 'مش عارف أبعت'));
    paintState(row);
  });
}
/* الدورة: كل ٤ ثواني بنبص على الجديد في القاعدة، وبنشيل رسايل تليجرام */
function tick() {
  if (!open) return;
  pollNew();
  tgPull();
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = setTimeout(tick, POLL_MS);
}

/* --------------------------------------------------------------- تشغيل */
var booted = null;
function loadCfg() {
  if (booted) return booted;
  booted = Promise.all([jget(CFG_URL), jget(MSG_CFG_URL)]).then(function (p) {
    var s = p[0] || {}, m = p[1] || {};
    db = s.endpoint ? strip(s.endpoint) : '';
    cfg.token = m.token || '';
    cfg.chatId = String(m.chatId || '');
    msgBase = strip(db) + '/students/' + NODE + '.json';
    var u = new URLSearchParams(location.search);
    if (u.get('chattg') === '0') cfg.token = '';
    return db;
  }).catch(function () { return ''; });
  return booted;
}
function compose(c) {
  if (!open) openChat(c);
  else { if (c) ctx = { card: c.card || '', title: c.title || '', text: c.text || '' }; paintCtx(); }
}
function arm() {
  window.__ziadCompose = compose;
  window.__ziadOpen = compose;
  window.__zkChat = {
    open: function (c) { compose(c || { title: 'اختبار' }); },
    send: send,
    close: function () { close(true); },
    rows: function () { return rows.slice(); },
    state: function () { return { role: role, open: open, db: db, node: NODE, rows: rows.length, shown: shown, lastKey: lastKey, token: !!cfg.token, chatId: cfg.chatId }; },
    probe: function (u) { return jget(u); },
    injectTg: function (ups) { return handleUpdates(ups); },
    tgProbe: function () {
      if (!cfg.token) return Promise.resolve('no-token');
      return fetch('https://api.telegram.org/bot' + cfg.token + '/getUpdates?timeout=0')
        .then(function (r) { return r.json(); })
        .then(function (j) { return { ok: j.ok, n: (j.result || []).length }; })
        .catch(function (e) { return String(e); });
    },
    node: function () { return strip(db) + '/students/' + NODE; }
  };
}
function boot() {
  var u = new URLSearchParams(location.search);
  if (u.get('chatnode')) NODE = String(u.get('chatnode')).replace(/[^a-z0-9._-]/gi, '');
  noPoll = u.get('chatnopoll') === '1';
  quiet = u.get('chatquiet') === '1';
  style();
  tuneViewportMeta();
  arm();
  setTimeout(arm, 400);
  setTimeout(arm, 1500);
  loadCfg();
  window.addEventListener('online', function () { setStatus(); flushQueue(); pollNew(); });
  window.addEventListener('offline', setStatus);
  window.addEventListener('popstate', function () { if (open) close(true); });
  window.addEventListener('resize', fitViewport);
  window.addEventListener('orientationchange', function () { setTimeout(fitViewport, 180); });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitViewport);
    window.visualViewport.addEventListener('scroll', fitViewport);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && open) { pollNew(); tgPull(); }
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
})();
