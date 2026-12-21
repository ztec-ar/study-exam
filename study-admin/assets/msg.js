(function () {
'use strict';
var TG_OFF_KEY = 'zk-tg-offset-v1', tgOffReady = false;
var MUTE_KEY = 'zk-chat-mute-v1';
var VISIT_KEY = 'study-visit-last-v1';
var SLUG_KEY = 'study-admin-student-slug-v1';
var ID_KEY = 'study-admin-student-v1';
var KEY_CODE = '61' + '49';
var SALT = 'zk-chat-salt-v1';
var MAX_ROWS = 600;
var shownCount = 15;
var VER = '1.87';
var decodeFails = 0, decodeTries = 0;
var db = '', role = '', slug = '', open = false, wrap = null, bodyEl = null, inputEl = null;
var ctx = null, typing = false, sugEl = null, ctxEl = null;
var peerOn = false, peerAt = 0, presTimer = null, presLineEl = null;
var pendingNew = false, jumpEl = null;
var atBottom = true, ro = null, lastH = -1, lastT = -1;
var savedView = null, viewUntil = 0, viewSaveT = 0, progScroll = 0;
var FAIL_KEY = 'zk-fail-v1';
var DEV = '', typeTimer = null, typePingAt = 0, typeIdle = null, sentAt = 0;
var TYPE_TTL = 6000;
var rows = [], lastKey = '', readAt = 0, pollTimer = null, tgTimer = null, typeEs = null, readEs = null, tapped = false, muted = false;
var lastSound = '', lastReadWrite = 0, keyObj = null, useHim = false;
var taps = 0, lastTap = 0;
var cfg = { token: '', chatId: '' };
function clean(v) {
return String(v == null ? '' : v).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 40);
}
function cookieSlug() {
try {
var m = document.cookie.match(new RegExp('(?:^|; )' + SLUG_KEY + '=([^;]*)'));
return m ? decodeURIComponent(m[1]) : '';
} catch (e) { return ''; }
}
function setSlugEverywhere(v) {
v = clean(v);
if (!v) return '';
try { localStorage.setItem(SLUG_KEY, v); } catch (e) {}
try { sessionStorage.setItem(SLUG_KEY, v); } catch (e) {}
try { document.cookie = SLUG_KEY + '=' + encodeURIComponent(v) + ';path=/;max-age=31536000;SameSite=Lax'; } catch (e) {}
try {
var u = new URL(location.href);
if (u.searchParams.get('student') !== v) {
u.searchParams.set('student', v);
history.replaceState(history.state, '', u.toString());
}
} catch (e) {}
return v;
}
function studentSlug() {
var s = '';
try {
var p = new URLSearchParams(location.search).get('student');
if (p) s = p;
} catch (e) {}
if (!s) { try { s = localStorage.getItem(SLUG_KEY) || ''; } catch (e) {} }
if (!s) { try { s = sessionStorage.getItem(SLUG_KEY) || ''; } catch (e) {} }
if (!s) s = cookieSlug();
if (!s) { try { s = localStorage.getItem(ID_KEY) || ''; } catch (e) {} }
s = clean(s);
if (s) setSlugEverywhere(s);
return s;
}
var cfgWait = 0;
function slugFromTelegram() {
var id = String((cfg && cfg.chatId) || '');
if (!id) return Promise.resolve('');
var cand = 'tg-' + id;
return fetch(base() + '/students/chat-' + cand + '.json?print=silent&shallow=true', { cache: 'no-store' })
.then(function (r) { return r.ok ? r.json() : null; })
.then(function (o) { return (o && typeof o === 'object' && Object.keys(o).length) ? cand : ''; })
.catch(function () { return ''; });
}
var ensuring = null;
function ensureSlug() {
if (slug) return Promise.resolve(slug);
if (ensuring) return ensuring;
ensuring = new Promise(function (res) {
var tries = 0;
(function attempt() {
var stored = studentSlug();
if (stored) { slug = stored; ensuring = null; return res(slug); }
if ((!cfg || !cfg.chatId || !base()) && tries < 20) {
tries++;
return setTimeout(attempt, 250);
}
slugFromTelegram().then(function (s) {
if (s) { slug = setSlugEverywhere(s); ensuring = null; return res(slug); }
return recoverSlug().then(function (s2) {
if (s2) { slug = s2; ensuring = null; return res(slug); }
ensuring = null; slugMissing = true; res('');
});
}).catch(function () { ensuring = null; res(''); });
})();
});
return ensuring;
}
var recovering = null, slugMissing = false;
function recoverSlug() {
if (recovering) return recovering;
var root = base();
if (!root) { recovering = Promise.resolve(''); return recovering; }
recovering = fetch(root + '/students.json?print=silent&shallow=true', { cache: 'no-store' })
.then(function (r) { return r.ok ? r.json() : null; })
.then(function (d) {
if (!d || typeof d !== 'object') return '';
var names = Object.keys(d).filter(function (k) { return k.indexOf('chat-') === 0; })
.map(function (k) { return k.slice(5); })
.filter(function (s) { return s && s !== 'reema' && s !== 'ztest'; });
if (!names.length) return '';
return Promise.all(names.map(function (sg) {
return fetch(root + '/students/chat-' + sg + '.json?print=silent&shallow=true', { cache: 'no-store' })
.then(function (r) { return r.ok ? r.json() : null; })
.then(function (o) { return { s: sg, n: o && typeof o === 'object' ? Object.keys(o).length : 0 }; })
.catch(function () { return { s: sg, n: 0 }; });
})).then(function (list) {
list.sort(function (a, b) { return b.n - a.n; });
var top = list[0], next = list[1] || { n: 0 };
if (!top || top.n < 10) return '';
if (next.n && top.n < next.n * 3) return '';
return top.s;
});
})
.catch(function () { return ''; })
.then(function (s) { if (s) setSlugEverywhere(s); else slugMissing = true; recovering = null; return s; });
return recovering;
}
function base() { return String(db || '').replace(/\/+$/, ''); }
function w(u) { return u + (u.indexOf('?') < 0 ? '?print=silent' : '&print=silent'); }
function chatUrl() { return base() + '/students/chat-' + slug; }
var CANON = 'tg-6236902241';
function writeUrl() { return base() + '/students/chat-' + CANON; }
function backupUrlW() { return base() + '/students/chatbackup-' + CANON; }
function reemaUrl() { return base() + '/students/chat-reema'; }
function reemaBackupUrl() { return base() + '/students/chatbackup-reema'; }
var LEGACY = { 'tg-6236902241': 'st-8eu46pzd1z' };
function legacyUrl() {
var old = LEGACY[slug];
return old ? base() + '/students/chat-' + old : '';
}
function readUrl() { return base() + '/students/chatread-' + CANON; }
function backupUrl() { return base() + '/students/chatbackup-' + slug; }
function leaveUrl() { return base() + '/students/chatleave-' + slug; }
function mirror(k, rec) {
fetch(w(backupUrlW() + '/' + k + '.json'), {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(rec)
}).catch(function () {});
}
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
var t = String(str || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
while (t.length % 4) t += '=';
var s = atob(t), out = new Uint8Array(s.length), i;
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
decodeTries++;
if (!keyObj) return Promise.resolve('');
try {
return crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(ivB64) }, keyObj, ub64(ctB64)).then(function (pt) {
return new TextDecoder().decode(pt);
}).catch(function () { return ''; });
} catch (e) { return Promise.resolve(''); }
}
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
function injectStyle() {
if (document.getElementById('zk-style')) return;
var css = [
'.zk-wrap{position:fixed;inset:0;z-index:200;display:flex;flex-direction:column;background:#ECE5DD;font-family:inherit}',
'.zk-head{flex:0 0 auto;z-index:3;display:flex;align-items:center;gap:8px;padding:8px 10px;padding-top:calc(8px + env(safe-area-inset-top));background:#075E54;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.18)}',
'.zk-exit{font:inherit;font-weight:800;font-size:17px;padding:16px 20px;border-radius:14px;border:none;background:rgba(255,255,255,.22);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;min-height:58px;min-width:168px;flex:0 0 auto;touch-action:manipulation;-webkit-tap-highlight-color:transparent}',
'.zk-arrow{font-size:17px;line-height:1}',
'.zk-build{font-size:10px;opacity:.45;margin-right:2px}',
'.zk-mute{font:inherit;font-size:19px;line-height:1;background:transparent;border:none;color:#fff;cursor:pointer;padding:8px 4px}',
'.zk-refresh{font:inherit;font-size:20px;line-height:1;background:transparent;border:none;color:#fff;cursor:pointer;padding:8px 6px;margin-right:auto;opacity:.85;-webkit-tap-highlight-color:transparent}',
'.zk-refresh.spin{animation:zkspin .8s linear infinite;opacity:1}',
'@keyframes zkspin{to{transform:rotate(360deg)}}',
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
'.zk-input{flex:1;box-sizing:border-box;min-height:38px;max-height:96px;font:inherit;font-size:15.5px;line-height:1.45;padding:8px 56px 8px 60px;border:0;background:transparent;color:#111;resize:none;overflow-y:auto;scrollbar-width:none;-ms-overflow-style:none}',
'.zk-input::-webkit-scrollbar{display:none;width:0;height:0}',
'.zk-input:focus{outline:none}',
'.zk-send{flex:0 0 auto;width:44px;height:44px;border-radius:50%;border:none;background:#075E54;color:#fff;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer}',
'.zk-clip{position:absolute;left:8px;bottom:5px;width:44px;height:44px;box-sizing:border-box;padding:0;border:none;background:transparent;color:#0d5c50;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:.85;z-index:4;-webkit-tap-highlight-color:transparent}',
'.zk-file{position:absolute;left:0;bottom:0;width:1px;height:1px;opacity:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);border:0;padding:0}',
'.zk-bub-vid{position:relative}',
'.zk-play{position:absolute;left:50%;top:50%;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;pointer-events:none}',
'.zk-play:after{content:"";display:block;width:0;height:0;border-style:solid;border-width:9px 0 9px 15px;border-color:transparent transparent transparent #fff;margin-left:3px}',
'.zk-prev-img{position:relative}',
'.zk-view video{max-width:100%;max-height:78vh;border-radius:10px;background:#000;display:block}',
'.zk-sheet{position:absolute;right:6px;bottom:58px;background:#fff;border-radius:14px;box-shadow:0 6px 24px rgba(0,0,0,.22);padding:6px;display:none;z-index:8;min-width:160px}',
'.zk-sheet.show{display:block}',
'.zk-sh{display:flex;align-items:center;gap:10px;padding:11px 14px;font-size:15px;font-weight:700;color:#16324F;border-radius:10px;cursor:pointer}',
'.zk-sh:active{background:#F1F5F3}',
'.zk-sh-i{font-size:18px}',
'.zk-send{position:absolute;right:6px;bottom:5px;z-index:4}',
'.zk-bar.typed .zk-mic{display:none}',
'.zk-bar:not(.typed) .zk-send{display:none}',
'.zk-mic{position:absolute;right:6px;left:auto;bottom:5px;width:44px;height:44px;padding:0;border:none;background:transparent;color:#0d5c50;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:.85;z-index:4;-webkit-tap-highlight-color:transparent}',
'.zk-mic .zk-stop-i{display:none;color:#c62828;font-size:15px}',
'.zk-mic.on .zk-mic-i{display:none}',
'.zk-mic.on .zk-stop-i{display:block}',
'.zk-bar.rec .zk-clip{display:none}',
'.zk-bar.rec .zk-mic{z-index:6}',
'.zk-rec{position:absolute;left:124px;right:8px;bottom:5px;height:44px;display:none;align-items:center;gap:10px;padding:0 6px 0 10px;z-index:3}',
'.zk-rec.show{display:flex}',
'.zk-rec-dot{width:10px;height:10px;border-radius:50%;background:#e53935;animation:zkblink 1s steps(2,end) infinite;flex:0 0 auto}',
'@keyframes zkblink{50%{opacity:.25}}',
'.zk-rec-t{font-size:14px;font-weight:800;color:#c62828;font-variant-numeric:tabular-nums}',
'.zk-rec-x{margin-right:auto;border:0;background:#EFEAE2;color:#16324F;font:inherit;font-size:13px;font-weight:800;padding:7px 14px;border-radius:10px;cursor:pointer}',
'.zk-bub-aud{display:flex;align-items:center;gap:9px;min-width:150px;padding:8px 10px}',
'.zk-vplay{flex:0 0 auto;width:32px;height:32px;border-radius:50%;border:0;background:#075E54;color:#fff;font-size:13px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer}',
'.zk-vline{flex:1;height:4px;border-radius:2px;background:rgba(0,0,0,.16);overflow:hidden;min-width:60px}',
'.zk-vline i{display:block;height:100%;width:0;background:#075E54;border-radius:2px}',
'.zk-vtime{flex:0 0 auto;font-size:12px;color:#41524e;font-variant-numeric:tabular-nums}',
'.zk-prev-aud{display:flex;align-items:center;justify-content:center;height:120px;font-size:44px;background:#F3F7F5;border-radius:12px}',
'.zk-bub-file{display:flex;align-items:center;gap:9px;min-width:160px;max-width:230px;padding:9px 11px;cursor:pointer}',
'.zk-fic{font-size:22px;line-height:1;flex:0 0 auto}',
'.zk-fw{display:flex;flex-direction:column;min-width:0;text-align:right}',
'.zk-fname{font-size:13.5px;font-weight:700;color:#16324F;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:170px}',
'.zk-fsize{font-size:11.5px;color:#5b6f6a;margin-top:2px}',
'.zk-fdl{flex:0 0 auto;border:0;background:rgba(0,0,0,.06);color:#16324F;font:inherit;font-size:15px;line-height:1;width:30px;height:30px;border-radius:50%;cursor:pointer;-webkit-tap-highlight-color:transparent}',
'.zk-adm-v{border-top:1px solid #E6E1D8;padding:10px 12px;display:flex;flex-direction:column;gap:8px;background:#FBFAF7}',
'.zk-adm-vl{font-size:13px;color:#41524e}',
'.zk-adm-vr{display:flex;gap:8px;align-items:center}',
'.zk-adm-vi{flex:0 0 84px;font:inherit;font-size:14px;padding:8px 10px;border:1px solid #D8D2C7;border-radius:10px;text-align:center;background:#fff}',
'.zk-adm-vb,.zk-adm-vn{font:inherit;font-size:13px;font-weight:800;padding:9px 14px;border-radius:10px;border:0;cursor:pointer}',
'.zk-adm-vb{background:#075E54;color:#fff}',
'.zk-adm-vn{background:#EFEAE2;color:#16324F}',
'.zk-adm-vm{font-size:12.5px;color:#8a5a00;min-height:16px}',
'html,body{-webkit-user-select:none;-moz-user-select:none;-ms-user-select:none;user-select:none;-webkit-touch-callout:none}',
'.zk-wrap,.zk-wrap *,.zk-adm,.zk-adm *,.zk-view,.zk-view *,.zk-prev,.zk-prev *{-webkit-user-select:none;-moz-user-select:none;-ms-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-user-drag:none}',
'.zk-wrap textarea,.zk-wrap input,.zk-adm input,.zk-adm textarea,textarea,input,[contenteditable="true"]{-webkit-user-select:text;-moz-user-select:text;-ms-user-select:text;user-select:text;-webkit-touch-callout:default}',
'.zk-toast{position:fixed;left:50%;transform:translateX(-50%);bottom:96px;z-index:360;background:rgba(20,40,36,.94);color:#fff;font:inherit;font-size:13.5px;padding:10px 16px;border-radius:12px;max-width:86vw;text-align:center;display:none}',
'.zk-toast.show{display:block}',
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
'.zk-pres{font:11px/1.6 system-ui,-apple-system,Segoe UI,Tahoma;color:#5d6f6b;padding:2px 14px 4px;text-align:left;opacity:.85}',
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
'.zk-adm-r.lv .zk-adm-s{font-weight:800;color:#0d5c50;font-size:13px}',
'.zk-vstage{position:relative;width:100%;background:#0b1512;border-radius:10px;overflow:hidden;min-height:120px;display:flex;align-items:center;justify-content:center}',
'.zk-vstage.playing{background:#000}',
'.zk-playbtn{position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px 0 0 -24px;border:0;border-radius:50%;background:rgba(0,0,0,.5);cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:2;-webkit-tap-highlight-color:transparent}',
'.zk-playbtn i{display:block;width:0;height:0;border-style:solid;border-width:9px 0 9px 15px;border-color:transparent transparent transparent #fff;margin-left:3px}',
'.zk-vdur{position:absolute;right:6px;bottom:6px;background:rgba(0,0,0,.55);color:#fff;font-size:11px;padding:1px 6px;border-radius:8px;z-index:2;font-variant-numeric:tabular-nums}',
'.zk-inline{display:block;width:100%;max-width:220px;height:auto;border-radius:10px;background:#000}',
'.zk-vstage video{max-height:300px}'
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
var keepVid = null;
if (inlineEl && inlineEl.parentNode) {
keepVid = { key: inlineEl.__zkKey || '', el: inlineEl, t: inlineEl.currentTime || 0, playing: !inlineEl.paused };
}
bodyEl.textContent = '';
var fromIdx = Math.max(0, rows.length - shownCount);
var vis = rows.slice(fromIdx);
var hidden = fromIdx > 0;
if (rows.length) {
var edge = document.createElement('div');
edge.className = 'zk-edge';
edge.style.cssText = 'text-align:center;font-size:12px;opacity:.55;padding:10px 8px 4px';
edge.textContent = hidden ? 'بجيب اللي قبل كده…' : 'دي بداية المحادثة';
bodyEl.appendChild(edge);
}
var lastDay = '';
vis.forEach(function (m) {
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
if ((m.kind === 'aud' || m.kind === 'tgaud') && m.media) {
bub.className = 'zk-bub zk-bub-aud';
var pb = document.createElement('button');
pb.type = 'button'; pb.className = 'zk-vplay'; pb.textContent = '▶';
var vline = document.createElement('span'); vline.className = 'zk-vline';
var vfill = document.createElement('i'); vline.appendChild(vfill);
var vtime = document.createElement('span'); vtime.className = 'zk-vtime';
vtime.textContent = fmt(m.media.dur || 0);
bub.appendChild(pb); bub.appendChild(vline); bub.appendChild(vtime);
(function (md, pbEl, fillEl) {
pbEl.addEventListener('click', function (e) { e.stopPropagation(); toggleVoice(md, pbEl, fillEl); });
if (voiceId === md.id && voiceEl) {
pbEl.textContent = voiceEl.paused ? '▶' : '⏸';
var dd = (voiceEl.duration && isFinite(voiceEl.duration)) ? voiceEl.duration : (md.dur || 1);
fillEl.style.width = Math.min(100, (voiceEl.currentTime / dd) * 100) + '%';
}
})(m.media, pb, vfill);
} else if ((m.kind === 'file' || m.kind === 'tgfile') && m.media && !m.media.fid && isImageMime(m.media.mime)) {
bub.className = 'zk-bub zk-bub-img';
var fim = document.createElement('img');
fim.alt = 'صورة';
fim.style.maxWidth = '220px';
fim.style.height = 'auto';
(function (md) {
imageSrc(md).then(function (u) {
if (u) fim.src = u;
else { bub.textContent = '📷 صورة مش مقروءة'; }
});
fim.addEventListener('click', function () { openFull(md, 'img'); });
})(m.media);
bub.appendChild(fim);
} else if ((m.kind === 'file' || m.kind === 'tgfile') && m.media) {
bub.className = 'zk-bub zk-bub-file';
var fic = document.createElement('span');
fic.className = 'zk-fic';
fic.textContent = fileIcon(m.media.name);
var fw = document.createElement('span');
fw.className = 'zk-fw';
var fnm = document.createElement('span');
fnm.className = 'zk-fname';
fnm.textContent = m.media.name || 'ملف';
var fsz = document.createElement('span');
fsz.className = 'zk-fsize';
fsz.textContent = kb(m.media.size || 0);
fw.appendChild(fnm); fw.appendChild(fsz);
bub.appendChild(fic); bub.appendChild(fw);
if (m.media.id) {
var dlb = document.createElement('button');
dlb.type = 'button';
dlb.className = 'zk-fdl';
dlb.setAttribute('aria-label', 'تنزيل الملف');
dlb.textContent = '⬇';
dlb.addEventListener('click', function (e) {
e.stopPropagation();
e.preventDefault();
fileUrl(m.media).then(function (u) { if (u) saveToDevice(m.media, u); else toast('مش قادر أنزّل الملف.'); });
});
bub.appendChild(dlb);
}
(function (md, sizeEl) {
bub.addEventListener('click', function () { openFile(md); });
if (!md.id) return;
var kk = md.id + ':f';
var mark = function () {
cachedFiles[kk] = 1;
sizeEl.textContent = kb(md.size || 0) + ' · محفوظ على الجهاز';
};
if (cachedFiles[kk]) { mark(); return; }
idbGet(kk).then(function (v) { if (v) mark(); });
})(m.media, fsz);
} else if ((m.kind === 'img' || m.kind === 'tgimg') && m.media) {
bub.className = 'zk-bub zk-bub-img';
var im = document.createElement('img');
im.alt = 'صورة';
if (m.media.tw) im.width = Math.min(220, m.media.tw);
im.style.width = Math.min(220, m.media.tw || m.media.w || 220) + 'px';
im.style.height = 'auto';
im.setAttribute('data-media', m.media.id || m.media.fid || '');
(function (md) {
im.addEventListener('click', function () { openFull(md, m.kind); });
var have = md.id ? mediaCache[md.id + ':t'] : '';
if (have) { im.src = have; return; }
if (md.local) { im.src = md.local; return; }
var pick = (md.id && md.nt) ? mediaURL(md.id, 't', md.nt, md.ivt, 'image/jpeg') : imageSrc(md);
var wait = null;
if (!md.nt && /^image\/hei/i.test(String(md.mime || ''))) {
wait = document.createElement('span');
wait.className = 'zk-heic-wait';
wait.style.cssText = 'display:block;font-size:12px;opacity:.65;padding:6px 2px';
wait.textContent = 'بيفتح…';
bub.appendChild(wait);
}
pick.then(function (u) {
if (wait && wait.parentNode) wait.parentNode.removeChild(wait);
if (u) im.src = u;
else { bub.textContent = '📷 صورة مش مقروءة'; }
});
})(m.media);
bub.appendChild(im);
bub.addEventListener('click', function () { openFull(m.media, m.kind); });
} else if ((m.kind === 'vid' || m.kind === 'tgvid') && m.media) {
bub.className = 'zk-bub zk-bub-img zk-bub-vid';
var vkey = String(m.media.id || m.media.fid || m.k);
var vw = Math.min(220, m.media.tw || m.media.w || 220);
var vh = (m.media.h && m.media.w) ? Math.round(m.media.h * (vw / m.media.w)) : 0;
var stage = document.createElement('div');
stage.className = 'zk-vstage';
stage.setAttribute('data-vid', vkey);
stage.style.width = vw + 'px';
if (vh) stage.style.height = Math.min(300, vh) + 'px';
var vpb = document.createElement('button');
vpb.type = 'button';
vpb.className = 'zk-playbtn';
vpb.setAttribute('aria-label', 'تشغيل الفيديو');
vpb.innerHTML = '<i></i>';
stage.appendChild(vpb);
if (m.media.dur) {
var vdl = document.createElement('span');
vdl.className = 'zk-vdur';
vdl.textContent = fmt(m.media.dur);
stage.appendChild(vdl);
}
bub.appendChild(stage);
(function (md, stageEl, pbEl, kk) {
pbEl.addEventListener('click', function (e) {
e.stopPropagation();
e.preventDefault();
playInline(md, stageEl, pbEl, kk);
});
})(m.media, stage, vpb, vkey);
bub.addEventListener('click', function () { openFull(m.media, m.kind); });
} else {
bub.textContent = m.text || (m.kind ? '⚠️ مرفق مش مقروء' : '⚠️ رسالة مش مقروءة');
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
if (m.tgFail) {
var tf = document.createElement('div');
tf.className = 'zk-st fail';
tf.textContent = 'نسخة تليجرام مش راحت';
col.appendChild(tf);
}
if (m.state === 'sending') {
var st = document.createElement('div');
st.className = 'zk-st';
st.setAttribute('data-k', m.k);
st.textContent = ((m.kind === 'img' || m.kind === 'vid') && m.prog) ? ('بتبعت… ' + Math.round(m.prog * 100) + '٪') : 'بتبعت…';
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
else if (m.kind === 'vid') { st2.textContent = 'الفيديو مش راح — ابعته تاني'; }
else if (m.kind === 'aud') { st2.textContent = 'الرسالة الصوتية مش راحت — ابعتها تاني'; }
else if (m.kind === 'file') { st2.textContent = 'الملف مش راح — ابعته تاني'; }
else st2.appendChild(rb);
col.appendChild(st2);
}
row.appendChild(col);
bodyEl.appendChild(row);
});
if (keepVid && keepVid.key) {
var kst = bodyEl.querySelector('.zk-vstage[data-vid="' + keepVid.key + '"]');
if (kst) {
kst.classList.add('playing');
var kpb = kst.querySelector('.zk-playbtn');
if (kpb) kpb.style.display = 'none';
keepVid.el.__zkKey = keepVid.key;
kst.appendChild(keepVid.el);
try { keepVid.el.currentTime = keepVid.t; } catch (e) {}
if (keepVid.playing) { try { keepVid.el.play(); } catch (e) {} }
inlineEl = keepVid.el;
} else {
try { keepVid.el.pause(); } catch (e) {}
inlineEl = null;
}
}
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
progScroll = Date.now() + 250;
var nb = bodyEl.getBoundingClientRect().top;
bodyEl.scrollTop += (el.getBoundingClientRect().top - nb) - anchorOff;
}
}
if (savedView && Date.now() < viewUntil) applyView(savedView);
paintJump();
}
function paintMute() {
if (!wrap) return;
var b = wrap.querySelector('.zk-mute');
if (!b) return;
b.textContent = muted ? '🔕' : '🔔';
b.setAttribute('aria-label', muted ? 'تشغيل الصوت' : 'كتم الصوت');
}
function fitViewport() {
var vv = window.visualViewport;
var h = vv && vv.height ? Math.round(vv.height) : 0;
var t = vv && typeof vv.offsetTop === 'number' ? Math.round(vv.offsetTop) : 0;
if (!h) { h = window.innerHeight; t = 0; }
if (!(h > 0)) return;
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
var fitTimer = null;
function startFitWatch() {
stopFitWatch();
fitTimer = setInterval(fitViewport, 700);
}
function stopFitWatch() {
if (fitTimer) { clearInterval(fitTimer); fitTimer = null; }
}
function settleViewport() {
fitViewport();
requestAnimationFrame(fitViewport);
[80, 200, 400, 700].forEach(function (ms) { setTimeout(fitViewport, ms); });
}
function typed() {
if (!wrap || !inputEl) return;
var bar = wrap.querySelector('.zk-bar');
if (bar) bar.classList.toggle('typed', !!(inputEl.value || '').trim());
}
function grow() {
if (!inputEl) return;
inputEl.style.height = 'auto';
inputEl.style.height = Math.min(inputEl.scrollHeight, 96) + 'px';
}
function diagTap() {
var now = Date.now();
if (now - diagTapT > 1500) diagTap = 0;
diagTapT = now;
diagTap++;
if (diagTap >= 3) { diagTap = 0; toggleDiag(); }
}
function refreshChat() {
if (!open || !bodyEl) return;
var btn = wrap.querySelector('.zk-refresh');
if (btn) { btn.classList.add('spin'); btn.disabled = true; }
var done = function () {
if (btn) { btn.classList.remove('spin'); btn.disabled = false; }
render();
toBottom();
keepFocus();
};
var jobs = [recent(), tgPoll()];
if (typeof loadAll === 'function') jobs.push(loadAll());
Promise.all(jobs.map(function (j) { return Promise.resolve(j).catch(function () {}); }))
.then(done, done);
}
function build() {
injectStyle();
wrap = document.createElement('div');
wrap.className = 'zk-wrap';
wrap.innerHTML =
'<div class="zk-head">' +
'<button class="zk-exit" type="button"><span class="zk-arrow">→</span> رجوع للصفحة</button>' +
'<button class="zk-mute" type="button"></button>' +
'<span class="zk-build">' + VER + '</span>' +
'<button class="zk-refresh" type="button" aria-label="تحديث المحادثة">↻</button>' +
'</div>' +
'<div class="zk-body"></div>' +
'<div class="zk-foot">' +
'<div class="zk-pres"></div>' +
'<div class="zk-bar">' +
'<textarea class="zk-input" rows="1" placeholder="رسالة"></textarea>' +
'<button class="zk-send" type="button" aria-label="إرسال">➤</button>' +
'<button class="zk-mic" type="button" aria-label="تسجيل صوتي"><span class="zk-mic-i"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg></span><span class="zk-stop-i">■</span></button>' +
'<div class="zk-rec"><span class="zk-rec-dot"></span><span class="zk-rec-t"></span><button type="button" class="zk-rec-x">إلغاء</button></div>' +
'<button class="zk-clip" type="button" aria-label="إرفاق"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l9.3-9.3a3.7 3.7 0 0 1 5.2 5.2l-9.3 9.3a1.85 1.85 0 0 1-2.6-2.6l8.6-8.6"/></svg></button>' +
'<div class="zk-sheet"><label class="zk-sh"><span class="zk-sh-i">🖼️</span> المعرض<input class="zk-file zk-file-img" type="file" accept="image/*,video/*,audio/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"></label>' +
'<label class="zk-sh"><span class="zk-sh-i">📄</span> ملف<input class="zk-file zk-file-any" type="file"></label></div>' +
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
(function () {
var head = wrap.querySelector('.zk-head');
if (head) head.addEventListener('click', function (e) {
if (e.target && e.target.closest && e.target.closest('button') && !e.target.closest('.zk-build')) return;
diagTap();
});
})();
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
if (role !== 'her') return;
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
cancelAll();
closeChat(false);
});
})();
(function () {
var sb = wrap.querySelector('.zk-send');
sb.addEventListener('pointerdown', function (e) { e.preventDefault(); });
sb.addEventListener('mousedown', function (e) { e.preventDefault(); });
sb.addEventListener('click', function () { send(); });
})();
wrap.querySelector('.zk-mute').addEventListener('click', toggleMute);
var rf = wrap.querySelector('.zk-refresh');
if (rf) rf.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); refreshChat(); });
inputEl.addEventListener('input', function () { grow(); typed(); noteTyping(); pingType(); if (atBottom) pin(); });
typed();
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
function migrate(k, v) {
var txt = String(v.text || '').slice(0, 2000);
var at = v.at || Date.now();
var from = v.from === 'him' ? 'him' : 'her';
return encText(txt).then(function (e) {
if (e) {
var rec = { from: from, at: at, iv: e.iv, ct: e.ct };
mirror(k, rec);
fetch(w(writeUrl() + '/' + k + '.json'), {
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
if (j && /^(img|vid|aud|file|tgimg|tgvid|tgaud|tgfile)$/.test(String(j.t || '')) && (j.id || j.fid)) {
base.kind = j.t;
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
return Promise.all(keys.map(function (k) {
return rowGet(k).then(function (hit) {
if (hit) return hit;
return toRow(k, d[k]).then(function (row) { rowPut(k, row); return row; });
});
})).then(function (list) {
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
var one = function (u) {
var ac = null, to = null;
try { ac = new AbortController(); to = setTimeout(function () { try { ac.abort(); } catch (e) {} }, 45000); } catch (e) { ac = null; }
return fetch(u, { cache: 'no-store', signal: ac ? ac.signal : undefined })
.then(function (r) { return r.ok ? r.json() : null; })
.catch(function () { return null; })
.then(function (v) { if (to) clearTimeout(to); if (!v) { try { diagEv('read-empty:' + String(u).slice(-40)); } catch (e) {} } return v; });
};
var lu = legacyUrl();
var CAP = '?orderBy=' + encodeURIComponent('"$key"') + '&limitToLast=600';
var jobs = [one(chatUrl() + '.json' + CAP), one(backupUrl() + '.json' + CAP),
one(writeUrl() + '.json' + CAP), one(reemaUrl() + '.json'), one(reemaBackupUrl() + '.json')];
if (lu) jobs.push(one(lu + '.json'));
return Promise.all(jobs).then(function (both) {
var main = both[0] || {}, back = both[1] || {}, canon = both[2] || {},
rema = both[3] || {}, remaB = both[4] || {}, old = both[5] || {}, all = {};
[main, back, canon, rema, remaB, old].forEach(function (src) {
Object.keys(src).forEach(function (k) { if (!all[k]) all[k] = src[k]; });
});
return collect(all).then(function (list) {
merge(list);
render();
return loadRead();
});
}).catch(function () {})
.then(function (r) {
if (rows.length >= 80) return r;
return fetch(chatUrl() + '.json?orderBy=' + encodeURIComponent('"$key"') + '&limitToLast=120', { cache: 'no-store' })
.then(function (x) { return x.ok ? x.json() : null; })
.then(function (d) {
if (!d) return r;
return collect(d).then(function (list) { merge(list); render(); return r; });
}).catch(function () { return r; });
});
}
var oldestKey = '', loadingOlder = false, hasMore = true;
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
var catchUpBusy = false;
var BACK_WINDOW = 6 * 60 * 60 * 1000;
var PAGE = 10, OLDER = 25;
function chatQuery() {
var sk = seenKey();
if (!sk) return '?orderBy=' + encodeURIComponent('"$key"') + '&limitToLast=' + PAGE;
return '?orderBy=' + encodeURIComponent('"$key"') + '&startAt=' + encodeURIComponent('"' + sk + '"') + '&limitToFirst=50';
}
function olderPage() {
if (loadingOlder || !slug) return Promise.resolve(false);
if (rows.length > shownCount) {
shownCount += 30;
render();
return Promise.resolve(true);
}
var ks = rows.map(function (r) { return r.k; }).sort();
var oldest = ks.length ? ks[0] : '';
if (!oldest) return Promise.resolve(false);
loadingOlder = true;
var url = chatUrl() + '.json?orderBy=' + encodeURIComponent('"$key"') + '&endAt=' + encodeURIComponent('"' + oldest + '"') + '&limitToLast=' + (OLDER + 1);
return fetch(url, { cache: 'no-store' })
.then(function (r) { return r.ok ? r.json() : null; })
.then(function (d) {
var keys = Object.keys(d || {}).filter(function (k) { return k !== oldest; });
if (!keys.length) { hasMore = false; loadingOlder = false; render(); return false; }
var sub = {};
keys.forEach(function (k) { sub[k] = d[k]; });
return collect(sub).then(function (list) {
var added = merge(list);
hasMore = added > 0;
loadingOlder = false;
render();
return added > 0;
});
})
.catch(function () { loadingOlder = false; return false; });
}
function catchUp() {
if (!open || !slug || catchUpBusy) return Promise.resolve(false);
catchUpBusy = true;
var ac = null, to = null;
try { ac = new AbortController(); to = setTimeout(function () { try { ac.abort(); } catch (e) {} }, 20000); } catch (e) { ac = null; }
var lu = legacyUrl();
var fetches = [fetch(chatUrl() + '.json' + chatQuery(), { cache: 'no-store', signal: ac ? ac.signal : undefined })
.then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })];
if (lu) fetches.push(fetch(lu + '.json', { cache: 'no-store', signal: ac ? ac.signal : undefined })
.then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }));
return Promise.all(fetches).then(function (parts) {
var d = parts[0] || {};
var ld = parts[1] || {};
Object.keys(ld).forEach(function (k) { if (!d[k]) d[k] = ld[k]; });
catchUpBusy = false;
if (!d || !Object.keys(d).length) return false;
return Promise.all(Object.keys(d).map(function (k) { return toRow(k, d[k]); })).then(function (list) {
var added = merge(list.filter(function (x) { return x; }));
if (added) { render(); saveRows(); }
Object.keys(d).forEach(setLastKey);
return added > 0;
});
}).catch(function () { catchUpBusy = false; return false; })
.then(function (r) { if (to) clearTimeout(to); catchUpBusy = false; return r; });
}
var TG_KINDS = {
photo: 'صورة', voice: 'رسالة صوتية', audio: 'ملف صوتي', video: 'فيديو',
video_note: 'فيديو', animation: 'صورة متحركة', document: 'ملف',
sticker: 'ملصق', location: 'موقع', contact: 'جهة اتصال', poll: 'استفتاء'
};
function tgMedia(msg) {
if (msg.photo && msg.photo.length) {
var ph = msg.photo[msg.photo.length - 1];
return { t: 'tgimg', fid: ph.file_id, w: ph.width || 0, h: ph.height || 0, mime: 'image/jpeg' };
}
if (msg.voice) return { t: 'tgaud', fid: msg.voice.file_id, dur: msg.voice.duration || 0, mime: msg.voice.mime_type || 'audio/ogg' };
if (msg.audio) return { t: 'tgaud', fid: msg.audio.file_id, dur: msg.audio.duration || 0, mime: msg.audio.mime_type || 'audio/mpeg' };
if (msg.video) return { t: 'tgvid', fid: msg.video.file_id, dur: msg.video.duration || 0, w: msg.video.width || 0, h: msg.video.height || 0, mime: msg.video.mime_type || 'video/mp4' };
if (msg.video_note) return { t: 'tgvid', fid: msg.video_note.file_id, dur: msg.video_note.duration || 0, w: msg.video_note.length || 0, h: msg.video_note.length || 0, mime: 'video/mp4' };
if (msg.animation) return { t: 'tgvid', fid: msg.animation.file_id, dur: msg.animation.duration || 0, w: msg.animation.width || 0, h: msg.animation.height || 0, mime: msg.animation.mime_type || 'video/mp4' };
if (msg.document) return { t: 'tgfile', fid: msg.document.file_id, name: msg.document.file_name || 'ملف', mime: msg.document.mime_type || '', size: msg.document.file_size || 0 };
if (msg.sticker && msg.sticker.file_id) return { t: 'tgfile', fid: msg.sticker.file_id, name: 'ملصق', mime: 'image/webp', size: 0 };
if (msg.venue) return { t: 'text', text: (msg.venue.title || msg.venue.address || 'مكان') };
if (msg.location) return { t: 'text', text: 'موقع: ' + msg.location.latitude + ', ' + msg.location.longitude };
if (msg.contact) return { t: 'text', text: 'جهة اتصال: ' + [msg.contact.first_name, msg.contact.last_name].filter(Boolean).join(' ') + (msg.contact.phone_number ? ' — ' + msg.contact.phone_number : '') };
if (msg.poll) return { t: 'text', text: 'استفتاء: ' + (msg.poll.question || '') };
if (msg.dice) return { t: 'text', text: '🎲 ' + (msg.dice.emoji || '') };
return null;
}
function tgPoll() {
if (!open || !cfg.token || !cfg.chatId) return Promise.resolve(0);
if (!tgOffReady) {
tgOffReady = true;
fetch(base() + '/students/tgoffset-' + CANON + '.json', { cache: 'no-store' })
.then(function (r) { return r.ok ? r.json() : null; })
.then(function (d) {
var at = (d && d.at) || 0;
if (at > (parseInt(localStorage.getItem(TG_OFF_KEY) || '0', 10) || 0)) {
try { localStorage.setItem(TG_OFF_KEY, String(at)); } catch (e) {}
}
}).catch(function () {});
}
var off = 0;
try { off = parseInt(localStorage.getItem(TG_OFF_KEY) || '0', 10) || 0; } catch (e) {}
var u = 'https://api.telegram.org/bot' + cfg.token + '/getUpdates?timeout=45&allowed_updates=%5B%22message%22%5D' + (off ? '&offset=' + off : '');
var ac = null, to = null;
try { ac = new AbortController(); to = setTimeout(function () { try { ac.abort(); } catch (e) {} }, 55000); } catch (e) { ac = null; }
return fetch(u, { cache: 'no-store', signal: ac ? ac.signal : undefined }).then(function (r) { if (to) clearTimeout(to); return r.ok ? r.json() : null; }).then(function (d) {
if (!d || !d.ok || !d.result || !d.result.length) return 0;
var last = 0, out = [];
d.result.forEach(function (up) {
var msg = up && up.message;
if (up.update_id > last) last = up.update_id;
if (!msg) return;
if (String(msg.chat && msg.chat.id) !== String(cfg.chatId)) return;
var at = (msg.date || 0) * 1000;
var k = String(at) + 'T' + msg.message_id;
var md = tgMedia(msg);
if (md && md.t === 'text') { out.push({ k: k, from: 'him', text: md.text, at: at }); md = null; }
var _t = msg.text ? String(msg.text).slice(0, 2000) : '';
if (_t) {
var dup = rows.some(function (r) { return r.text === _t && Math.abs((r.at || 0) - at) < 3000; });
if (dup) { if (up.update_id > last) last = up.update_id; return; }
}
if (msg.text) out.push({ k: k, from: 'him', text: _t, at: at });
if (md) out.push({ k: k, from: 'him', text: '', kind: md.t, media: md, at: at });
if (msg.caption) out.push({ k: k + 'C', from: 'him', text: String(msg.caption).slice(0, 2000), at: at + 1 });
if (!msg.text && !md && !msg.caption) {
var label = '';
Object.keys(TG_KINDS).forEach(function (t) { if (msg[t]) label = TG_KINDS[t]; });
out.push({ k: k, from: 'him', at: at, text: '📦 ' + (label || 'حاجة') + ' وصلت على تليجرام — مش بتتعرض هنا. افتحها من تليجرام.' });
}
});
var adv = function () {
if (!last) return;
try { localStorage.setItem(TG_OFF_KEY, String(last + 1)); } catch (e) {}
try {
fetch(w(base() + '/students/tgoffset-' + CANON + '.json'), {
method: 'PUT', headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ at: last + 1 })
}).catch(function () {});
} catch (e) {}
};
if (!out.length) { adv(); return 0; }
return Promise.all(out.map(function (m) {
if (!m.media) return Promise.resolve(m);
return tgUrl(m.media.fid).then(function (url) {
if (url) return m;
return { k: m.k, from: 'him', at: m.at, text: '📎 ' + (m.media.name || 'مرفق') + ' وصل على تليجرام بس مش قادر أوصله هنا — افتحه من تليجرام.' };
});
})).then(function (list) {
var wrote = merge(list);
if (wrote) { render(); beep('in'); markRead(false); }
var saves = list.map(function (m) {
var payload = m.media ? JSON.stringify(m.media) : String(m.text || '');
return encText(payload).then(function (e) {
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
return Promise.all(saves).then(function () { adv(); return wrote; });
});
}).catch(function () { return 0; });
}
function send(override) {
if (!inputEl) return;
var txt = String(override != null ? override : (inputEl.value || '')).trim();
if (!txt) return;
var at = Date.now() + serverOffset;
var k = String(at) + '-' + Math.random().toString(36).slice(2, 6);
if (override == null) { inputEl.value = ''; typed(); }
grow();
var rec = { k: k, from: role, text: txt.slice(0, 2000), at: at, state: 'sending' };
if (ctx && ctx.card) { rec.card = ctx.card; rec.cardTitle = ctx.title || ''; }
merge([rec]);
render();
beep('out');
lastKey = k;
sentAt = Date.now();
clearType();
setTimeout(clearType, 900);
render(true);
keepFocus();
writeOut(rec);
tgSendText(rec.text).then(function (ok) {
if (!ok) toast('الرسالة اتسجلت هنا، ونسخة تليجرام مش راحت.');
});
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
function pingType() {
if (!open || !slug || !typeUrl()) return;
var now = Date.now();
if (now - sentAt < 1500) return;
if (now - typePingAt < 1200) return;
typePingAt = now;
fetch(w(typeUrl() + '/' + device() + '.json'), {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ at: now })
}).catch(function () {});
if (typeIdle) clearTimeout(typeIdle);
typeIdle = setTimeout(clearType, 4000);
tgTyping();
}
var lastTypingAt = 0, lastTypeInput = 0, typeKeep = null;
function typeKeepTick() {
if (!open || role !== 'her') { if (typeKeep) { clearInterval(typeKeep); typeKeep = null; } return; }
if (Date.now() - lastTypeInput < 5000) tgTyping();
else if (typeKeep) { clearInterval(typeKeep); typeKeep = null; }
}
function noteTyping() {
if (role !== 'her') return;
lastTypeInput = Date.now();
tgTyping();
tgTypeBubble();
if (!typeKeep) typeKeep = setInterval(typeKeepTick, 3000);
}
var OWN_KEY = 'zk-own-msgs-v1';
function ownList() {
try { var l = JSON.parse(localStorage.getItem(OWN_KEY) || '[]'); return l && l.length ? l : []; } catch (e) { return []; }
}
function ownAdd(id) {
if (!id) return;
var l = ownList().filter(function (x) { return x && x.id !== id; });
l.push({ id: id, at: Date.now() });
try { localStorage.setItem(OWN_KEY, JSON.stringify(l.slice(-40))); } catch (e) {}
}
function ownHas(id) {
if (!id) return false;
var l = ownList();
for (var i = 0; i < l.length; i++) { if (l[i] && l[i].id === id) return true; }
return false;
}
function ownDrop(id) {
var l = ownList().filter(function (x) { return x && x.id !== id; });
try { localStorage.setItem(OWN_KEY, JSON.stringify(l)); } catch (e) {}
}
var typeMsgId = 0, typeMsgAt = 0, typeDelTimer = null, typeSending = false, typeKill = false;
var TYPE_MSG_KEY = 'zk-typemsg-v1';
function typeStored() {
try {
var o = JSON.parse(localStorage.getItem(TYPE_MSG_KEY) || 'null');
if (o && o.id) return { id: parseInt(o.id, 10) || 0, at: parseInt(o.at, 10) || 0 };
} catch (e) {}
return { id: 0, at: 0 };
}
function typeStore(id) {
try {
if (id) localStorage.setItem(TYPE_MSG_KEY, JSON.stringify({ id: id, at: Date.now() }));
else localStorage.removeItem(TYPE_MSG_KEY);
} catch (e) {}
}
function tgDel(id) {
if (!id || !cfg.token || !cfg.chatId) return;
if (!ownHas(id)) return;
fetch('https://api.telegram.org/bot' + cfg.token + '/deleteMessage', {
method: 'POST', headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ chat_id: cfg.chatId, message_id: id })
}).catch(function () {});
}
function tgTypeBubble() {
if (role !== 'her' || !cfg.token || !cfg.chatId) return;
var api = 'https://api.telegram.org/bot' + cfg.token;
if (typeDelTimer) { clearTimeout(typeDelTimer); typeDelTimer = null; }
if (!typeMsgId) {
var st = typeStored();
if (st.id) { typeMsgId = st.id; typeMsgAt = st.at || 0; }
}
if (!typeMsgId) {
if (typeSending) { typeDelTimer = setTimeout(tgTypeClear, 8000); return; }
typeSending = true;
fetch(api + '/sendMessage', {
method: 'POST', headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ chat_id: cfg.chatId, text: '✍️ بتكتب…', disable_notification: true })
}).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
typeSending = false;
if (!j || !j.ok || !j.result) return;
if (typeKill) { typeKill = false; ownAdd(j.result.message_id); tgDel(j.result.message_id); ownDrop(j.result.message_id); return; }
typeMsgId = j.result.message_id;
typeMsgAt = Date.now();
ownAdd(typeMsgId);
typeStore(typeMsgId);
}).catch(function () { typeSending = false; });
} else if (!ownHas(typeMsgId)) {
typeMsgId = 0; typeStore(0);
typeDelTimer = setTimeout(tgTypeClear, 8000);
return;
} else if (Date.now() - typeMsgAt > 4000) {
typeMsgAt = Date.now();
typeStore(typeMsgId);
fetch(api + '/editMessageText', {
method: 'POST', headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ chat_id: cfg.chatId, message_id: typeMsgId, text: '✍️ بتكتب…', disable_notification: true })
}).catch(function () {});
}
typeDelTimer = setTimeout(tgTypeClear, 8000);
}
function tgTypeClear() {
var id = typeMsgId || typeStored().id;
typeMsgId = 0;
typeStore(0);
if (id && !ownHas(id)) id = 0;
if (typeDelTimer) { clearTimeout(typeDelTimer); typeDelTimer = null; }
if (typeSending) { typeKill = true; return; }
tgDel(id);
if (id) ownDrop(id);
}
function tgTypeSweep() {
var st = typeStored();
if (!st.id) return;
if (!ownHas(st.id)) { typeStore(0); return; }
if (Date.now() - st.at > 20000) { typeStore(0); ownDrop(st.id); tgDel(st.id); }
else typeMsgId = st.id;
}
var PRES_STATE = 'zk-pres-state-v1', PRES_MSG = 'zk-pres-msg-v1', presOff = null;
function tgStatus(on) {
if (role !== 'her' || !cfg.token || !cfg.chatId) return;
var want = on ? 'on' : 'off', last = '';
try { last = localStorage.getItem(PRES_STATE) || ''; } catch (e) {}
if (last === want) return;
try { localStorage.setItem(PRES_STATE, want); } catch (e) {}
var text = on ? '🟢 أونلاين' : '⚪ أوفلاين';
var mid = 0;
try { mid = parseInt(localStorage.getItem(PRES_MSG) || '0', 10) || 0; } catch (e) { mid = 0; }
var api = 'https://api.telegram.org/bot' + cfg.token;
var post = function () {
fetch(api + '/sendMessage', {
method: 'POST', headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ chat_id: cfg.chatId, text: text, disable_notification: true })
}).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
if (!j || !j.ok || !j.result) return;
ownAdd(j.result.message_id);
try { localStorage.setItem(PRES_MSG, String(j.result.message_id)); } catch (e) {}
fetch(api + '/pinChatMessage', {
method: 'POST', headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ chat_id: cfg.chatId, message_id: j.result.message_id, disable_notification: true })
}).catch(function () {});
}).catch(function () {});
};
if (!mid || !ownHas(mid)) { post(); return; }
fetch(api + '/editMessageText', {
method: 'POST', headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ chat_id: cfg.chatId, message_id: mid, text: text, disable_notification: true })
}).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
if (j && j.ok) return;
try { localStorage.removeItem(PRES_MSG); } catch (e) {}
post();
}).catch(function () {});
}
function presShow() {
if (presOff) { clearTimeout(presOff); presOff = null; }
tgStatus(true);
}
function presHide() {
if (presOff) clearTimeout(presOff);
presOff = setTimeout(function () { presOff = null; tgStatus(false); }, 12000);
}
function tgTyping() {
if (role !== 'her' || !cfg.token || !cfg.chatId) return;
var now = Date.now();
if (now - lastTypingAt < 3000) return;
lastTypingAt = now;
try {
fetch('https://api.telegram.org/bot' + cfg.token + '/sendChatAction', {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ chat_id: cfg.chatId, action: 'typing' })
}).catch(function () {});
} catch (e) {}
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
function applyType(d) {
var now = Date.now(), mine = device(), on = false;
if (d) {
Object.keys(d).forEach(function (k) {
var v = d[k];
if (k === mine || !v || !v.at) return;
if (now - v.at < TYPE_TTL) on = true;
});
}
if (on !== typing) { typing = on; render(); }
}
function openTypeStream() { attachTypeRead(); }
function closeTypeStream() {}
function openReadStream() { attachTypeRead(); }
function closeReadStream() {}
var PRES_EVERY = 30000, PRES_TTL = 90000;
function presPing() {
if (!open || !slug || !typeUrl()) return;
try {
fetch(w(typeUrl() + '/p-' + device() + '.json'), {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ at: Date.now() })
}).catch(function () {});
} catch (e) {}
}
function presStart() {
presPing();
if (presTimer) clearInterval(presTimer);
presTimer = setInterval(function () {
if (document.visibilityState === 'hidden') return;
presPing();
}, PRES_EVERY);
}
function presStop() { if (presTimer) { clearInterval(presTimer); presTimer = null; } }
function paintPres() {
if (!presLineEl) {
presLineEl = wrap ? wrap.querySelector('.zk-pres') : null;
if (!presLineEl) return;
}
var txt = typing ? '✍️ بتكتب…' : (peerOn ? '🟢 أونلاين' : '⚪ أوفلاين');
if (presLineEl.textContent !== txt) presLineEl.textContent = txt;
}
function startTypeWatch() { attachTypeRead(); presStart(); }
function stopTypeWatch() {}
function nearBottom() { return !bodyEl || atBottom; }
function pin() { if (bodyEl) { progScroll = Date.now() + 250; bodyEl.scrollTop = bodyEl.scrollHeight; } }
function onBodyScroll() {
if (!bodyEl) return;
pauseInlineIfHidden();
if (Date.now() < progScroll) return;
atBottom = (bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight) < 80;
var nowT = Date.now();
if (nowT - viewSaveT > 400) { viewSaveT = nowT; saveView(); }
if (atBottom && pendingNew) { pendingNew = false; paintJump(); }
if (bodyEl.scrollTop < 60 && hasMore && !loadingOlder && rows.length) olderPage();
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
function writeOut(rec, quiet) {
var txt = rec.text, k = rec.k, at = rec.at;
if (rec.from === 'her') tgTypeClear();
var tgText = txt;
var put = encText(txt).then(function (e) {
if (!e) return false;
var body = { from: rec.from, at: at, iv: e.iv, ct: e.ct };
if (rec.card) { body.card = rec.card; body.cardTitle = rec.cardTitle || ''; }
mirror(k, body);
var pac = null, pto = null;
try { pac = new AbortController(); pto = setTimeout(function () { try { pac.abort(); } catch (e) {} }, 6000); } catch (e) { pac = null; }
return fetch(w(writeUrl() + '/' + k + '.json'), {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(body),
signal: pac ? pac.signal : undefined
}).then(function (r) { if (pto) clearTimeout(pto); return !!(r && r.ok); })
.catch(function () { if (pto) clearTimeout(pto); return false; });
}).catch(function () { return false; });
put.then(function (ok) {
if (ok && reloadPending) { reloadPending = false; setTimeout(reloadNow, 900); }
var row = rowByKey(k);
if (row) row.state = ok ? 'sent' : 'failed';
if (ok) failDrop(k);
else failAdd({ k: k, text: txt, at: at, card: rec.card || '', cardTitle: rec.cardTitle || '' });
render();
if (!ok) scheduleRetry();
});
if (rec.from === 'her' && cfg.token && cfg.chatId) {
fetch('https://api.telegram.org/bot' + cfg.token + '/sendMessage', {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ chat_id: cfg.chatId, text: tgText, disable_web_page_preview: true })
}).catch(function () {});
}
}
var retryTimer = null, retryStep = 0;
function scheduleRetry() {
if (retryTimer) return;
if (!failList().length) { retryStep = 0; return; }
var wait = [5000, 15000, 60000][Math.min(retryStep, 2)];
retryTimer = setTimeout(function () {
retryTimer = null;
retryStep = Math.min(retryStep + 1, 2);
var list = failList();
if (!list.length) { retryStep = 0; return; }
if (document.visibilityState === 'hidden' || !navigator.onLine) { scheduleRetry(); return; }
var f = list[0];
var row = rowByKey(f.k);
if (row) row.state = 'sending';
failDrop(f.k);
render();
writeOut({ k: f.k, from: role, text: f.text, at: f.at, card: f.card, cardTitle: f.cardTitle }, true);
setTimeout(scheduleRetry, 4000);
}, wait);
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
function paintCtx() {
return;
}
var esLast = 0, hideTimer = null, esOn = false;
var SEEN_KEY = 'zk-lastkey-v1', ROWS_KEY = 'zk-rows-v1';
function ck(base) { return base + ':' + (slug || '_'); }
function seenKey() { try { return localStorage.getItem(ck(SEEN_KEY)) || ''; } catch (e) { return ''; } }
function keyTs(k) {
var t = parseInt(String(k || '').slice(0, 13), 10);
return (isFinite(t) && t > 1000000000000) ? t : 0;
}
function lastKeyTs() { return keyTs(seenKey()); }
function setLastKey(k) {
var a = keyTs(k);
if (!a) return;
var cur = seenKey();
var b = keyTs(cur);
if (!b || a > b || (a === b && String(k) > String(cur))) {
try { localStorage.setItem(ck(SEEN_KEY), k); } catch (e) {}
}
}
function saveRows() {
try {
var tail = rows.slice(-80).map(function (r) {
return { k: r.k, from: r.from, at: r.at, text: r.text || '', kind: r.kind || '', media: r.media || null };
});
localStorage.setItem(ck(ROWS_KEY), JSON.stringify(tail));
} catch (e) {}
}
function restoreRows() {
try {
var raw = localStorage.getItem(ck(ROWS_KEY));
if (!raw) return false;
var list = JSON.parse(raw);
if (!list || !list.length) return false;
merge(list);
render();
return true;
} catch (e) { return false; }
}
var VIEW_KEY = 'zk-view-v1';
function viewStore() { return ck(VIEW_KEY); }
function saveView(opened, fromMetrics) {
if (!bodyEl) return;
try {
var bTop = bodyEl.getBoundingClientRect().top;
var ak = '', ao = 0;
for (var a = 0; a < bodyEl.children.length; a++) {
var ar = bodyEl.children[a].getBoundingClientRect();
if (ar.bottom > bTop) {
ak = bodyEl.children[a].getAttribute('data-k') || '';
ao = Math.round(ar.top - bTop);
break;
}
}
var gap = bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight;
var bot = fromMetrics ? (gap < 80) : !!atBottom;
localStorage.setItem(viewStore(), JSON.stringify({
t: Date.now(), st: Math.round(bodyEl.scrollTop), ak: ak, ao: ao,
bot: bot, op: opened === false ? false : true
}));
} catch (e) {}
}
function readView() {
try {
var raw = localStorage.getItem(viewStore());
if (!raw) return null;
var v = JSON.parse(raw);
return (v && v.t) ? v : null;
} catch (e) { return null; }
}
function applyView(v) {
if (!bodyEl || !v) return false;
if (v.bot) { atBottom = true; pin(); return true; }
progScroll = Date.now() + 250;
atBottom = false;
var el = v.ak ? bodyEl.querySelector('[data-k="' + v.ak + '"]') : null;
if (el) {
var nb = bodyEl.getBoundingClientRect().top;
bodyEl.scrollTop += (el.getBoundingClientRect().top - nb) - (v.ao || 0);
} else if (v.st) {
bodyEl.scrollTop = v.st;
}
return true;
}
function recent() {
return fetch(chatUrl() + '.json?orderBy=' + encodeURIComponent('"$key"') + '&limitToLast=20', { cache: 'no-store' })
.then(function (r) { return r.ok ? r.json() : null; })
.then(function (d) {
if (!d) return false;
return Promise.all(Object.keys(d).map(function (k) { return toRow(k, d[k]); })).then(function (list) {
var added = merge(list.filter(function (x) { return x; }));
if (added) render();
Object.keys(d).forEach(setLastKey);
saveRows();
return true;
});
}).catch(function () { return false; });
}
function goIdle(why) {
diagEv('idle:' + (why || ''));
try { if (sdb) sdb.goOffline(); } catch (e) {}
esOn = false;
}
function goLive(why) {
try { if (sdb) sdb.goOnline(); } catch (e) {}
diagEv('live:' + (why || ''));
}
var DIAG_KEY = 'zk_diag';
var diagOn = false;
try { diagOn = localStorage.getItem(DIAG_KEY) === '1'; } catch (e) {}
try { if (/[?&]diag=1/.test(location.search)) diagOn = true; } catch (e) {}
var diagEvs = [], diagMsgs = [], diagSdk = [], diagEl = null, diagTap = 0, diagTapT = 0;
function decodeNote() {
if (!decodeTries) return '';
return 'فك التشفير: ' + (decodeTries - decodeFails) + ' نجح من ' + decodeTries + (decodeFails ? ' · ' + decodeFails + ' فشل' : '');
}
function diagEv(t) {
diagEvs.push({ t: Date.now(), s: String(t).slice(0, 70) });
if (diagEvs.length > 15) diagEvs.shift();
if (diagOn) paintDiag();
}
function diagMsg(k, row, src, t0) {
var t1 = (window.performance && performance.now) ? performance.now() : 0;
diagMsgs.push({
k: String(k).slice(0, 24), src: src, at: row.at || 0,
lat: row.at ? (Date.now() + serverOffset - row.at) : -1,
dec: Math.round(t1 - (t0 || t1)), vis: document.visibilityState
});
if (diagMsgs.length > 10) diagMsgs.shift();
if (diagOn) paintDiag();
}
(function hookSdkLog() {
try {
var ol = console.log;
console.log = function () {
try {
var line = [].slice.call(arguments).join(' ');
if (/websocket|longpoll|long-poll|reconnect|connection lost|disconnect/i.test(line)) {
diagSdk.push({ t: Date.now(), s: line.slice(0, 140) });
if (diagSdk.length > 40) diagSdk.shift();
}
} catch (e) {}
return ol.apply(console, arguments);
};
} catch (e) {}
})();
function netInfo() {
var c = navigator.connection || navigator.mozConnection || {};
return {
type: c.effectiveType || '-', rtt: (c.rtt == null ? '-' : c.rtt),
down: (c.downlink == null ? '-' : c.downlink), save: !!c.saveData,
online: navigator.onLine
};
}
function transport() {
var lp = false;
try {
performance.getEntriesByType('resource').forEach(function (e) {
if (e.name.indexOf('/.lp?') > -1 && (Date.now() - e.startTime) < 120000) lp = true;
});
} catch (e) {}
return lp ? 'LP' : 'WS';
}
function diagText() {
var L = [];
L.push('zk diag ' + VER + ' ' + new Date().toISOString());
L.push('conn=' + (connOn ? 'up' : 'down') + ' down=' + (downSince ? Math.round((Date.now() - downSince) / 1000) + 's' : '-') +
' transport=' + transport() + ' offset=' + Math.round(serverOffset / 1000) + 's');
var n = netInfo();
L.push('net ' + n.type + ' rtt=' + n.rtt + ' down=' + n.down + ' save=' + n.save + ' online=' + n.online +
' vis=' + document.visibilityState + ' discarded=' + (document.wasDiscarded ? 1 : 0));
L.push('ua ' + String(navigator.userAgent).slice(0, 70));
L.push('-- events (oldest first)');
diagEvs.forEach(function (e) { L.push(new Date(e.t).toISOString().slice(11, 19) + ' ' + e.s); });
L.push('-- last msgs');
diagMsgs.forEach(function (m) {
L.push(new Date(m.at || Date.now()).toISOString().slice(11, 19) + ' ' + m.src + ' lat=' + m.lat + 'ms dec=' + m.dec + 'ms ' + m.vis + ' ' + m.k);
});
L.push('-- sdk log');
diagSdk.slice(-15).forEach(function (e) { L.push(new Date(e.t).toISOString().slice(11, 19) + ' ' + e.s); });
var out = L.join('\n');
return out.length > 3900 ? out.slice(0, 3900) : out;
}
function paintDiag() {
if (!diagOn) {
if (diagEl && diagEl.parentNode) diagEl.parentNode.removeChild(diagEl);
diagEl = null;
return;
}
if (!diagEl) {
diagEl = document.createElement('div');
diagEl.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:400;max-width:92vw;max-height:44vh;overflow:auto;' +
'background:rgba(10,25,40,.94);color:#dff;font:11px/1.5 ui-monospace,monospace;direction:ltr;text-align:left;' +
'padding:8px 10px;border-radius:10px;white-space:pre-wrap;word-break:break-word';
var bar = document.createElement('div');
var cp = document.createElement('button');
cp.type = 'button';
cp.textContent = 'copy';
cp.style.cssText = 'font:inherit;margin-bottom:6px;padding:3px 10px;border-radius:6px;border:0;background:#2a6;color:#fff';
cp.addEventListener('click', function (e) {
e.stopPropagation();
var txt = diagText();
try {
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(txt).then(function () { cp.textContent = 'copied'; }, function () { cp.textContent = 'copy failed'; });
return;
}
} catch (x) {}
var ta = document.createElement('textarea');
ta.value = txt;
document.body.appendChild(ta);
ta.select();
try { document.execCommand('copy'); cp.textContent = 'copied'; } catch (y) { cp.textContent = 'copy failed'; }
ta.remove();
});
bar.appendChild(cp);
diagEl.appendChild(bar);
var pre = document.createElement('div');
pre.className = 'zk-diag-body';
diagEl.appendChild(pre);
document.body.appendChild(diagEl);
}
var b = diagEl.querySelector('.zk-diag-body');
if (b) b.textContent = diagText();
}
function toggleDiag() {
diagOn = !diagOn;
try { localStorage.setItem(DIAG_KEY, diagOn ? '1' : '0'); } catch (e) {}
paintDiag();
if (diagOn) diagEv('diag:on');
}
function connWatch() {
if (!sdb || connRef) return;
connRef = sdb.ref('.info/connected');
connRef.on('value', function (snap) {
var c = !!snap.val();
if (c !== connOn) {
connOn = c;
diagEv('conn:' + (c ? 'up' : 'down'));
if (c) { downSince = 0; kickGap = 5000; } else { downSince = Date.now(); }
paintDiag();
}
});
sdb.ref('.info/serverTimeOffset').on('value', function (snap) {
serverOffset = parseInt(snap.val(), 10) || 0;
});
if (!wakeTimer) wakeTimer = setInterval(connTick, 2000);
}
function kick(why) {
if (!sdb) return;
if (Date.now() - lastKick < kickGap) return;
lastKick = Date.now();
kickGap = Math.min(kickGap * 2, 30000);
diagEv('kick:' + (why || ''));
try { sdb.goOffline(); sdb.goOnline(); } catch (e) {}
}
var probeGap = 30000;
function probe(ms) {
return new Promise(function (res) {
if (!sdb || !slug) return res(-2);
var done = false, t0 = Date.now();
var to = setTimeout(function () { if (!done) { done = true; res(-1); } }, ms || 2000);
try {
sdb.ref('students/chat-' + slug).orderByKey().limitToLast(1).get().then(function () {
if (done) return; done = true; clearTimeout(to); res(Date.now() - t0);
}).catch(function () { if (done) return; done = true; clearTimeout(to); res(-2); });
} catch (e) { if (!done) { done = true; clearTimeout(to); res(-2); } }
});
}
var probeAt = 0, probeBusy = false;
function connTick() {
if (!open || document.visibilityState !== 'visible' || !navigator.onLine) return;
if (!connOn && downSince && (Date.now() - downSince) > 3000) kick('down');
if (connOn && !probeBusy && (Date.now() - probeAt) > probeGap) {
probeAt = Date.now();
probeBusy = true;
probe(2000).then(function (ms) {
probeBusy = false;
diagEv('probe:' + ms);
if (ms >= 0) probeGap = Math.min(Math.round(probeGap * 1.6), 120000);
else if (ms === -1) { probeGap = 30000; kick('probe'); }
else probeGap = Math.min(Math.round(probeGap * 1.6), 120000);
});
}
}
function wake(reason) {
if (!open) return;
var hid = 0;
try { hid = window.__zkHiddenAt ? (Date.now() - window.__zkHiddenAt) : 0; } catch (e) {}
window.__zkHiddenAt = 0;
kickGap = 5000;
probeGap = 30000;
diagEv('wake:' + reason + (hid ? ' hidden=' + Math.round(hid / 1000) + 's' : ''));
goLive(reason);
if (hid > 60000 || !connOn) kick('wake');
else probe(2000).then(function (ms) { if (ms < 0) kick('wake-probe'); });
if (hid > 15000) catchUp();
}
function attachTypeRead() {
if (!sdb || !slug) return;
if (!typeRef) {
typeRef = sdb.ref('students/chattype-' + slug);
typeRef.on('value', function (snap) {
var d = snap.val() || {}, now = Date.now(), mine = device(), on = false, pa = 0;
Object.keys(d).forEach(function (k) {
var v = d[k];
if (!v || !v.at) return;
if (k === 'p-' + mine) return;
if (k.indexOf('p-') === 0) { if (v.at > pa) pa = v.at; return; }
if (k === mine) return;
if (now - v.at < TYPE_TTL) on = true;
});
peerAt = pa;
var po = pa > 0 && (now - pa) < PRES_TTL;
if (po !== peerOn) { peerOn = po; paintPres(); }
if (on) lastTypeAt = Date.now();
if (on !== typing) { typing = on; render(); paintPres(); }
armTypeTimer();
});
}
if (!readRefObj && role === 'him') {
readRefObj = sdb.ref('students/chatread-' + slug);
readRefObj.on('value', function (snap) {
var v = snap.val() || {};
var at = (typeof v === 'number') ? v : (v.at || 0);
if (at !== readAt) { readAt = at; render(); }
});
}
}
function armTypeTimer() {
if (typeTimer) clearTimeout(typeTimer);
typeTimer = setTimeout(function () {
typeTimer = null;
if (!typing) return;
if (Date.now() - lastTypeAt >= 6000) { typing = false; render(); paintPres(); }
else armTypeTimer();
}, 6000);
}
function countBytes(n) {
try {
var v = (parseInt(localStorage.getItem('zk_bytes') || '0', 10) || 0) + (n || 0);
localStorage.setItem('zk_bytes', String(v));
} catch (e) {}
}
var sdkApp = null, sdkRef = null, sdkLoading = false, sdkTry = 0, sdkTimer = null;
var sdb = null, connRef = null, connOn = false, downSince = 0;
var lastKick = 0, kickGap = 5000, serverOffset = 0, initialDone = false;
var typeRef = null, readRefObj = null, typeTimer = null, lastTypeAt = 0;
var wakeTimer = null, probeBusy = false;
function loadScriptOnce(src) {
return new Promise(function (res, rej) {
var sc = document.createElement('script');
sc.src = src;
sc.async = true;
sc.onload = function () { res(true); };
sc.onerror = function () { rej(new Error('load')); };
document.head.appendChild(sc);
});
}
function sdkLoad() {
if (window.firebase && window.firebase.database) return Promise.resolve(true);
if (sdkLoading) return Promise.resolve(false);
sdkLoading = true;
return loadScriptOnce('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js')
.then(function () { return loadScriptOnce('https://www.gstatic.com/firebasejs/10.12.2/firebase-database-compat.js'); })
.then(function () { sdkLoading = false; return !!(window.firebase && window.firebase.database); })
.catch(function () { sdkLoading = false; return false; });
}
function applyRecord(k, v, src) {
if (!k || !v) return;
var t0 = (window.performance && performance.now) ? performance.now() : 0;
toRow(k, v).then(function (row) {
if (!row) return;
var added = merge([row]);
setLastKey(k);
if (added) {
render();
saveRows();
diagMsg(k, row, src || 'live', t0);
if (row.from !== role) { beep('in'); markRead(false); }
}
});
}
function openChatStream() {
if (!open || !slug || !base() || sdkRef) return;
if (document.visibilityState === 'hidden' || !navigator.onLine) return;
sdkLoad().then(function (ok) {
if (!ok) {
if (sdkTry < 3 && open) {
var waitSdk = [2000, 8000, 30000][sdkTry];
sdkTry++;
if (sdkTimer) clearTimeout(sdkTimer);
sdkTimer = setTimeout(function () { sdkTimer = null; openChatStream(); }, waitSdk);
}
try { console.log('[zk] firebase sdk unavailable; retry ' + sdkTry); } catch (e) {}
return;
}
sdkTry = 0;
if (!open || sdkRef) return;
try {
if (!sdkApp) sdkApp = firebase.initializeApp({ databaseURL: base() });
sdb = sdkApp.database();
var ref = sdb.ref('students/chat-' + slug);
var t = lastKeyTs();
var sk0 = seenKey();
var q = sk0 ? ref.orderByKey().startAt(sk0).limitToFirst(50) : ref.orderByKey().limitToLast(PAGE);
sdkRef = q;
esOn = true;
esLast = Date.now();
try { console.log('[zk] sdk listen ' + (t ? 'startAt ' + (t - BACK_WINDOW) : 'limitToLast 30')); } catch (e2) {}
initialDone = false;
q.once('value').then(function () { initialDone = true; }).catch(function () { initialDone = true; });
q.on('child_added', function (snap) {
esLast = Date.now();
applyRecord(snap.key, snap.val(), initialDone ? 'live' : 'initial');
});
q.on('child_changed', function (snap) {
esLast = Date.now();
applyRecord(snap.key, snap.val(), 'live');
});
connWatch();
attachTypeRead();
} catch (e) {
sdkRef = null;
try { console.log('[zk] sdk attach failed: ' + e); } catch (x) {}
}
});
}
function reportVer() {
if (!slug || !base()) return;
var tag = device() + '-v' + String(VER).replace(/\./g, '_');
try {
fetch(w(typeUrl() + '/' + tag + '.json'), {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ at: 0 })
}).catch(function () {});
} catch (e) {}
}
var updAt = 0, reloadPending = false;
function reloadNow() {
try {
var u = new URL(location.href);
u.searchParams.set('r', String(Date.now()));
location.replace(u.toString());
} catch (e) { try { location.reload(); } catch (e2) {} }
}
function checkVersion() {
var now = Date.now();
if (now - updAt < 60000) return;
updAt = now;
var dir = location.pathname.replace(/[^/]*$/, '');
var urls = [dir + 'index.html?ts=' + now, '/study-exam/study-admin/index.html?ts=' + now];
var get = function (i) {
if (i >= urls.length) return Promise.resolve('');
return fetch(urls[i], { cache: 'no-store' })
.then(function (r) { return r.ok ? r.text() : get(i + 1); })
.catch(function () { return get(i + 1); });
};
get(0)
.then(function (t) {
var m = /LATEST\s*=\s*'([0-9.]+)'/.exec(String(t || ''));
if (!m) return;
var latest = m[1];
window.__zkLatest = latest;
if (latest === VER) return;
if (inputEl && String(inputEl.value || '').trim()) { reloadPending = true; return; }
reloadNow();
}).catch(function () {});
}
function startStream() {
restoreRows();
tgTypeSweep();
reportVer();
checkVersion();
setTimeout(paintPres, 60);
if (!window.__zkPresTick) {
window.__zkPresTick = setInterval(function () {
var po = peerAt > 0 && (Date.now() - peerAt) < PRES_TTL;
if (po !== peerOn) { peerOn = po; paintPres(); }
}, 15000);
}
paintDiag();
presShow();
catchUp();
openChatStream();
startTgWatch();
if (!window.__zkVis) {
window.__zkVis = true;
document.addEventListener('visibilitychange', function () {
if (document.visibilityState === 'hidden') {
window.__zkHiddenAt = Date.now();
diagEv('hidden');
presHide();
if (hideTimer) clearTimeout(hideTimer);
hideTimer = setTimeout(function () { hideTimer = null; goIdle('hidden180'); }, 180000);
} else {
if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
presShow();
checkVersion();
wake('visible');
}
});
document.addEventListener('freeze', function () { diagEv('freeze'); goIdle('freeze'); });
document.addEventListener('resume', function () { wake('resume'); });
window.addEventListener('pagehide', function () { diagEv('pagehide'); presStop(); tgStatus(false); tgTypeClear(); goIdle('pagehide'); });
window.addEventListener('pageshow', function () { wake('pageshow'); });
window.addEventListener('online', function () { diagEv('online'); wake('online'); retryStep = 0; scheduleRetry(); });
window.addEventListener('offline', function () { diagEv('offline'); goIdle('offline'); });
}
}
function stopPoll() {
if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
}
var tgLoopOn = false, tgFails = 0;
function startTgWatch() {
if (tgLoopOn) return;
tgLoopOn = true;
var loop = function () {
if (!open) { tgLoopOn = false; return; }
if (document.visibilityState !== 'visible') {
tgLoopOn = false;
if (tgTimer) clearTimeout(tgTimer);
tgTimer = setTimeout(function () { startTgWatch(); }, 30000);
return;
}
var t0 = Date.now();
tgPoll().then(function (n) {
tgFails = 0;
var spent = Date.now() - t0;
var wait = spent < 5000 ? (5000 - spent) : 300;
tgTimer = setTimeout(loop, wait);
}).catch(function () {
tgFails++;
tgTimer = setTimeout(loop, Math.min(5000 * tgFails, 30000));
});
};
loop();
}
function stopPoll() {
if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
}
function toggleMute() {
muted = !muted;
try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (e) {}
paintMute();
}
function slugLoading(c) {
var css = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483000;background:#fff;color:#111;font:14px/1.7 system-ui,-apple-system,Segoe UI,Tahoma;padding:14px 16px;text-align:center;box-shadow:0 -6px 24px rgba(0,0,0,.16)';
var el = document.createElement('div');
el.id = 'zk-slug-note';
el.style.cssText = css;
el.textContent = 'بجيب المحادثة…';
document.body.appendChild(el);
ensureSlug().then(function (s) {
try { el.remove(); } catch (e) {}
if (s) { slug = s; openChat(c); return; }
var e2 = document.createElement('div');
e2.id = 'zk-slug-note';
e2.style.cssText = css + ';color:#b00020';
e2.textContent = 'مش لاقي المحادثة. افتح اللينك اللي فيه ?student= مرة واحدة وهتتحفظ لوحدها.';
document.body.appendChild(e2);
setTimeout(function () { try { e2.remove(); } catch (e) {} }, 9000);
});
}
function openChat(c) {
if (open) { if (c) { ctx = c; paintCtx(); } return; }
slug = studentSlug();
if (!slug) {
slugLoading(c);
return;
}
open = true;
ctx = c || null;
build();
document.documentElement.classList.add('zk-lock');
try { history.pushState({ zk: 1 }, '', location.pathname + location.search); } catch (e) {}
savedView = readView();
viewUntil = savedView ? Date.now() + 2500 : 0;
shownCount = 15;
if (savedView && !savedView.bot) atBottom = false;
restoreRows();
render();
if (savedView && savedView.ak) {
var idx = -1;
for (var q = 0; q < rows.length; q++) { if (rows[q].k === savedView.ak) { idx = q; break; } }
if (idx >= 0) shownCount = Math.max(15, rows.length - idx + 2);
}
if (savedView) {
applyView(savedView);
requestAnimationFrame(function () { applyView(savedView); });
}
if (!rows.length && bodyEl) {
bodyEl.textContent = '';
var ph = document.createElement('div');
ph.className = 'zk-loading';
ph.style.cssText = 'text-align:center;font-size:13px;opacity:.6;padding:26px 10px';
ph.textContent = 'بجيب الرسايل…';
bodyEl.appendChild(ph);
}
(keyObj ? Promise.resolve() : deriveKey(KEY_CODE).then(function (k) { keyObj = k; })).then(function () {
startStream();
startTypeWatch();
clearType();
readType();
markRead(true);
failList().forEach(function (f) {
if (!rowByKey(f.k)) merge([{ k: f.k, from: role, text: f.text, at: f.at, state: 'failed', card: f.card, cardTitle: f.cardTitle }]);
});
render();
if (savedView) applyView(savedView);
setTimeout(function () {
if (!open || rows.length || !bodyEl) return;
bodyEl.textContent = '';
var box = document.createElement('div');
box.style.cssText = 'text-align:center;font-size:13px;opacity:.75;padding:24px 10px';
box.textContent = 'مش قادر أجيب الرسايل دلوقتي. ';
var again = document.createElement('button');
again.type = 'button';
again.textContent = 'جرّب تاني';
again.style.cssText = 'font:inherit;font-size:13px;font-weight:700;border:0;border-radius:999px;padding:6px 14px;margin-right:6px;background:#16324F;color:#fff';
again.addEventListener('click', function (e) { e.stopPropagation(); catchUp(); });
box.appendChild(again);
bodyEl.appendChild(box);
}, 3000);
});
startFitWatch();
settleViewport();
setTimeout(function () { try { inputEl.focus(); } catch (e) {} }, 80);
setTimeout(settleViewport, 120);
}
function closeChat(fromPop) {
if (!open) return;
saveView(false, true);
saveRows();
tgStatus(false);
cancelAll();
open = false;
stopFitWatch();
stopPoll();
if (tgTimer) { clearTimeout(tgTimer); tgTimer = null; }
closeTypeStream();
closeReadStream();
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
rows = []; lastKey = ''; readAt = 0; oldestKey = ''; shownCount = 15;
savedView = null; viewUntil = 0;
if (!fromPop) { try { history.back(); } catch (e) {} }
}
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
var admEl = null, admBody = null, admFoot = null, admSel = {}, admConfirm = false;
function verMsg(t) {
var m = admEl && admEl.querySelector('.zk-adm-vm');
if (m) m.textContent = t;
}
function restoreVersion(v) {
if (!v) { restoreLatest(); return; }
if (!/^\d+\.\d+$/.test(v)) { verMsg('النسخة دي مش موجودة'); return; }
verMsg('بجرّب ' + v + '…');
fetch('assets/msg-' + v + '.js', { method: 'HEAD', cache: 'no-store' })
.then(function (r) {
if (!r || !r.ok) { verMsg('النسخة دي مش موجودة'); return; }
try { localStorage.setItem('zk-ver', v); localStorage.setItem('zk-ver-at', String(Date.now())); } catch (e) {}
verMsg('رجعت للنسخة ' + v + ' — بيعيد التحميل…');
setTimeout(function () { location.reload(); }, 600);
})
.catch(function () { verMsg('مش قادر أوصل للنسخة دي'); });
}
function restoreLatest() {
try { localStorage.removeItem('zk-ver'); localStorage.removeItem('zk-ver-at'); } catch (e) {}
verMsg('رجعت للنسخة الأخيرة — بيعيد التحميل…');
setTimeout(function () { location.reload(); }, 600);
}
function pinnedVer() {
var v = '';
try { v = localStorage.getItem('zk-ver') || ''; } catch (e) {}
return /^\d+\.\d+$/.test(v) ? v : '';
}
function latestVer() {
return (window.__zkLatest && /^\d+\.\d+$/.test(window.__zkLatest)) ? window.__zkLatest : VER;
}
function pinLabel() {
var p = pinnedVer();
return p ? (' · مثبّت على <b>' + p + '</b>') : ' · مفيش تثبيت';
}
function adminBuild() {
if (admEl) return;
admEl = document.createElement('div');
admEl.className = 'zk-adm';
admEl.innerHTML =
'<div class="zk-adm-h"><b>إدارة الرسايل</b><button class="zk-adm-x" type="button" aria-label="إغلاق">×</button></div>' +
'<div class="zk-adm-b"></div>' +
'<div class="zk-adm-v">' +
'<div class="zk-adm-vl">النسخة الحالية: <b>' + VER + '</b>' + pinLabel() + '</div>' +
'<div class="zk-adm-vr">' +
'<input class="zk-adm-vi" type="text" inputmode="decimal" placeholder="' + latestVer() + '" aria-label="رقم النسخة">' +
'<button class="zk-adm-vb" type="button">رجّع</button>' +
'<button class="zk-adm-vn" type="button">آخر نسخة</button>' +
'</div>' +
'<div class="zk-adm-vm"></div>' +
'</div>' +
'<div class="zk-adm-f"></div>';
document.body.appendChild(admEl);
admBody = admEl.querySelector('.zk-adm-b');
admFoot = admEl.querySelector('.zk-adm-f');
admEl.querySelector('.zk-adm-x').addEventListener('click', adminClose);
admEl.querySelector('.zk-adm-vb').addEventListener('click', function () {
restoreVersion((admEl.querySelector('.zk-adm-vi').value || '').trim());
});
admEl.querySelector('.zk-adm-vn').addEventListener('click', restoreLatest);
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
admLeaves = [];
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
sn.textContent = (m.kind === 'img' || m.kind === 'tgimg') ? '📷 صورة'
: (m.kind === 'vid' || m.kind === 'tgvid') ? '🎬 فيديو'
: (m.kind === 'aud' || m.kind === 'tgaud') ? '🎤 رسالة صوتية'
: (m.kind === 'file' || m.kind === 'tgfile') ? ('📎 ' + ((m.media && m.media.name) || 'ملف'))
: String(m.text || '').slice(0, 90);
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
saveRows();
admSel = {};
render();
adminRender();
if (!admEl || !admEl.classList.contains('show')) keepFocus();
});
}
function arm() {
role = (window.__zkRole === 'him') ? 'him' : 'her';
slug = 'tg-6236902241';
try {
['https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
'https://www.gstatic.com/firebasejs/10.12.2/firebase-database-compat.js'].forEach(function (u) {
var l = document.createElement('link');
l.rel = 'preload'; l.as = 'script'; l.href = u;
document.head.appendChild(l);
});
} catch (e) {}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { sdkLoad(); });
else sdkLoad();
if (!slug) {
ensureSlug().then(function (s) { if (s && open) openChat(); });
}
deriveKey(KEY_CODE).then(function (k) { keyObj = k; }).catch(function () {});
try {
var lv = readView();
if (lv && lv.op && (Date.now() - lv.t) < 1800000) {
setTimeout(function () { if (!open) openChat(); }, 400);
}
} catch (e) {}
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
cfg.herChatId = String((m && m.herChatId) || '');
visit();
}).catch(function () {});
}
var MEDIA_EDGE = 1280, THUMB_EDGE = 360, CHUNK = 11000, BATCH = 20;
var VIDEO_MAX_SEC = 30, VIDEO_EDGE = 480, VIDEO_BPS = 700000, VIDEO_MAX_BYTES = 3200000;
var AUDIO_MAX_SEC = 60, AUDIO_BPS = 64000, FILE_MAX_BYTES = 10 * 1024 * 1024;
var mediaCache = {}, pending = null;
var clipEl = null, fileEl = null, prevEl = null, viewEl = null;
function mediaUrl() { return base() + '/students/media-' + slug; }
var IDB_NAME = 'zk-media-v1', idbConn = null, IDB_CAP = 60 * 1024 * 1024;
function idbOpen() {
if (idbConn) return Promise.resolve(idbConn);
return new Promise(function (res) {
try {
var r = indexedDB.open(IDB_NAME, 1);
r.onupgradeneeded = function () { r.result.createObjectStore('b'); };
r.onsuccess = function () { idbConn = r.result; res(idbConn); };
r.onerror = function () { res(null); };
} catch (e) { res(null); }
});
}
function rowGet(k) {
return idbOpen().then(function (db) {
return new Promise(function (res) {
if (!db) return res(null);
try {
var st = db.transaction('b', 'readonly').objectStore('b');
var t = st.get('r:' + slug + ':' + k);
t.onsuccess = function () { var v = t.result; res(v && v.row ? v.row : null); };
t.onerror = function () { res(null); };
} catch (e) { res(null); }
});
}).catch(function () { return null; });
}
function rowPut(k, row) {
if (!row) return;
idbOpen().then(function (db) {
if (!db) return;
try { db.transaction('b', 'readwrite').objectStore('b').put({ row: row, at: Date.now() }, 'r:' + slug + ':' + k); } catch (e) {}
}).catch(function () {});
}
function idbGet(k) {
return idbOpen().then(function (db) {
return new Promise(function (res) {
if (!db) { res(null); return; }
try {
var st = db.transaction('b', 'readwrite').objectStore('b');
var t = st.get(k);
t.onsuccess = function () {
var v = t.result;
if (!v) { res(null); return; }
if (v.b) {
try { v.at = Date.now(); st.put(v, k); } catch (e) {}
res(v.b);
} else {
res(v);
}
};
t.onerror = function () { res(null); };
} catch (e) { res(null); }
});
}).catch(function () { return null; });
}
function idbPut(k, blob) {
if (!blob) return Promise.resolve(false);
return idbOpen().then(function (db) {
return new Promise(function (res) {
if (!db) { res(false); return; }
try {
var t = db.transaction('b', 'readwrite').objectStore('b').put({ b: blob, at: Date.now(), sz: blob.size || 0 }, k);
t.onsuccess = function () { res(true); idbSweep(); };
t.onerror = function () { res(false); };
} catch (e) { res(false); }
});
}).catch(function () { return false; });
}
var sweepBusy = false;
function idbSweep() {
if (sweepBusy) return;
sweepBusy = true;
idbOpen().then(function (db) {
if (!db) { sweepBusy = false; return; }
var st = db.transaction('b', 'readwrite').objectStore('b');
var req = st.openCursor(), total = 0, items = [];
req.onsuccess = function () {
var c = req.result;
if (c) {
var v = c.value || {};
var sz = v.sz || (v.size || 0);
items.push({ k: c.key, sz: sz, at: v.at || 0 });
total += sz;
c.continue();
return;
}
sweepBusy = false;
if (total <= IDB_CAP) return;
items.sort(function (a, b) { return a.at - b.at; });
var i = 0;
while (total > IDB_CAP * 0.8 && i < items.length) {
total -= items[i].sz;
try { st.delete(items[i].k); } catch (e) {}
i++;
}
};
req.onerror = function () { sweepBusy = false; };
}).catch(function () { sweepBusy = false; });
}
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
function shrink(file, edge, q, mime) {
var paint = function (bmp) {
var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
var sc = Math.min(1, edge / Math.max(w, h));
var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
var c = document.createElement('canvas');
c.width = cw; c.height = ch;
c.getContext('2d').drawImage(bmp, 0, 0, cw, ch);
var want = mime || 'image/jpeg';
return new Promise(function (res) {
c.toBlob(function (b) {
if (b) { res({ blob: b, w: cw, h: ch }); return; }
c.toBlob(function (b2) {
if (b2) { res({ blob: b2, w: cw, h: ch }); return; }
c.toBlob(function (b3) { res(b3 ? { blob: b3, w: cw, h: ch } : null); }, 'image/jpeg', q);
}, 'image/png');
}, want, q);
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
var body = {}, n = 0;
while (i < parts.length && n < BATCH) { body[tag + i] = parts[i]; i++; n++; }
return fetch(w(mediaUrl() + '/' + id + '.json'), {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(body)
}).then(function (r) {
if (!r || !r.ok) throw new Error('put ' + (r ? r.status : 'x'));
if (onStep) onStep(i, parts.length);
return step();
});
};
return step();
}
var mediaPend = {};
function sniffType(buf) {
try {
var b = new Uint8Array(buf), h = '', i;
for (i = 0; i < Math.min(b.length, 32); i++) h += String.fromCharCode(b[i]);
if (h.indexOf('\xFF\xD8\xFF') === 0) return 'image/jpeg';
if (h.indexOf('\x89PNG') === 0) return 'image/png';
if (h.indexOf('GIF8') === 0) return 'image/gif';
if (h.indexOf('RIFF') === 0 && h.substr(8, 4) === 'WEBP') return 'image/webp';
if (h.indexOf('BM') === 0) return 'image/bmp';
if (h.substr(4, 4) === 'ftyp') {
var brand = h.substr(8, 4);
if (/^avi[fs]$/.test(brand)) return 'image/avif';
if (/^hei|^he[ix]|^mif1|^msf1/.test(brand)) return 'image/heic';
}
var head = '';
try { head = String.fromCharCode.apply(null, b.slice(0, 200)); } catch (e) {}
if (/^\s*(<\?xml|<svg)/i.test(head)) return 'image/svg+xml';
return '';
} catch (e) { return ''; }
}
function isImageMime(m) {
return /^image\//i.test(String(m || ''));
}
var HEIC_CDN = 'https://cdn.jsdelivr.net/npm/libheif-js@1.18.2/libheif-wasm/';
var HEIC_CACHE = 'zk-heic-v1';
var heicMod = null, heicBusy = null;
function heicBytes(name) {
var url = HEIC_CDN + name;
var plain = function () {
return fetch(url, { mode: 'cors' }).then(function (r) {
if (!r || !r.ok) throw new Error('heic ' + name);
return r.arrayBuffer();
});
};
if (!window.caches) return plain();
return caches.open(HEIC_CACHE).then(function (c) {
return c.match(url).then(function (hit) {
if (hit) return hit.arrayBuffer();
return plain().then(function (buf) {
var ct = name.indexOf('.wasm') > 0 ? 'application/wasm' : 'text/javascript';
try { c.put(url, new Response(buf.slice(0), { headers: { 'Content-Type': ct } })); } catch (e) {}
return buf;
});
});
}).catch(plain);
}
function heicLoad() {
if (heicMod) return Promise.resolve(heicMod);
if (heicBusy) return heicBusy;
heicBusy = Promise.all([heicBytes('libheif.js'), heicBytes('libheif.wasm')]).then(function (p) {
var code = new TextDecoder().decode(p[0]);
(0, eval)(code + '\n;window.__libheifFactory = (typeof libheif !== "undefined") ? libheif : window.libheif;');
var fac = window.__libheifFactory;
if (!fac) throw new Error('libheif');
return fac({ wasmBinary: p[1] });
}).then(function (m) {
heicMod = m;
heicBusy = null;
return m;
}).catch(function () { heicBusy = null; return null; });
return heicBusy;
}
function asBuf(src) {
if (!src) return Promise.resolve(null);
if (src.arrayBuffer) return src.arrayBuffer();
return Promise.resolve(src);
}
function heicPreview(buf) {
var b = new Uint8Array(buf), n = b.length, best = null, i, j;
for (i = 0; i + 3 < n; i++) {
if (b[i] === 0xFF && b[i + 1] === 0xD8 && b[i + 2] === 0xFF) {
for (j = i + 3; j + 1 < n; j++) {
if (b[j] === 0xFF && b[j + 1] === 0xD9) {
var len = j + 2 - i;
if (len > 512 && (!best || len > best.len)) best = { at: i, len: len };
i = j + 1;
break;
}
}
}
}
if (!best) return null;
return new Blob([b.subarray(best.at, best.at + best.len)], { type: 'image/jpeg' });
}
function heicDecode(src) {
return asBuf(src).then(function (buf) {
if (!buf) return null;
return heicLoad().then(function (m) {
if (!m) return null;
var imgs = new m.HeifDecoder().decode(new Uint8Array(buf));
if (!imgs || !imgs.length) return null;
var img = imgs[0], w = img.get_width(), h = img.get_height();
if (!w || !h) return null;
var cv = document.createElement('canvas');
cv.width = w; cv.height = h;
var cx = cv.getContext('2d');
var idata = cx.createImageData(w, h);
return new Promise(function (res) {
var done = false;
var out = function () {
if (done) return;
done = true;
try { cx.putImageData(idata, 0, 0); } catch (e) {}
if (cv.toBlob) cv.toBlob(function (bl) { res(bl || null); }, 'image/webp', 0.9);
else res(null);
};
try { img.display(idata, out); } catch (e) { res(null); }
setTimeout(out, 4000);
});
});
}).catch(function () { return null; });
}
function heicConvert(buf) {
var pv = heicPreview(buf);
if (pv) return Promise.resolve(pv);
return heicDecode(buf);
}
function mediaURL(id, tag, count, ivB64, mime) {
var key = id + ':' + tag;
if (mediaCache[key]) return Promise.resolve(mediaCache[key]);
if (mediaPend[key]) return mediaPend[key];
mediaPend[key] = idbGet(key).then(function (hit) {
if (hit) {
var u0 = URL.createObjectURL(hit);
mediaCache[key] = u0;
return u0;
}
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
var t = sniffType(buf) || mime || '';
if (t === 'image/heic') {
return heicConvert(buf).then(function (cb) {
if (!cb) return null;
idbPut(key, cb);
var u1 = URL.createObjectURL(cb);
mediaCache[key] = u1;
return u1;
});
}
var blob = new Blob([buf], { type: t });
idbPut(key, blob);
var u = URL.createObjectURL(blob);
mediaCache[key] = u;
return u;
});
}).catch(function () { return null; }).then(function (u) { delete mediaPend[key]; return u; });
return mediaPend[key];
}
function fmt(s) {
s = Math.max(0, Math.round(s || 0));
var m = Math.floor(s / 60), r = s % 60;
return m + ':' + (r < 10 ? '0' : '') + r;
}
var toastEl = null, toastT = null;
function toast(msg) {
if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'zk-toast'; document.body.appendChild(toastEl); }
toastEl.textContent = msg;
toastEl.classList.add('show');
if (toastT) clearTimeout(toastT);
toastT = setTimeout(function () { toastEl.classList.remove('show'); }, 4500);
}
function kb(n) {
if (n < 1024) return n + ' بايت';
if (n < 1024 * 1024) return Math.round(n / 1024) + ' كيلو';
return (n / (1024 * 1024)).toFixed(1) + ' ميجا';
}
function openPicker() {
if (!fileEl) return;
try { fileEl.value = ''; } catch (e) {}
fileEl.click();
}
function onPick(el) {
var src = el || fileEl;
var f = src && src.files && src.files[0];
if (!f) return;
var sheetEl = wrap && wrap.querySelector('.zk-sheet');
if (sheetEl) sheetEl.classList.remove('show');
try { src.value = ''; } catch (e) {}
var t = f.type || '';
if (/^image\//.test(t)) { pickPhoto(f); return; }
if (/^video\//.test(t)) { pickVideo(f); return; }
if (/^audio\//.test(t)) { pickAudio(f); return; }
pickFile(f);
}
function audioMeta(file) {
return new Promise(function (res) {
var u = URL.createObjectURL(file), a = new Audio(), fin2 = false;
var fin = function (v) { if (fin2) return; fin2 = true; try { URL.revokeObjectURL(u); } catch (e) {} res(v); };
a.preload = 'metadata';
a.onloadedmetadata = function () { fin(isFinite(a.duration) ? a.duration : 0); };
a.onerror = function () { fin(0); };
a.src = u;
setTimeout(function () { fin(isFinite(a.duration) ? a.duration : 0); }, 3000);
});
}
function pickAudio(f) {
if (f.size > FILE_MAX_BYTES) {
showPrev(null, 'الملف ' + kb(f.size) + ' وأكبر من الحد ' + kb(FILE_MAX_BYTES) + '. اختار ملف أصغر.');
return;
}
showPrev({ busy: true, busyText: 'بجهّز الملف…' });
audioMeta(f).then(function (d) {
pending = { kind: 'aud', name: f.name || 'تسجيل', size: f.size, origSize: 0, full: f,
dur: Math.round(d || 0), mime: f.type || 'audio/mpeg', w: 0, h: 0, thumb: null, tw: 0, th: 0 };
showPrev(pending);
});
}
function pickFile(f) {
if (f.size > FILE_MAX_BYTES) {
showPrev(null, 'الملف ' + kb(f.size) + ' وأكبر من الحد ' + kb(FILE_MAX_BYTES) + '. اختار ملف أصغر.');
return;
}
pending = { kind: 'file', name: (f.name || 'ملف').slice(0, 60), size: f.size, origSize: 0, full: f,
mime: f.type || 'application/octet-stream', w: 0, h: 0, thumb: null, tw: 0, th: 0 };
showPrev(pending);
}
function sniffImage(f) {
return new Promise(function (res) {
var fr = new FileReader();
fr.onload = function () {
var b = new Uint8Array(fr.result || new ArrayBuffer(0)), h = '', i;
for (i = 0; i < Math.min(b.length, 32); i++) h += String.fromCharCode(b[i]);
var t = String(f.type || '').toLowerCase();
if (h.indexOf('\xFF\xD8\xFF') === 0) return res('jpeg');
if (h.indexOf('\x89PNG') === 0) return res('png');
if (h.indexOf('GIF8') === 0) return res('gif');
if (h.indexOf('RIFF') === 0 && h.substr(8, 4) === 'WEBP') return res('webp');
if (h.indexOf('BM') === 0) return res('bmp');
if (h.substr(4, 4) === 'ftyp') {
var brand = h.substr(8, 4);
if (/^avi[fs]$/.test(brand)) return res('avif');
if (/^hei|^he[ix]|^mif1|^msf1/.test(brand)) return res('heic');
return res('unknown');
}
var head = '';
try { head = String.fromCharCode.apply(null, b.slice(0, 200)); } catch (e) {}
if (/^\s*(<\?xml|<svg)/i.test(head) || t === 'image/svg+xml') return res('svg');
if (/^image\//.test(t)) return res(t.slice(6).split('+')[0]);
return res('unknown');
};
fr.onerror = function () { res('unknown'); };
fr.readAsArrayBuffer(f.slice(0, 64));
});
}
function passPhoto(f, mime) {
pending = {
kind: 'img', name: f.name || 'صورة', size: f.size, origSize: 0,
full: f, w: 0, h: 0, thumb: null, tw: 0, th: 0,
mime: mime || f.type || 'image/jpeg', pass: true
};
showPrev(pending);
}
function pickPhoto(f) {
showPrev({ busy: true });
sniffImage(f).then(function (fmt) {
if (fmt === 'gif' || fmt === 'svg') {
passPhoto(f, fmt === 'svg' ? 'image/svg+xml' : (f.type || 'image/gif'));
return;
}
if (fmt === 'heic') {
return heicDecode(f).then(function (b) {
if (!b) {
toast('صورة HEIC دي مش عارف أفتحها — اتبعتت كملف.');
pickFile(f);
return;
}
var nm = String(f.name || 'صورة').replace(/\.[^.]+$/, '') + '.webp';
var nf = new File([b], nm, { type: 'image/webp' });
nf.__origSize = f.size;
return pickPhoto(nf);
});
}
var keepAlpha = (fmt === 'png' || fmt === 'webp' || fmt === 'avif' || fmt === 'bmp');
var outMime = keepAlpha ? 'image/webp' : 'image/jpeg';
var q = keepAlpha ? 0.85 : 0.7;
return shrink(f, MEDIA_EDGE, q, outMime).then(function (full) {
if (!full) {
toast('الصيغة دي مش بتتعرض هنا — اتبعتت كملف.');
pickFile(f);
return;
}
return shrink(f, THUMB_EDGE, 0.6, 'image/jpeg').then(function (th) {
pending = {
kind: 'img', name: f.name || 'صورة', size: full.blob.size, origSize: f.__origSize || f.size,
full: full.blob, w: full.w, h: full.h,
thumb: (th || full).blob, tw: (th || full).w, th: (th || full).h,
mime: full.blob.type || outMime
};
showPrev(pending);
});
});
}).catch(function () { showPrev(null, 'حصلت مشكلة في تجهيز الصورة.'); });
}
function videoMeta(file) {
return new Promise(function (res) {
var u = URL.createObjectURL(file), v = document.createElement('video');
v.preload = 'metadata'; v.muted = true; v.playsInline = true;
var fin = function (ok) { try { URL.revokeObjectURL(u); } catch (e) {} res(ok ? { dur: v.duration, w: v.videoWidth, h: v.videoHeight } : null); };
v.onloadedmetadata = function () {
if (isFinite(v.duration) && v.duration > 0) { fin(true); return; }
v.ontimeupdate = function () { v.ontimeupdate = null; if (isFinite(v.duration) && v.duration > 0) fin(true); else fin(false); };
try { v.currentTime = 1e101; } catch (e) { fin(false); }
};
v.onerror = function () { fin(false); };
v.src = u;
});
}
function encodeVideo(file, maxDur) {
return new Promise(function (res) {
if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { res(null); return; }
var mime = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm', 'video/mp4'].filter(function (m) {
try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; }
})[0];
if (!mime) { res(null); return; }
var u = URL.createObjectURL(file), v = document.createElement('video');
v.src = u; v.muted = true; v.playsInline = true; v.preload = 'auto';
var done = false;
var fin = function (out) { if (done) return; done = true; try { URL.revokeObjectURL(u); } catch (e) {} res(out); };
v.onloadedmetadata = function () {
var dur = Math.min(isFinite(v.duration) ? v.duration : maxDur, maxDur);
var sc = Math.min(1, VIDEO_EDGE / Math.max(v.videoWidth || VIDEO_EDGE, v.videoHeight || VIDEO_EDGE));
var cw = Math.max(2, Math.round((v.videoWidth || VIDEO_EDGE) * sc / 2) * 2);
var ch = Math.max(2, Math.round((v.videoHeight || VIDEO_EDGE) * sc / 2) * 2);
var c = document.createElement('canvas'); c.width = cw; c.height = ch;
var ctx = c.getContext('2d');
var stream = c.captureStream(24);
var rec, parts = [], poster = null, pw = 0, ph = 0, t0 = 0;
try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: VIDEO_BPS }); }
catch (e) { fin(null); return; }
rec.ondataavailable = function (e) { if (e.data && e.data.size) parts.push(e.data); };
rec.onstop = function () {
stream.getTracks().forEach(function (tr) { try { tr.stop(); } catch (e) {} });
var blob = new Blob(parts, { type: mime.split(';')[0] });
fin(blob.size ? { blob: blob, w: cw, h: ch, dur: dur, mime: mime.split(';')[0], poster: poster, pw: pw, ph: ph } : null);
};
var draw = function () {
if (done) return;
if (v.ended) { try { rec.stop(); } catch (e) {} return; }
try { ctx.drawImage(v, 0, 0, cw, ch); } catch (e) {}
if (!poster && t0 && performance.now() - t0 > 350) {
pw = Math.min(360, cw); ph = Math.round(ch * (pw / cw));
var pc = document.createElement('canvas'); pc.width = pw; pc.height = ph;
pc.getContext('2d').drawImage(c, 0, 0, pw, ph);
pc.toBlob(function (b) { if (b && !poster) poster = b; }, 'image/jpeg', 0.6);
}
if (t0 && (performance.now() - t0) / 1000 > dur + 0.2) { try { rec.stop(); } catch (e) {} return; }
requestAnimationFrame(draw);
};
v.onended = function () { setTimeout(function () { try { rec.stop(); } catch (e) {} }, 150); };
try { rec.start(250); } catch (e) { fin(null); return; }
v.play().then(function () { t0 = performance.now(); requestAnimationFrame(draw); })
.catch(function () { fin(null); });
};
v.onerror = function () { fin(null); };
setTimeout(function () { if (!done && !t0) fin(null); }, 12000);
});
}
function pickVideo(f) {
showPrev({ busy: true, busyText: 'بقرا الفيديو…' });
videoMeta(f).then(function (m) {
if (!m || !m.dur) { showPrev(null, 'مش قادر أقرا الفيديو ده.'); return; }
if (m.dur > VIDEO_MAX_SEC + 0.6) {
showPrev(null, 'الفيديو ' + Math.round(m.dur) + ' ثانية، وأقصى حاجة ' + VIDEO_MAX_SEC + ' ثانية. اختار مقطع أقصر.');
return;
}
showPrev({ busy: true, busyText: 'بضغط الفيديو…' });
return encodeVideo(f, Math.min(m.dur, VIDEO_MAX_SEC)).then(function (enc) {
if (!enc || !enc.blob) { showPrev(null, 'مش قادر أضغط الفيديو ده على الجهاز. جرّب مقطع أقصر.'); return; }
if (enc.blob.size > VIDEO_MAX_BYTES) {
showPrev(null, 'الفيديو لسه ' + kb(enc.blob.size) + ' بعد الضغط، والحد ' + kb(VIDEO_MAX_BYTES) + '. سجّله أقصر.');
return;
}
pending = {
kind: 'vid', name: f.name || 'فيديو', size: enc.blob.size, origSize: f.size,
full: enc.blob, w: enc.w, h: enc.h, dur: enc.dur, mime: enc.mime,
thumb: enc.poster || null, tw: enc.pw, th: enc.ph
};
if (!pending.thumb) { showPrev(null, 'مقدرتش أطلع صورة من الفيديو ده.'); return; }
showPrev(pending);
});
}).catch(function () { showPrev(null, 'حصلت مشكلة في تجهيز الفيديو.'); });
}
var rec = null;
function recTick() {
if (!rec) return;
var left = AUDIO_MAX_SEC - Math.round((Date.now() - rec.t0) / 1000);
if (left <= 0) { stopRec(false); return; }
var tEl = wrap.querySelector('.zk-rec-t');
if (tEl) tEl.textContent = fmt(left);
}
function startRec() {
if (rec) { stopRec(false); return; }
if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
toast('التسجيل مش مدعوم في المتصفح ده.'); return;
}
var mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].filter(function (m) {
try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; }
})[0];
if (!mime) { toast('التسجيل مش مدعوم في المتصفح ده.'); return; }
navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, sampleRate: 48000, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
.then(function (stream) {
var mr;
try { mr = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: AUDIO_BPS }); }
catch (e) { stream.getTracks().forEach(function (t) { t.stop(); }); toast('مش قادر أبدأ التسجيل.'); return; }
rec = { mr: mr, stream: stream, chunks: [], mime: mime, t0: Date.now(), cancelled: false, timer: null };
mr.ondataavailable = function (e) { if (e.data && e.data.size && rec) rec.chunks.push(e.data); };
mr.onstop = function () { recDone(); };
try { mr.start(500); } catch (e) { toast('مش قادر أبدأ التسجيل.'); rec = null; return; }
var bar = wrap.querySelector('.zk-bar');
if (bar) bar.classList.add('rec');
var strip = wrap.querySelector('.zk-rec');
if (strip) strip.classList.add('show');
var mb = wrap.querySelector('.zk-mic');
if (mb) mb.classList.add('on');
rec.timer = setInterval(recTick, 300);
recTick();
})
.catch(function (err) {
var no = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError' || err.name === 'NotFoundError');
toast(no ? 'محتاج إذن الميكروفون. اسمح بالوصول من إعدادات المتصفح وجرب تاني.' : 'مش قادر أفتح الميكروفون.');
});
}
function stopRec(cancel) {
if (!rec) return;
rec.cancelled = !!cancel;
try { rec.mr.stop(); } catch (e) { recDone(); }
}
function recDone() {
var r = rec;
rec = null;
if (!r) return;
try { clearInterval(r.timer); } catch (e) {}
try { r.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
var bar = wrap.querySelector('.zk-bar');
if (bar) bar.classList.remove('rec');
var strip = wrap.querySelector('.zk-rec');
if (strip) strip.classList.remove('show');
var mb = wrap.querySelector('.zk-mic');
if (mb) mb.classList.remove('on');
if (r.cancelled) return;
var dur = Math.max(1, Math.round((Date.now() - r.t0) / 1000));
var blob = new Blob(r.chunks, { type: r.mime.split(';')[0] });
if (!blob.size) { toast('التسجيل طلع فاضي.'); return; }
pending = { kind: 'aud', name: 'رسالة صوتية', size: blob.size, origSize: 0,
full: blob, dur: dur, mime: r.mime.split(';')[0], w: 0, h: 0, thumb: null, tw: 0, th: 0 };
showPrev(pending);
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
imgBox.onclick = null;
if (!p || p.busy) { meta.textContent = (p && p.busyText) ? p.busyText : 'بجهّز الصورة…'; sendBtn.disabled = true; return; }
sendBtn.disabled = false;
if (p.kind === 'file') {
imgBox.className = 'zk-prev-img zk-prev-aud';
imgBox.textContent = fileIcon(p.name);
meta.textContent = p.name + ' · ' + (p.mime || 'ملف') + ' · ' + kb(p.size);
return;
}
if (p.kind === 'aud') {
imgBox.className = 'zk-prev-img zk-prev-aud';
imgBox.textContent = '🎤';
imgBox.onclick = function () {
try { var a = new Audio(URL.createObjectURL(p.full)); a.play().catch(function () {}); } catch (e) {}
};
meta.textContent = 'رسالة صوتية · ' + fmt(p.dur) + ' · ' + kb(p.size);
return;
}
var im = document.createElement('img');
im.src = URL.createObjectURL(p.thumb || p.full);
if (p.kind === 'vid') {
imgBox.className = 'zk-prev-img zk-prev-vid';
imgBox.appendChild(im);
var pw = document.createElement('span');
pw.className = 'zk-play';
imgBox.appendChild(pw);
} else {
imgBox.className = 'zk-prev-img';
imgBox.appendChild(im);
}
meta.textContent = (p.kind === 'vid' ? 'فيديو · ' + Math.round(p.dur) + ' ثانية · ' : '') +
p.name + ' · ' + kb(p.size) + (p.size !== p.origSize && p.origSize ? ' (كانت ' + kb(p.origSize) + ')' : '');
}
function closePrev() {
pending = null;
if (prevEl) prevEl.classList.remove('show');
}
var tgTimers = [];
function tgLater(fn, ms) {
var t = setTimeout(function () {
tgTimers = tgTimers.filter(function (x) { return x !== t; });
fn();
}, ms);
tgTimers.push(t);
return t;
}
function cancelAll() {
if (rec) { rec.cancelled = true; stopRec(true); }
if (voiceEl) { try { voiceEl.pause(); voiceEl.currentTime = 0; } catch (e) {} }
if (voiceFill) voiceFill.style.width = '0%';
if (voiceBtn) voiceBtn.textContent = '▶';
voiceEl = null; voiceId = ''; voiceBtn = null; voiceFill = null;
if (inlineEl) { try { inlineEl.pause(); inlineEl.currentTime = 0; } catch (e) {} }
inlineEl = null;
closePrev();
if (wrap) {
var sh = wrap.querySelector('.zk-sheet');
if (sh) sh.classList.remove('show');
}
if (viewEl) viewEl.classList.remove('show');
tgTimers.forEach(function (t) { try { clearTimeout(t); } catch (e) {} });
tgTimers = [];
}
function sendPhoto() {
if (!pending) return;
tgTypeClear();
var p = pending;
closePrev();
var id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
var k = String(Date.now()) + '-' + Math.random().toString(36).slice(2, 6);
var row = { k: k, from: role, text: '', at: Date.now() + serverOffset, state: 'sending', prog: 0,
kind: p.kind || 'img',
media: { id: id, w: p.w, h: p.h, tw: p.tw, th: p.th, dur: p.dur || 0, mime: p.mime || '',
local: p.thumb ? URL.createObjectURL(p.thumb) : '' } };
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
if (row.kind === 'aud' || row.kind === 'file' || !p.thumb) return null;
return readBuf(p.thumb).then(encBuf).then(function (e2) {
if (!e2) throw new Error('enc');
thumb64 = e2.ct; ivT = e2.iv;
});
}).then(function () {
var total = chunksOf(full64, CHUNK).length + (thumb64 ? chunksOf(thumb64, CHUNK).length : 0);
var seen = 0;
var bump = function (i, n) { seen++; row.prog = Math.min(0.99, seen / total); paintProg(row); };
var first = thumb64 ? putChunks(id, 't', thumb64, bump) : Promise.resolve(true);
return first.then(function () { return putChunks(id, 'f', full64, bump); });
}).then(function () {
var payload = { t: row.kind, id: id, w: p.w, h: p.h, nf: chunksOf(full64, CHUNK).length,
nt: thumb64 ? chunksOf(thumb64, CHUNK).length : 0, ivf: ivF, ivt: ivT };
if (row.kind === 'img') { payload.mime = p.mime || 'image/jpeg'; }
if (row.kind === 'vid' || row.kind === 'aud') { payload.dur = Math.round(p.dur || 0); payload.mime = p.mime || ''; }
if (row.kind === 'file') { payload.name = (p.name || 'ملف').slice(0, 60); payload.mime = p.mime || ''; payload.size = p.size || 0; }
return encText(JSON.stringify(payload)).then(function (e) {
if (!e) throw new Error('enc');
var body = { from: role, at: row.at, iv: e.iv, ct: e.ct };
mirror(k, body);
return fetch(w(writeUrl() + '/' + k + '.json'), {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(body)
}).then(function (r) { if (!r || !r.ok) throw new Error('msg'); });
});
}).then(function () {
row.state = 'sent';
row.media.nf = chunksOf(full64, CHUNK).length;
row.media.nt = thumb64 ? chunksOf(thumb64, CHUNK).length : 0;
row.media.ivf = ivF; row.media.ivt = ivT;
row.media.mime = p.mime || '';
idbPut(id + ':f', p.full);
if (p.thumb) idbPut(id + ':t', p.thumb);
row.media.dur = p.dur || 0;
if (row.kind === 'file') { row.media.name = p.name || 'ملف'; row.media.size = p.size || 0; }
render();
if (role === 'her') {
tgSend(row.kind, p.full, { dur: p.dur, mime: p.mime, name: p.name }).then(function (ok) {
if (ok) return;
row.tgFail = true;
render();
});
}
keepFocus();
}).catch(function (e) {
row.state = 'failed';
try { window.__zkMediaErr = String((e && e.message) || e); } catch (x) {}
fetch(w(mediaUrl() + '/' + id + '.json'), { method: 'DELETE' }).catch(function () {});
render();
});
}
function paintProg(row) {
if (!bodyEl) return;
var el = bodyEl.querySelector('.zk-st[data-k="' + row.k + '"]');
if (el) el.textContent = 'بتبعت… ' + Math.round((row.prog || 0) * 100) + '٪';
}
function tgNote(text) {
if (!cfg.token || !cfg.chatId) return Promise.resolve(false);
return fetch('https://api.telegram.org/bot' + cfg.token + '/sendMessage', {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ chat_id: cfg.chatId, text: text, disable_web_page_preview: true })
}).then(function (r) { return !!(r && r.ok); }).catch(function () { return false; });
}
function tgLog(method, why) {
try { console.error('[zk] telegram ' + method + ' failed: ' + why); } catch (e) {}
}
function tgCall(method, field, blob, fname, cap) {
var fd = new FormData();
fd.append('chat_id', cfg.chatId);
fd.append(field, blob, fname);
if (cap) fd.append('caption', String(cap).slice(0, 900));
return fetch('https://api.telegram.org/bot' + cfg.token + '/' + method, { method: 'POST', body: fd })
.then(function (r) {
return r.text().then(function (txt) {
var j = null;
try { j = JSON.parse(txt); } catch (e) {}
if (r.ok && j && j.ok) return j;
var d = (j && j.description) || txt || ('HTTP ' + r.status);
var err = new Error(method + ': ' + d);
err.desc = String(d).slice(0, 240);
err.method = method;
throw err;
});
});
}
function tgPlans(kind, meta) {
var m = meta || {}, mime = String(m.mime || '');
if (kind === 'img') {
return [{ method: 'sendPhoto', field: 'photo', fname: 'photo.jpg', cap: '📷 صورة' }];
}
if (kind === 'vid') {
return [
{ method: 'sendVideo', field: 'video', fname: 'video.webm', cap: '🎬 فيديو' + (m.dur ? ' · ' + fmt(m.dur) : '') },
{ method: 'sendDocument', field: 'document', fname: 'video.webm', cap: '🎬 فيديو' + (m.dur ? ' · ' + fmt(m.dur) : '') }
];
}
if (kind === 'file') {
var nm = String(m.name || 'file');
if (!/\.[a-z0-9]{1,5}$/i.test(nm)) {
var ext = /pdf/.test(mime) ? '.pdf' : /word|doc/.test(mime) ? '.docx'
: /sheet|excel/.test(mime) ? '.xlsx' : /zip/.test(mime) ? '.zip'
: /text/.test(mime) ? '.txt' : '.bin';
nm += ext;
}
return [{ method: 'sendDocument', field: 'document', fname: nm, cap: '📎 ' + String(m.name || nm) }];
}
if (kind === 'aud') {
var ogg = /ogg|opus/.test(mime);
var vname = ogg ? 'voice.ogg' : 'voice.webm';
var acap = '🎤 رسالة صوتية' + (m.dur ? ' · ' + fmt(m.dur) : '');
return [
{ method: 'sendVoice', field: 'voice', fname: vname, cap: '' },
{ method: 'sendAudio', field: 'audio', fname: vname, cap: acap },
{ method: 'sendDocument', field: 'document', fname: vname, cap: acap }
];
}
return [];
}
function tgTryAll(plans, blob) {
var i = 0;
var step = function () {
if (i >= plans.length) return Promise.resolve(false);
var p = plans[i++];
return tgCall(p.method, p.field, blob, p.fname, p.cap).then(function () {
return true;
}).catch(function (e) {
tgLog(e.method || p.method, e.desc || e.message);
return step();
});
};
return step();
}
function tgSendText(txt) {
if (!cfg.token || !txt) return Promise.resolve(false);
var to = cfg.herChatId || cfg.chatId;
if (!to) return Promise.resolve(false);
var body = { chat_id: to, text: String(txt).slice(0, 4000), disable_web_page_preview: true };
return fetch('https://api.telegram.org/bot' + cfg.token + '/sendMessage', {
method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}).then(function (r) { return r.ok ? r.json() : null; })
.then(function (j) { return !!(j && j.ok); })
.catch(function () { return false; });
}
function tgSend(kind, blob, meta) {
if (!cfg.token || !cfg.chatId || !blob) return Promise.resolve(false);
var plans = tgPlans(kind, meta);
if (!plans.length) return Promise.resolve(false);
return tgTryAll(plans, blob).then(function (ok) {
if (ok) return true;
return new Promise(function (res) { tgLater(res, 1200); })
.then(function () { return tgTryAll(plans, blob); });
}).then(function (ok) {
if (ok) return true;
var what = kind === 'img' ? 'صورة' : kind === 'vid' ? 'فيديو' : kind === 'aud' ? 'رسالة صوتية' : 'ملف';
tgNote('⚠️ ' + what + ' وصل في الشات على الموقع، بس مش راح هنا على تليجرام.\nافتحها من صفحة المادة.');
toast('نسخة تليجرام مش راحت — الرسالة نفسها وصلت.');
return false;
});
}
function fileIcon(name) {
var ext = String(name || '').split('.').pop().toLowerCase();
if (/^(pdf)$/.test(ext)) return '📕';
if (/^(doc|docx|rtf|odt)$/.test(ext)) return '📘';
if (/^(xls|xlsx|csv|ods)$/.test(ext)) return '📗';
if (/^(ppt|pptx|odp)$/.test(ext)) return '📙';
if (/^(zip|rar|7z|gz|tar)$/.test(ext)) return '🗜️';
if (/^(txt|md)$/.test(ext)) return '📄';
return '📎';
}
var cachedFiles = {};
function saveToDevice(m, u) {
try {
var a = document.createElement('a');
a.href = u;
a.download = m.name || 'file';
a.rel = 'noopener';
document.body.appendChild(a);
a.click();
setTimeout(function () { try { a.remove(); } catch (e) {} }, 2000);
} catch (e) { toast('مش قادر أنزّل الملف.'); }
}
function fileUrl(m) {
var key = m.id + ':f';
return mediaURL(m.id, 'f', m.nf, m.ivf, m.mime || 'application/octet-stream').then(function (u) {
if (u) cachedFiles[key] = 1;
return u;
});
}
function openFile(m) {
if (!m) return;
if (m.fid) {
toast('بجهّز الملف…');
tgUrl(m.fid).then(function (u) {
if (!u) { toast('مش قادر أفتح الملف.'); return; }
try { window.open(u, '_blank', 'noopener'); } catch (e) { toast('مش قادر أفتح الملف.'); }
});
return;
}
var known = !!cachedFiles[m.id + ':f'] || !!mediaCache[m.id + ':f'];
toast(known ? 'الملف محفوظ على الجهاز — بفتحه' : 'بجهّز الملف…');
fileUrl(m).then(function (u) {
if (!u) { toast('مش قادر أفتح الملف.'); return; }
var win = null;
try { win = window.open(u, '_blank'); } catch (e) { win = null; }
if (!win) saveToDevice(m, u);
if (!known) render();
});
}
var voiceEl = null, voiceId = '', voiceBtn = null, voiceFill = null;
function toggleVoice(md, btn, fill) {
voiceBtn = btn; voiceFill = fill;
if (voiceId === md.id && voiceEl) {
if (voiceEl.paused) {
voiceEl.play().then(function () { btn.textContent = '⏸'; }).catch(function () { btn.textContent = '▶'; });
} else {
voiceEl.pause();
btn.textContent = '▶';
}
return;
}
if (voiceEl) { try { voiceEl.pause(); } catch (e) {} voiceEl = null; }
pauseInline();
voiceId = md.id;
btn.textContent = '…';
audioSrc(md).then(function (u) {
if (!u) { btn.textContent = '▶'; toast('مش قادر أفتح الرسالة الصوتية.'); return; }
voiceEl = new Audio(u);
voiceEl.onended = function () {
if (voiceBtn) voiceBtn.textContent = '▶';
if (voiceFill) voiceFill.style.width = '0%';
};
voiceEl.ontimeupdate = function () {
if (!voiceFill) return;
var dd = (voiceEl.duration && isFinite(voiceEl.duration)) ? voiceEl.duration : (md.dur || 1);
voiceFill.style.width = Math.min(100, (voiceEl.currentTime / dd) * 100) + '%';
};
voiceEl.play().then(function () { btn.textContent = '⏸'; }).catch(function () { btn.textContent = '▶'; });
});
}
var inlineEl = null;
function pauseInline() {
if (!inlineEl) return;
try { inlineEl.pause(); } catch (e) {}
}
function pauseInlineIfHidden() {
if (!inlineEl || inlineEl.paused || !bodyEl) return;
var r = inlineEl.getBoundingClientRect(), br = bodyEl.getBoundingClientRect();
if (r.bottom < br.top + 8 || r.top > br.bottom - 8) { try { inlineEl.pause(); } catch (e) {} }
}
function playInline(md, stageEl, pbEl, kk) {
if (!stageEl) return;
if (voiceEl) { try { voiceEl.pause(); } catch (e) {} if (voiceBtn) voiceBtn.textContent = '▶'; }
if (inlineEl && inlineEl.parentNode && inlineEl.parentNode !== stageEl) {
try { inlineEl.pause(); } catch (e) {}
var os = inlineEl.parentNode;
if (os && os.classList) os.classList.remove('playing');
var opb = (os && os.querySelector) ? os.querySelector('.zk-playbtn') : null;
if (opb) opb.style.display = '';
inlineEl = null;
}
var v = stageEl.querySelector('video');
if (v && inlineEl === v) {
if (v.paused) { try { v.play(); } catch (e) {} } else { try { v.pause(); } catch (e) {} }
return;
}
if (pbEl) pbEl.style.display = 'none';
stageEl.classList.add('playing');
if (!v) {
v = document.createElement('video');
v.className = 'zk-inline';
v.controls = true;
v.playsInline = true;
v.setAttribute('playsinline', '');
v.setAttribute('webkit-playsinline', '');
v.preload = 'metadata';
v.__zkKey = kk || '';
stageEl.appendChild(v);
videoSrc(md).then(function (u) {
if (!u) {
toast('مش قادر أشغّل الفيديو.');
stageEl.classList.remove('playing');
if (pbEl) pbEl.style.display = '';
return;
}
v.src = u;
v.addEventListener('loadedmetadata', function () {
if (!isFinite(v.duration) && !md.fid) {
v.currentTime = 1e101;
v.addEventListener('timeupdate', function fx() {
v.removeEventListener('timeupdate', fx);
v.currentTime = 0;
});
}
});
try { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {}
});
} else {
try { v.play(); } catch (e) {}
}
inlineEl = v;
}
function tgUrl(fid) {
if (!cfg.token || !fid) return Promise.resolve('');
return fetch('https://api.telegram.org/bot' + cfg.token + '/getFile?file_id=' + encodeURIComponent(fid), { cache: 'no-store' })
.then(function (r) { return r.ok ? r.json() : null; })
.then(function (j) {
var fp = j && j.ok && j.result && j.result.file_path;
if (!fp) return '';
return 'https://api.telegram.org/file/bot' + cfg.token + '/' + fp;
}).catch(function () { return ''; });
}
function imageSrc(md) {
if (!md) return Promise.resolve('');
if (md.fid) return tgUrl(md.fid);
return mediaURL(md.id, 'f', md.nf, md.ivf, isImageMime(md.mime) ? md.mime : '');
}
function videoSrc(md) {
if (!md) return Promise.resolve('');
if (md.fid) return tgUrl(md.fid);
return mediaURL(md.id, 'f', md.nf, md.ivf, md.mime || 'video/webm');
}
function audioSrc(md) {
if (!md) return Promise.resolve('');
if (md.fid) return tgUrl(md.fid);
return mediaURL(md.id, 'f', md.nf, md.ivf, md.mime || 'audio/webm');
}
function openFull(m, kind) {
pauseInline();
if (voiceEl) { try { voiceEl.pause(); } catch (e) {} if (voiceBtn) voiceBtn.textContent = '▶'; }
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
if (kind === 'vid' || kind === 'tgvid') {
box.textContent = 'بحمّل الفيديو…';
videoSrc(m).then(function (u) {
if (!u) { box.textContent = 'مش قادر أفتح الفيديو.'; return; }
box.textContent = '';
var v = document.createElement('video');
v.controls = true; v.playsInline = true; v.autoplay = true; v.src = u;
v.addEventListener('loadedmetadata', function () {
if (!isFinite(v.duration)) {
v.currentTime = 1e101;
v.addEventListener('timeupdate', function fix() {
v.removeEventListener('timeupdate', fix);
v.currentTime = 0;
});
}
});
box.appendChild(v);
try { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {}
});
return;
}
box.textContent = 'بحمّل…';
imageSrc(m).then(function (u) {
if (!u) { box.textContent = 'مش قادر أفتح الصورة.'; return; }
box.textContent = '';
var im = document.createElement('img');
im.src = u;
box.appendChild(im);
});
}
function wireMedia() {
var anyEl = wrap.querySelector('.zk-file-any');
var imgEl = wrap.querySelector('.zk-file-img');
fileEl = anyEl || imgEl;
clipEl = wrap.querySelector('.zk-clip');
[anyEl, imgEl].forEach(function (el) {
if (!el) return;
el.addEventListener('change', function () { onPick(el); });
});
var sheet = wrap.querySelector('.zk-sheet');
if (sheet) {
sheet.addEventListener('click', function () {
setTimeout(function () { sheet.classList.remove('show'); }, 60);
});
}
if (clipEl && sheet) {
clipEl.addEventListener('click', function (e) {
e.preventDefault(); e.stopPropagation();
sheet.classList.toggle('show');
});
document.addEventListener('click', function (e) {
if (!sheet.classList.contains('show')) return;
if (sheet.contains(e.target) || clipEl.contains(e.target)) return;
sheet.classList.remove('show');
});
}
var micEl = wrap.querySelector('.zk-mic');
if (micEl) {
micEl.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (rec) stopRec(false); else startRec(); });
}
var rx = wrap.querySelector('.zk-rec-x');
if (rx) {
rx.addEventListener('click', function (e) { e.preventDefault(); stopRec(true); });
}
if (clipEl) {
}
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
})();
