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
    if (!state.done) state.done = {};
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
    return (subject.cards || []).filter(function (c) { return state.answered[c.id] !== undefined; }).length;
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

  /* ---------- audio (on-device speech, nothing downloaded) ---------- */
  var arabicVoice = null, voiceRetry = 0, speakingBtn = null;

  function pickVoice() {
    if (!('speechSynthesis' in window)) return null;
    var vs = window.speechSynthesis.getVoices() || [];
    if (!vs.length) return null;
    var eg = null, any = null;
    for (var i = 0; i < vs.length; i++) {
      var l = (vs[i].lang || '').toLowerCase();
      if (l.indexOf('ar') === 0) {
        if (!any) any = vs[i];
        if (l.indexOf('ar-eg') === 0 || l.indexOf('ar_eg') === 0) { eg = vs[i]; break; }
      }
    }
    arabicVoice = eg || any || null;
    return arabicVoice;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }

  /* numbers and operators the way a teacher says them out loud */
  var AR_ONES = ['صفر','واحد','اتنين','تلاتة','أربعة','خمسة','ستة','سبعة','تمانية','تسعة','عشرة',
    'حداشر','اتناشر','تلتاشر','أربعتاشر','خمستاشر','ستاشر','سبعتاشر','تمنتاشر','تسعتاشر'];
  var AR_TENS = ['', '', 'عشرين','تلاتين','أربعين','خمسين','ستين','سبعين','تمانين','تسعين'];
  var AR_HUND = ['','مية','ميتين','تلتمية','أربعمية','خمسمية','ستمية','سبعمية','تمنمية','تسعمية'];

  function arUnder1000(n) {
    var out = [], h = Math.floor(n / 100), r = n % 100;
    if (h) out.push(AR_HUND[h]);
    if (r) {
      if (r < 20) out.push(AR_ONES[r]);
      else {
        var t = Math.floor(r / 10), o = r % 10;
        out.push(o ? (AR_ONES[o] + ' و' + AR_TENS[t]) : AR_TENS[t]);
      }
    }
    return out.join(' و');
  }
  function arScale(n, one, two, few, many) {
    if (n === 1) return one;
    if (n === 2) return two;
    return arUnder1000(n) + ' ' + (n >= 3 && n <= 10 ? few : many);
  }
  function arInt(n) {
    if (!n) return 'صفر';
    var parts = [];
    var mi = Math.floor(n / 1000000), th = Math.floor((n % 1000000) / 1000), rest = n % 1000;
    if (mi) parts.push(arScale(mi, 'مليون', 'مليونين', 'ملايين', 'مليون'));
    if (th) parts.push(arScale(th, 'ألف', 'ألفين', 'آلاف', 'ألف'));
    if (rest) parts.push(arUnder1000(rest));
    return parts.join(' و');
  }
  function arNum(str) {
    var s = String(str).replace(/,/g, '');
    if (!/^[0-9]+(\.[0-9]+)?$/.test(s)) return str;
    var p = s.split('.');
    var out = arInt(parseInt(p[0], 10));
    if (p[1]) out += ' فاصلة ' + p[1].split('').map(function (d) { return AR_ONES[+d]; }).join(' ');
    return out;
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
    var parts = [card.title].concat(card.body || [], card.example ? [card.example.title].concat(card.example.lines || []) : [],
      ['سؤال', card.q.text], card.q.options || []);
    if (card.law) parts.push('القانون', card.law.name || '', card.law.formula || '');
    return parts.map(strip).filter(function (s) { return s; }).join('. ');
  }

  /* the tutor's answer, read aloud like a person: numbers as words, operators as words */
  function aiSpeakable(t) {
    var s = String(t || '').replace(/`/g, ' ');
    s = s.replace(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*%/g, function (m, n) { return arNum(n) + ' في المية'; });
    s = s.replace(/[0-9][0-9,]*(?:\.[0-9]+)?/g, function (m) { return arNum(m); });
    s = s.replace(/÷/g, ' مقسوم على ').replace(/×/g, ' في ')
         .replace(/[−–—]/g, ' ناقص ').replace(/=/g, ' يساوي ')
         .replace(/\+/g, ' زائد ').replace(/%/g, ' في المية ')
         .replace(/\//g, ' على ')
         .replace(/[()\[\]]/g, ' ')
         .replace(/\s+/g, ' ').trim();
    return s;
  }

  function stopSpeech() {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    stopClip();
    if (speakingBtn) {
      var b = speakingBtn;
      speakingBtn = null;
      b.dataset.playing = '0';
      b.classList.remove('on');
      if (b.classList.contains('ai-say')) b.textContent = '🔊 اسمع';
    }
  }

  /* a card that has a recorded clip in audio-map.json: play the clip, same button states */
  var CLIP = { audio: null, btn: null };

  function stopClip() {
    var a = CLIP.audio, b = CLIP.btn;
    CLIP.audio = null; CLIP.btn = null;
    if (a) { try { a.pause(); } catch (e) {} }
    if (b) {
      b.dataset.playing = '0';
      b.classList.remove('on');
      if (speakingBtn === b) speakingBtn = null;
    }
  }

  function speakClip(src, btn, fallback) {
    stopSpeech();
    stopClip();
    var a = new Audio(src);
    var clear = function () {
      CLIP.audio = null; CLIP.btn = null;
      if (btn) { btn.dataset.playing = '0'; btn.classList.remove('on'); }
      if (speakingBtn === btn) speakingBtn = null;
    };
    var done = function () {
      if (CLIP.audio !== a) return;
      clear();
    };
    /* a clip that will not load must not leave the button dead: read the card like before */
    var failed = function () {
      if (CLIP.audio !== a) return;
      clear();
      if (fallback) fallback();
    };
    CLIP.audio = a; CLIP.btn = btn || null;
    a.onended = done;
    a.onerror = failed;
    if (btn) {
      btn.dataset.playing = '1';
      btn.classList.add('on');
      speakingBtn = btn;
    }
    var p = a.play();
    if (p && p.catch) p.catch(failed);
    return true;
  }

  function speakText(text, btn, quiet) {
    if (!text) return false;
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      if (quiet) aiVoiceNote(); else toast('المتصفح ده مش بيدعم القراءة الصوتية');
      return false;
    }
    if (btn && btn.dataset.playing === '1') { stopSpeech(); return false; }
    stopSpeech();
    var v = pickVoice();
    if (!v) {
      if (voiceRetry < 10) { voiceRetry++; setTimeout(function () { speakText(text, btn, quiet); }, 300); return true; }
      if (quiet) aiVoiceNote();
      else toast('الصوت مش شغال على الجهاز ده.');
      return false;
    }
    voiceRetry = 0;
    var u = new SpeechSynthesisUtterance(text);
    u.voice = v;
    u.lang = v.lang;
    u.rate = 0.95;
    if (btn) {
      var done = function () {
        if (speakingBtn !== btn) return;
        speakingBtn = null;
        btn.dataset.playing = '0';
        btn.classList.remove('on');
        if (btn.classList.contains('ai-say')) btn.textContent = '🔊 اسمع';
      };
      u.onend = done;
      u.onerror = done;
      btn.dataset.playing = '1';
      btn.classList.add('on');
      if (btn.classList.contains('ai-say')) btn.textContent = '⏹ وقّف';
      speakingBtn = btn;
    }
    window.speechSynthesis.speak(u);
    return true;
  }

  function speakCard(card, btn) {
    if (btn && btn.dataset.playing === '1') { stopSpeech(); return; }
    /* pressing اسمع الشرح sets where أوتو starts: this card, then on in order */
    AU_START = card ? card.id : null;
    var voice = function () { speakText(speakable(card), btn, false); };
    var part = function () {
      dlgManLoad(function () {
        var p = dlgPartFor(card.id);
        if (p) { speakClip(dlgSrc(p), btn, function () {}); return; }
        voice();
      });
    };
    /* the card's own clip first: the shared lesson recording is only the fallback */
    auMapLoad(function () {
      var own = auMapSrc(card.id);
      if (!own) { part(); return; }
      fetch(own, { method: 'HEAD' }).then(function (r) {
        if (r && r.ok) speakClip(own, btn, function () {}); else part();
      }).catch(part);
    });
  }

  /* ---------- AI tutor: explains the card he is on, grounded in that card ---------- */
  var AI_MODELS = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite'];
  var AI_KEY_STORE = 'study-ai-key-v1';
  var AI_CACHE_STORE = 'study-ai-cache-v1';
  var AI_CACHE_MAX = 60;
  var AI_FOOT = 'بيجاوب من الكارت اللي انت واقف عليه بس · لو مش موجود في الكارت هيقولك';

  var AI_SYS = [
    'انت مدرّس محاسبة في معهد فني مصري، بتشرح لطالب فرقة تالتة تجارة امتحانه قريب. اتكلم زي مدرس دبلوم مصري: عامية بسيطة، جمل قصيرة، من غير فصحى ولا فلسفة ولا «وبالتالي فإن». قول الرقم، جاي منين، ورايح فين، وخلاص.',
    'اتكلم بالعامية المصرية بس، زي صاحبك اللي فاهم المادة، مش زي الكتاب.',
    'قواعد مش هتتكسر:',
    '1) كل كلامك لازم يطلع من الكارت اللي جالك في أول رسالة. ممنوع تجيب معلومة من بره الكارت.',
    '2) ممنوع تألّف أي رقم. أي رقم تكتبه لازم يكون مكتوب في الكارت بالحرف. لو محتاج رقم مش موجود، قول انه مش موجود في الكارت.',
    '3) لو الكارت مش فيه إجابة السؤال على طول، بص الأول: هل الكارت فيه جزء من الإجابة أو قاعدة تنفع؟ لو أيوه، قول اللي الكارت بيقوله بالحرف وخلّي g = card، وبيّن اللي الكارت مش بيقوله. لو الكارت مالوش أي علاقة بالسؤال خالص، خلي g = outside، وقول بصراحة ان الكارت ده مش بيغطي النقطة دي، وفي سطر واحد بعدها قول الكارت بيغطي ايه عشان يعرف يدور فين.',
    '4) لو الكارت فيه سؤال اختيارات وهو لسه مجاوبش، ساعده يفكر من غير ما تقوله أنهي اختيار الصح.',
    '5) اشرح بخطوات قصيرة، كل خطوة في سطر لوحدها. 6 سطور كفاية للشرح، وسطرين أو تلاتة للرد على سؤال.',
    '6) أي معادلة فيها أكتر من رقم، اكتبها لوحدها في سطر منفصل، من أولها لآخرها، من غير أي كلمة عربي في نصها. استخدم = بين الخطوات ومتكتبش كلام زي «هيدونا» أو «بتساوي» جوه المعادلة. مثال: (10,000 − 500) ÷ (1,000 − 50) = 9,500 ÷ 950 = 10. وبعد السطر ده اشرح بالعربي.',
    '7) متبدأش بترحيب ولا كلام زيادة زي «بص يا سيدي» — ادخل في الموضوع على طول، ومتستخدمش أمثلة من بره الكارت.',
    '8) سكريبت مسموع (s) ليه 90 كلمة بالكتير، ومكتوب عشان يتسمع لوحده من غير ما يبص على الشاشة — ممنوع «الجدول فوق» أو «زي ما شفت في الكارت». وفيه كمان مفتاح s: نفس الرد بس مكتوب عشان يتقال بصوت عالي زي مدرس. جمل قصيرة، وقفات، كلام زي «تعالى نحسبها مع بعض» و«خد بالك» و«يعني إيه». من غير أقواس ولا رموز — قول «مقسوم على» و«في». لو فيه مثال بالأرقام امشي عليه: الأرقام اللي بدأنا بيها، الخطوة، النتيجة، والحاجة اللي يخد باله منها. لو الكارت مفهوم: هو إيه، وليه مهم، وبيتلخبط مع إيه. 45 ثانية بالكتير.',
    'ردّك JSON فيه تلات مفاتيح: g (card أو outside) و a (الشرح المكتوب للشاشة) و s (السكريبت المسموع).'
  ].join('\n');

  var AI_SCHEMA = {
    type: 'OBJECT',
    properties: {
      g: { type: 'STRING', enum: ['card', 'outside'] },
      a: { type: 'STRING' },
      s: { type: 'STRING' }
    },
    required: ['g', 'a', 's']
  };

  var AI_CSS = [
'.ai-wrap{position:fixed;inset:0;z-index:80;display:none}',
'.ai-wrap.show{display:block}',
'.ai-wrap .ai-back{position:absolute;inset:0;background:rgba(22,50,79,.42)}',
'.ai-sheet{position:absolute;left:0;right:0;bottom:0;height:88vh;background:#FFFCF3;border-radius:20px 20px 0 0;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 -8px 30px rgba(22,50,79,.25)}',
      '.ai-wrap.imgcard .ai-sheet{height:46vh}',
'.ai-top{display:flex;align-items:center;gap:10px;padding:11px 13px;border-bottom:1px solid #E6DCC8;background:#FFFCF3}',
'.ai-h{display:flex;flex-direction:column;min-width:0;flex:1}',
'.ai-ttl{font-weight:700;font-size:15px;color:#16324F}',
'.ai-sub{font-size:11.5px;color:#8C8676;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
'.ai-x,.ai-gear{font:inherit;font-size:15px;border:1px solid #E6DCC8;background:#fff;color:#4B5F72;border-radius:99px;width:32px;height:32px;cursor:pointer;line-height:1;padding:0;flex:0 0 auto}',
'.ai-msgs{flex:1;overflow-y:auto;padding:14px 13px 6px;display:flex;flex-direction:column;gap:9px;-webkit-overflow-scrolling:touch}',
'.ai-u{align-self:flex-start;background:#16324F;color:#fff;border-radius:14px 14px 4px 14px;padding:9px 12px;font-size:15px;max-width:86%;line-height:1.7}',
'.ai-a{align-self:flex-end;background:#fff;border:1px solid #E6DCC8;border-radius:14px 14px 14px 4px;padding:9px 12px 7px;max-width:93%;font-size:15.5px;line-height:1.9;color:#16324F}',
'.ai-a.out{border-right:3px solid #C7A032}',
'.ai-badge{display:inline-block;font-size:11px;font-weight:700;border-radius:99px;padding:2px 8px;margin-bottom:6px;background:#EDF5F0;color:#2E6B4F;border:1px solid #CFE3D8}',
'.ai-a.out .ai-badge{background:#FBF0DC;color:#8A6A12;border-color:#EADFC2}',
'.ai-row{display:flex;align-items:center;gap:8px;margin-top:7px}',
'.ai-say{font:inherit;font-size:12px;border:1px solid #E6DCC8;background:#fff;color:#4B5F72;border-radius:99px;padding:3px 10px;cursor:pointer}',
'.ai-say.on{background:#16324F;color:#fff;border-color:#16324F}',
'.ai-kb{font-size:11px;color:#8C8676;margin-right:auto;font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate}',
'.ai-msgs .f{white-space:normal}',
'.ai-think{align-self:flex-end;font-size:14px;color:#8C8676;padding:8px 12px;border:1px dashed #E6DCC8;border-radius:14px}',
'.ai-retry{font:inherit;font-size:12.5px;font-weight:700;border:1px solid #E5C8C0;background:#fff;color:#8C3A2B;border-radius:99px;padding:4px 12px;margin:8px 0 0;cursor:pointer;display:inline-block}',
'.ai-err{align-self:flex-end;background:#F8EDEA;border:1px solid #E5C8C0;color:#8C3A2B;border-radius:14px;padding:10px 12px;font-size:14.5px;max-width:93%;line-height:1.8}',
'.ai-in{display:flex;gap:8px;padding:9px 12px;border-top:1px solid #E6DCC8;background:#FFFCF3;align-items:flex-end}',
'.ai-in textarea{flex:1;font:inherit;font-size:15px;padding:9px 12px;border:1px solid #E6DCC8;border-radius:14px;resize:none;max-height:110px;background:#fff;color:#16324F;line-height:1.6}',
'.ai-send{font:inherit;font-weight:700;font-size:14px;border:none;background:#16324F;color:#fff;border-radius:14px;padding:11px 14px;cursor:pointer;flex:0 0 auto}',
'.ai-send:disabled{opacity:.45}',
'.ai-foot{font-size:11px;color:#8C8676;text-align:center;padding:0 12px 8px;background:#FFFCF3;line-height:1.6}',
'.ai-setup{padding:4px 2px}',
'.ai-sh{margin:0 0 10px;font-size:15px;line-height:1.8;color:#16324F;font-weight:700}',
'.ai-steps{margin:0 0 12px;padding:0 18px 0 0;font-size:14.5px;line-height:1.9;color:#4B5F72}',
'.ai-steps li{margin:0 0 6px}',
'.ai-steps a{color:#16324F}',
'.ai-key{width:100%;font:inherit;font-size:14px;padding:11px 12px;border:1px solid #E6DCC8;border-radius:12px;background:#fff;color:#16324F;direction:ltr;text-align:left;box-sizing:border-box}',
'.ai-krow{display:flex;gap:8px;margin:9px 0 0}',
'.ai-save{font:inherit;font-weight:700;font-size:14px;border:none;background:#16324F;color:#fff;border-radius:12px;padding:11px 15px;cursor:pointer}',
'.ai-clear{font:inherit;font-size:14px;border:1px solid #E6DCC8;background:#fff;color:#4B5F72;border-radius:12px;padding:11px 15px;cursor:pointer}',
'.ai-note{font-size:12.5px;color:#8C8676;line-height:1.8;margin:11px 0 0}',
'.drill{margin:0 0 10px;background:#FBF6E9;border:1px solid #EADFC2;border-right:3px solid #C7A032;border-radius:12px;padding:9px 11px}',
'.drill-h{font-size:11.5px;font-weight:700;color:#8C8676;margin:0 0 5px}',
'.drill ul{margin:0;padding:0;list-style:none}',
'.drill li{font-size:14.5px;line-height:1.75;color:#16324F;margin:0 0 4px}',
'.drill li:last-child{margin:0}',
'.drill-img{padding:0;overflow:hidden}',
'.drill-img img{display:block;width:100%;height:auto;border-radius:11px}',
'.ai-say-warn{align-self:flex-end;font-size:12.5px;color:#7A6A3A;background:#FBF6E9;border:1px solid #EADFC2;border-radius:12px;padding:8px 11px;line-height:1.7;max-width:93%}',
'.card-top .chip{max-width:40%;line-height:1.35}',
'.card-top .say,.card-top .ai-b{white-space:nowrap;flex:0 0 auto;font-size:11.5px;padding:3px 9px}',
'.card-top .ai-b{margin-right:0;background:#FBF0DC;border:1px solid #EADFC2;color:#8A6A12;border-radius:99px;font:inherit;font-size:12.5px;padding:4px 11px;cursor:pointer;font-weight:700}',
'.card-top .ai-b:active{background:#F5E6C8}'
  ].join('\n');

  var aiEl = null, aiMsgs = null, aiQ = null, aiFoot = null, aiSub = null;
  var aiCard = null, aiCardId = null, aiConv = [], aiBusy = false;

  function aiKey() { try { return localStorage.getItem(AI_KEY_STORE) || ''; } catch (e) { return ''; } }
  function aiSetKey(k) {
    try { if (k) localStorage.setItem(AI_KEY_STORE, k); else localStorage.removeItem(AI_KEY_STORE); } catch (e) {}
  }

  function aiTxt(s) {
    return String(s == null ? '' : s)
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ').trim();
  }

  function aiCardCtx(c) {
    var L = ['العنوان: ' + aiTxt(c.title)];
    if (c.sec) L.push('الفصل: ' + aiTxt(c.sec));
    if (c.body && c.body.length) L.push('الشرح: ' + c.body.map(aiTxt).join(' '));
    if (c.example) L.push('المثال: ' + aiTxt(c.example.title) + ' — ' + (c.example.lines || []).map(aiTxt).join(' '));
    if (c.law) {
      var s = 'القانون: ' + aiTxt(c.law.name || '') + ' — الصيغة: ' + aiTxt(c.law.formula || '');
      if (c.law.when) s += ' — بيتستخدم: ' + aiTxt(c.law.when);
      if (c.law.not) s += ' — ما بيتستخدمش: ' + aiTxt(c.law.not);
      L.push(s);
    }
    if (c.drill && c.drill.lines && c.drill.lines.length) {
      L.push('بيانات السؤال اللي هو شايفها فوق السؤال: ' + c.drill.lines.map(aiTxt).join(' '));
    } else if (c.drillImg && c.drillImg.src) {
      L.push('بيانات السؤال موجودة في صورة جوه الكارت وانت مش شايفها. لو سأل عن أرقام منها، قول له بصراحة انك مش شايف الصورة واقراها هو من الصورة.');
    }
    if (c.q) {
      var q = 'السؤال السريع: ' + aiTxt(c.q.text) + ' — الاختيارات: ' + (c.q.options || []).map(aiTxt).join(' / ');
      if (state.answered[c.id] !== undefined && c.q.correct != null) {
        q += ' — جاوب رقم ' + (state.answered[c.id] + 1) + ' والصح رقم ' + (c.q.correct + 1) + ': ' + aiTxt(c.q.why || '');
      }
      L.push(q);
    }
    return L.join('\n');
  }

  function aiFirstPrompt(c) {
    return 'الكارت:\n' + aiCardCtx(c) + '\n\nاشرحلي الكارت ده خطوة خطوة بالعامية، وإيه اللي المفروض أفهمه منه للامتحان. ولو فيه مثال بالأرقام، امشي عليه بالحساب خطوة خطوة.';
  }

  function aiHash(card) {
    var s = JSON.stringify(card), h = 0;
    for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; }
    return h;
  }
  function aiCacheRead() {
    try { return JSON.parse(localStorage.getItem(AI_CACHE_STORE) || '{}') || {}; } catch (e) { return {}; }
  }
  function aiCacheGet(card) {
    var m = aiCacheRead(), e = m[card.id];
    if (!e || e.h !== aiHash(card) || typeof e.a !== 'string') return null;
    return e;
  }
  function aiCachePut(card, g, a, s) {
    var m = aiCacheRead();
    m[card.id] = { h: aiHash(card), g: g, a: a, s: s || '', t: Date.now() };
    var ks = Object.keys(m);
    if (ks.length > AI_CACHE_MAX) {
      ks.sort(function (x, y) { return (m[x].t || 0) - (m[y].t || 0); });
      ks.slice(0, ks.length - AI_CACHE_MAX).forEach(function (k) { delete m[k]; });
    }
    try { localStorage.setItem(AI_CACHE_STORE, JSON.stringify(m)); } catch (e) {}
  }

  function aiByteLen(s) {
    try { return new Blob([s]).size; } catch (e) { return String(s).length; }
  }

  /* rich text. The card data wraps every math run in .f (direction:ltr; unicode-bidi:isolate)
     because numbers and operators otherwise reorder inside an RTL line. The model's answer gets
     the same treatment here: consecutive math tokens become one .f span, Arabic stays outside. */
  var AI_AR = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
  var AI_ARP = /[\u060c\u061b\u061f\u066a-\u066d\u06d4]/g;
  var AI_OP = /^[()\[\]{}+\-\u2212\u2013\u2014\u00d7\u00f7=<>%~\/]+$/;

  function aiF(box, str) {
    var sp = document.createElement('span');
    sp.className = 'f';
    sp.textContent = str;
    box.appendChild(sp);
  }

  function aiPlain(box, str) {
    var parts = String(str).split(/(\s+)/);
    var buf = '', digit = false;
    function flush() {
      if (!buf) return;
      var tail = buf.match(/\s+$/);
      var core = tail ? buf.slice(0, buf.length - tail[0].length) : buf;
      if (digit && core) aiF(box, core);
      else if (core) box.appendChild(document.createTextNode(core));
      if (tail) box.appendChild(document.createTextNode(tail[0]));
      buf = ''; digit = false;
    }
    parts.forEach(function (p) {
      if (!p) return;
      if (/^\s+$/.test(p)) {
        if (buf) buf += p; else box.appendChild(document.createTextNode(p));
        return;
      }
      var isMath = !AI_AR.test(p.replace(AI_ARP, '')) && (/[0-9]/.test(p) || AI_OP.test(p));
      if (isMath) {
        var tail2 = p.match(/[.:\u060c]+$/);
        var core2 = tail2 ? p.slice(0, p.length - tail2[0].length) : p;
        if (core2) {
          if (digit || /[0-9]/.test(core2) || /^[(\[]+$/.test(core2)) {
            buf += core2;
            if (/[0-9]/.test(core2)) digit = true;
          } else {
            flush();
            box.appendChild(document.createTextNode(core2));
          }
        }
        if (tail2) {
          flush();
          box.appendChild(document.createTextNode(tail2[0]));
        }
      } else {
        flush();
        box.appendChild(document.createTextNode(p));
      }
    });
    flush();
  }

  function aiRich(box, text) {
    String(text || '').replace(/`/g, '').split('\n').forEach(function (line, i) {
      if (i) box.appendChild(document.createElement('br'));
      aiPlain(box, line);
    });
  }

  function aiClearMsgs() { if (aiMsgs) aiMsgs.innerHTML = ''; }

  function aiAnswerEl(g, text, bytes, cached, auto, script, card) {
    var wrap = document.createElement('div');
    wrap.className = 'ai-a' + (g === 'outside' ? ' out' : '');
    var badge = document.createElement('div');
    badge.className = 'ai-badge';
    badge.textContent = g === 'outside' ? 'مش في الكارت' : 'من الكارت';
    var body = document.createElement('div');
    aiRich(body, text);
    var row = document.createElement('div');
    row.className = 'ai-row';
    var say = document.createElement('button');
    say.className = 'ai-say';
    say.type = 'button';
    say.textContent = '🔊 اسمع';
    say.onclick = function () {
      if (aiKey()) { aiSpeakScript(card || aiCard, script || text, say); return; }
      speakText(aiSpeakable(text), say);
    };
    row.appendChild(say);
    var kb = document.createElement('span');
    kb.className = 'ai-kb';
    kb.textContent = cached ? 'محفوظ · 0 كيلو' : (bytes ? (bytes / 1024).toFixed(1) + ' كيلو' : '');
    row.appendChild(kb);
    wrap.appendChild(badge);
    wrap.appendChild(body);
    wrap.appendChild(row);
    aiMsgs.appendChild(wrap);
    aiMsgs.scrollTop = aiMsgs.scrollHeight;
    if (auto) aiSpeakScript(card || aiCard, script || text, say);
    return wrap;
  }

  function aiSpeakable(t) {
    return String(t || '')
      .replace(/`/g, ' ')
      .replace(/÷/g, ' على ').replace(/×/g, ' في ').replace(/[−–—]/g, ' ناقص ')
      .replace(/=/g, ' يساوي ').replace(/%/g, ' في المية ')
      .replace(/\s+/g, ' ').trim();
  }

  function aiUserEl(text) {
    var el = document.createElement('div');
    el.className = 'ai-u';
    el.textContent = text;
    aiMsgs.appendChild(el);
    aiMsgs.scrollTop = aiMsgs.scrollHeight;
  }

  function aiNoteEl(cls, text) {
    var el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    aiMsgs.appendChild(el);
    aiMsgs.scrollTop = aiMsgs.scrollHeight;
    return el;
  }

  function aiErrEl(text, retryText) {
    var el = aiNoteEl('ai-err', text);
    if (!retryText) return el;
    var b = document.createElement('button');
    b.className = 'ai-retry';
    b.type = 'button';
    b.textContent = 'جرب تاني';
    b.onclick = function () {
      if (b.disabled) return;
      b.disabled = true;
      if (!aiConv.length || aiConv[aiConv.length - 1].role !== 'user') {
        aiConv.push({ role: 'user', text: retryText });
      }
      if (el.parentNode) el.parentNode.removeChild(el);
      aiRun('بيفكر…');
    };
    el.appendChild(b);
    return el;
  }

  /* ---------- generated voice: Gemini TTS -> MP3 in the browser -> IndexedDB ---------- */
  var TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
  var TTS_VOICE = 'Charon';
  var TTS_KBPS = 48;
  var TTS_CAP = 24;
  var ttsPromise = null, ttsAudio = null, ttsUrl = null, ttsBtn = null, ttsBusy = false;

  function aiHashStr(s) {
    var h = 0, str = String(s);
    for (var i = 0; i < str.length; i++) { h = (h * 31 + str.charCodeAt(i)) | 0; }
    return h;
  }

  function idbOpen() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open('study-tts', 1);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains('a')) db.createObjectStore('a');
        if (!db.objectStoreNames.contains('m')) db.createObjectStore('m');
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function idbGet(store, key) {
    return idbOpen().then(function (db) {
      return new Promise(function (res) {
        var t = db.transaction(store, 'readonly');
        var q = t.objectStore(store).get(key);
        q.onsuccess = function () { res(q.result || null); };
        q.onerror = function () { res(null); };
      });
    }).catch(function () { return null; });
  }
  function idbPut(store, key, val) {
    return idbOpen().then(function (db) {
      return new Promise(function (res) {
        var t = db.transaction(store, 'readwrite');
        t.objectStore(store).put(val, key);
        t.oncomplete = function () { res(true); };
        t.onerror = function () { res(false); };
      });
    }).catch(function () { return false; });
  }
  function idbDel(store, key) {
    return idbOpen().then(function (db) {
      return new Promise(function (res) {
        var t = db.transaction(store, 'readwrite');
        t.objectStore(store).delete(key);
        t.oncomplete = function () { res(true); };
        t.onerror = function () { res(false); };
      });
    }).catch(function () { return false; });
  }

  function ttsRemember(key) {
    return idbGet('m', 'order').then(function (list) {
      list = (list || []).filter(function (k) { return k !== key; });
      list.push(key);
      var drop = list.slice(0, Math.max(0, list.length - TTS_CAP));
      list = list.slice(-TTS_CAP);
      return Promise.all(drop.map(function (k) { return idbDel('a', k); })).then(function () {
        return idbPut('m', 'order', list);
      });
    });
  }

  function loadEncoder() {
    if (window.lamejs) return Promise.resolve(window.lamejs);
    if (ttsPromise) return ttsPromise;
    ttsPromise = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = 'assets/lame.min.js';
      s.onload = function () { if (window.lamejs) res(window.lamejs); else rej(new Error('encoder')); };
      s.onerror = function () { rej(new Error('encoder')); };
      document.head.appendChild(s);
    });
    return ttsPromise;
  }

  function b64ToBytes(b64) {
    var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function wavToPcm(bytes) {
    if (bytes.length > 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
      var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), off = 12;
      while (off + 8 <= bytes.length) {
        var id = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
        var size = dv.getUint32(off + 4, true);
        if (id === 'data') {
          var start = off + 8;
          var len = Math.min(size, bytes.length - start);
          return { pcm: new Int16Array(bytes.buffer, bytes.byteOffset + start, Math.floor(len / 2)), rate: 24000 };
        }
        off += 8 + size + (size % 2);
      }
    }
    return { pcm: new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / 2)), rate: 24000 };
  }

  function encodeMp3(lame, pcm, rate, kbps) {
    var enc = new lame.Mp3Encoder(1, rate, kbps);
    var chunks = [], block = 1152;
    for (var i = 0; i < pcm.length; i += block) {
      var sub = pcm.subarray(i, Math.min(i + block, pcm.length));
      var b = enc.encodeBuffer(sub);
      if (b.length) chunks.push(new Uint8Array(b));
    }
    var f = enc.flush();
    if (f.length) chunks.push(new Uint8Array(f));
    return new Blob(chunks, { type: 'audio/mpeg' });
  }

  function ttsFetch(script, i) {
    i = i || 0;
    var body = JSON.stringify({
      contents: [{ parts: [{ text: script }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } } }
    });
    return fetch('https://generativelanguage.googleapis.com/v1beta/models/' + TTS_MODELS[i] + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiKey() },
      body: body
    }).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) {
          if (i + 1 < TTS_MODELS.length && (r.status === 429 || r.status === 404 || r.status >= 500)) {
            return ttsFetch(script, i + 1);
          }
          throw new Error('tts ' + r.status);
        }
        var j = JSON.parse(t);
        var part = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).filter(function (p) { return p.inlineData; })[0];
        if (!part) throw new Error('tts empty');
        return b64ToBytes(part.inlineData.data);
      });
    });
  }

  function stopTts() {
    if (ttsAudio) { try { ttsAudio.pause(); } catch (e) {} ttsAudio = null; }
    if (ttsUrl) { try { URL.revokeObjectURL(ttsUrl); } catch (e) {} ttsUrl = null; }
    if (ttsBtn) {
      var b = ttsBtn; ttsBtn = null;
      b.dataset.playing = '0';
      b.classList.remove('on');
      b.textContent = '🔊 اسمع';
    }
  }

  function playMp3(blob, btn) {
    stopTts();
    stopSpeech();
    ttsUrl = URL.createObjectURL(blob);
    ttsAudio = new Audio(ttsUrl);
    ttsBtn = btn || null;
    if (btn) { btn.dataset.playing = '1'; btn.classList.add('on'); btn.textContent = '⏹ وقّف'; }
    ttsAudio.onended = function () { stopTts(); };
    ttsAudio.onerror = function () { stopTts(); };
    var p = ttsAudio.play();
    if (p && p.catch) p.catch(function () { stopTts(); });
  }

  function aiSpeakScript(card, script, btn) {
    if (!script || !aiKey()) return false;
    if (btn && btn.dataset.playing === '1') { stopTts(); return false; }
    stopTts();
    var key = card.id + '|' + aiHashStr(script);
    if (btn) { btn.textContent = '⏳'; btn.classList.add('on'); }
    ttsBusy = true;
    idbGet('a', key).then(function (hit) {
      if (hit) return hit;
      return ttsFetch(script).then(function (bytes) {
        return loadEncoder().then(function (lame) {
          var w = wavToPcm(bytes);
          var blob = encodeMp3(lame, w.pcm, w.rate, TTS_KBPS);
          idbPut('a', key, blob).then(function () { ttsRemember(key); });
          return blob;
        });
      });
    }).then(function (blob) {
      ttsBusy = false;
      if (blob) playMp3(blob, btn);
      else if (btn) { btn.textContent = '🔊 اسمع'; btn.classList.remove('on'); }
    }).catch(function () {
      ttsBusy = false;
      if (btn) { btn.textContent = '🔊 اسمع'; btn.classList.remove('on'); }
      if ('speechSynthesis' in window && pickVoice()) speakText(aiSpeakable(script), btn, true);
    });
    return true;
  }

  var aiVoiceWarned = false;
  function aiVoiceNote() {
    if (aiVoiceWarned || !aiMsgs) return;
    aiVoiceWarned = true;
    aiNoteEl('ai-say-warn', 'الصوت مش شغال على الموبايل ده، فاقرا الشرح هنا.');
  }

  function aiSetup(msg) {
    aiClearMsgs();
    var box = document.createElement('div');
    box.className = 'ai-setup';
    box.innerHTML =
      '<p class="ai-sh">عشان أشرحلك، محتاج مفتاح Gemini بتاعك — مرة واحدة بس وبعدين خلاص.</p>' +
      '<ol class="ai-steps">' +
      '<li>افتح <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> وسجّل دخول بحساب جوجل بتاعك.</li>' +
      '<li>دوس <b>Create API key</b> وانسخ المفتاح اللي هيظهر.</li>' +
      '<li>الصقه هنا. الحاجة دي مجانية ومش هتخصم منك فلوس.</li>' +
      '</ol>' +
      '<input class="ai-key" id="ai-key" type="text" placeholder="API key" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off">' +
      '<div class="ai-krow"><button class="ai-save" id="ai-save">احفظ المفتاح</button>' +
      '<button class="ai-clear" id="ai-clear">مسح</button></div>' +
      '<p class="ai-note">المفتاح بيتخزن على الموبايل ده بس، ومش بيتبعت لحاجة غير جوجل. لو حد تاني بيستخدم الموبايل، دوس مسح.</p>';
    aiMsgs.appendChild(box);
    var input = document.getElementById('ai-key');
    var save = document.getElementById('ai-save');
    var clear = document.getElementById('ai-clear');
    if (msg) aiNoteEl('ai-err', msg);
    save.onclick = function () {
      var v = (input.value || '').trim();
      if (v.length < 20) { input.focus(); aiNoteEl('ai-err', 'المفتاح ده شكله ناقص. انسخه كله تاني.'); return; }
      aiSetKey(v);
      aiConv = [];
      aiClearMsgs();
      aiExplain();
    };
    clear.onclick = function () { aiSetKey(''); input.value = ''; };
  }

  function aiStyle() {
    if (document.getElementById('ai-style')) return;
    var st = document.createElement('style');
    st.id = 'ai-style';
    /* equations are nowrap inline-blocks in style.css; on a narrow phone a long one overflows
       and the page scrolls sideways. Let them wrap inside the column instead. */
    st.textContent = AI_CSS + '\n' +
      '.card .f{white-space:normal;max-width:100%}\n' +
      '.card p,.card li,.card .q-t{overflow-wrap:break-word;min-width:0}\n' +
      'html,body{overflow-x:hidden}';
    document.head.appendChild(st);
  }

  function ensureAI() {
    aiStyle();
    if (aiEl) return;
    aiEl = document.createElement('div');
    aiEl.className = 'ai-wrap';
    aiEl.innerHTML =
      '<div class="ai-back" id="ai-back"></div>' +
      '<div class="ai-sheet" role="dialog" aria-modal="true" aria-label="المدرّس">' +
      '<div class="ai-top"><button class="ai-x" id="ai-x" type="button" aria-label="قفل">✕</button>' +
      '<div class="ai-h"><span class="ai-ttl">المدرّس</span><span class="ai-sub" id="ai-sub"></span></div>' +
      '<button class="ai-gear" id="ai-gear" type="button" aria-label="المفتاح">⚙</button></div>' +
      '<div class="ai-msgs" id="ai-msgs"></div>' +
      '<div class="ai-in"><textarea id="ai-q" rows="1" placeholder="اسأل أي حاجة في الكارت ده…"></textarea>' +
      '<button class="ai-send" id="ai-send" type="button">ابعث</button></div>' +
      '<div class="ai-foot" id="ai-foot"></div></div>';
    document.body.appendChild(aiEl);

    aiMsgs = document.getElementById('ai-msgs');
    aiQ = document.getElementById('ai-q');
    aiFoot = document.getElementById('ai-foot');
    aiSub = document.getElementById('ai-sub');
    aiFoot.textContent = AI_FOOT;

    document.getElementById('ai-x').onclick = aiClose;
    document.getElementById('ai-back').onclick = aiClose;
    document.getElementById('ai-gear').onclick = function () { aiSetup(''); };
    document.getElementById('ai-send').onclick = aiSend;
    aiQ.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiSend(); }
    });
    aiQ.addEventListener('input', function () {
      aiQ.style.height = 'auto';
      aiQ.style.height = Math.min(aiQ.scrollHeight, 110) + 'px';
    });
  }

  function aiClose() {
    if (!aiEl) return;
    stopSpeech();
    stopTts();
    aiEl.classList.remove('show');
    document.body.style.overflow = '';
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  }

  function aiRevealImg(card) {
    if (!aiEl) return;
    var el = document.querySelector('.card[data-id="' + card.id + '"]');
    if (!el) return;
    var img = el.querySelector('.drill-img img');
    var sheet = aiEl.querySelector('.ai-sheet');
    if (!img || !sheet) return;
    var top = sheet.getBoundingClientRect().top;
    var r = img.getBoundingClientRect();
    var sc = el.parentElement;
    while (sc && sc !== document.body) {
      var st = getComputedStyle(sc);
      if (/(auto|scroll)/.test(st.overflowY) && sc.scrollHeight > sc.clientHeight + 20) break;
      sc = sc.parentElement;
    }
    var avail = top - 12;
    if (r.height <= avail) {
      var d1 = r.bottom - (top - 10);
      if (d1 <= 0) return;
      if (sc && sc !== document.body) sc.scrollTop += d1; else window.scrollBy(0, d1);
    } else {
      var cr = (sc && sc !== document.body) ? sc.getBoundingClientRect() : { top: 0 };
      var d2 = r.top - cr.top - 10;
      if (sc && sc !== document.body) sc.scrollTop += d2; else window.scrollBy(0, d2);
    }
  }

  function aiOpen(card) {
    ensureAI();
    if (aiCardId !== card.id) {
      aiCardId = card.id; aiConv = []; aiClearMsgs();
    }
    aiCard = card;
    aiEl.classList.add('show');
    document.body.style.overflow = 'hidden';
    aiSub.textContent = card.title;
    if (card.drillImg && card.drillImg.src) {
      aiEl.classList.add('imgcard');
      setTimeout(function () { aiRevealImg(card); }, 80);
    } else {
      aiEl.classList.remove('imgcard');
    }
    if (!aiKey()) { aiSetup(''); return; }
    if (!aiConv.length) {
      var hit = aiCacheGet(card);
      if (hit) {
        aiConv = [{ role: 'user', text: aiFirstPrompt(card) }, { role: 'model', text: hit.a }];
        aiAnswerEl(hit.g, hit.a, 0, true, false, hit.s || hit.a, card);
      } else {
        aiExplain();
      }
    }
  }
  window.studyAI = function (id) {
    var c = cardById(id);
    if (c) aiOpen(c);
  };

  function aiExplain() {
    if (!aiCard) return;
    aiConv = [{ role: 'user', text: aiFirstPrompt(aiCard) }];
    aiRun('بيفكر…');
  }

  function aiSend() {
    var q = (aiQ && aiQ.value ? aiQ.value : '').trim();
    if (!q || aiBusy) return;
    if (!aiKey()) { aiSetup(''); return; }
    if (!aiCard) return;
    stopSpeech();
    stopTts();
    aiQ.value = '';
    aiQ.style.height = 'auto';
    aiUserEl(q);
    aiConv.push({ role: 'user', text: q });
    aiRun('بيفكر…');
  }

  function aiBody(msgs) {
    return JSON.stringify({
      systemInstruction: { parts: [{ text: AI_SYS }] },
      contents: msgs.map(function (m) { return { role: m.role, parts: [{ text: m.text }] }; }),
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 512,
        responseMimeType: 'application/json',
        responseSchema: AI_SCHEMA
      }
    });
  }

  function aiErrText(status, detail) {
    var d = String(detail || '');
    if (status === 400 || status === 403) {
      if (/API key|API_KEY|invalid/i.test(d)) return 'المفتاح مش مقبول. اعمل مفتاح جديد من الرابط اللي فوق والصقه تاني.';
      return 'الطلب اترفض (' + status + '). جرب تاني، ولو كررت، اعمل مفتاح جديد.';
    }
    if (status === 404) return 'الموديل مش متاح على المفتاح ده. جرب تحدّث الصفحة.';
    if (status === 429) return 'الحد المجاني خلص دلوقتي. استنى دقيقة وجرب تاني.';
    if (status >= 500) return 'سيرفر جوجل مش راد دلوقتي. جرب تاني بعد شوية.';
    return 'حصلت مشكلة (' + status + '). جرب تاني.';
  }

  function aiParse(raw) {
    var t = String(raw || '').trim();
    t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    var o = null;
    try { o = JSON.parse(t); } catch (e) { o = null; }
    if (o && typeof o.a === 'string' && o.a.trim()) {
      return {
        g: o.g === 'outside' ? 'outside' : 'card',
        a: o.a.trim(),
        s: typeof o.s === 'string' ? o.s.trim() : ''
      };
    }
    return { g: 'card', a: t, s: '' };
  }

  function aiCall(body, i, tries) {
    i = i || 0;
    tries = tries || 0;
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + AI_MODELS[i] + ':generateContent';
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiKey() },
      body: body
    }).then(function (r) {
      return r.text().then(function (t) { return { ok: r.ok, status: r.status, text: t }; });
    }).then(function (res) {
      if (!res.ok && i + 1 < AI_MODELS.length &&
          (res.status === 404 || (res.status === 400 && /no longer available|not found/i.test(res.text)))) {
        return aiCall(body, i + 1, 0);
      }
      if (!res.ok && res.status === 503 && tries < 1) {
        return new Promise(function (done) {
          setTimeout(function () { done(aiCall(body, i, tries + 1)); }, 1500);
        });
      }
      return res;
    });
  }

  function aiRun(label) {
    if (aiBusy) return;
    aiBusy = true;
    var send = document.getElementById('ai-send');
    if (send) send.disabled = true;
    var thinking = aiNoteEl('ai-think', label || 'بيفكر…');

    var msgs = aiConv.length > 3 ? [aiConv[0]].concat(aiConv.slice(-2)) : aiConv.slice();
    var body = aiBody(msgs);
    var sentBytes = aiByteLen(body);
    var userText = (aiConv.length && aiConv[aiConv.length - 1].role === 'user') ? aiConv[aiConv.length - 1].text : '';

    aiCall(body, 0).then(function (res) {
      var recvBytes = aiByteLen(res.text);
      if (!res.ok) {
        if (thinking && thinking.parentNode) thinking.parentNode.removeChild(thinking);
        aiErrEl(aiErrText(res.status, res.text), userText);
        if (aiConv.length && aiConv[aiConv.length - 1].role === 'user') aiConv.pop();
        return;
      }
      var data = null;
      try { data = JSON.parse(res.text); } catch (e) { data = null; }
      var parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content &&
        data.candidates[0].content.parts) || [];
      var raw = parts.map(function (p) { return p.text || ''; }).join('');
      if (thinking && thinking.parentNode) thinking.parentNode.removeChild(thinking);
      if (!raw.trim()) {
        aiNoteEl('ai-err', 'مفيش رد. جرب تسأل بطريقة تانية.');
        if (aiConv.length && aiConv[aiConv.length - 1].role === 'user') aiConv.pop();
        return;
      }
      var ans = aiParse(raw);
      aiConv.push({ role: 'model', text: ans.a });
      aiAnswerEl(ans.g, ans.a, sentBytes + recvBytes, false, false, ans.s || ans.a, aiCard);
      if (aiConv.length === 2) aiCachePut(aiCard, ans.g, ans.a, ans.s);
    }).catch(function () {
      if (thinking && thinking.parentNode) thinking.parentNode.removeChild(thinking);
      aiErrEl('مفيش نت، أو السيرفر مش راد. اتأكد من الاتصال وجرب تاني.', userText);
      if (aiConv.length && aiConv[aiConv.length - 1].role === 'user') aiConv.pop();
    }).then(function () {
      aiBusy = false;
      if (send) send.disabled = false;
    });
  }

  /* ---------- auto mode: one card at a time, question spoken, waits for him ---------- */
  var AU = { on: false, list: [], i: 0, card: null, busy: false, audio: null, url: null, stopped: false, phase: '', asked: false };
  var AU_START = null;

  var AU_FIX_SYS = [
    'انت مدرس محاسبة في معهد فني مصري. الطالب اختار إجابة غلط في سؤال اختيار من متعدد.',
    'اكتب حاجتين بس: ليه الاختيار اللي هو اختاره غلط، وإيه اللي كان المفروض يعمله.',
    'اتكلم عن اختياره هو بالتحديد، مش عن الإجابة الصح بس. جمل قصيرة، عامية مصرية، من غير رموز ولا أقواس.',
    'ممنوع تألّف أرقام: استخدم أرقام الكارت والسؤال بس. كل جزء 25 كلمة بالكتير.',
    'ردّك JSON فيه مفتاحين: why (ليه اختياره غلط) و do (اللي كان المفروض يعمله).'
  ].join('\n');

  var AU_SYS = [
    'انت مدرس محاسبة في معهد فني مصري. الطالب لسه جاوب على السؤال السريع بتاع الكارت.',
    'هتقول له الأول ليه إجابته صح أو ليه غلط، ولو غلط لازم تكون بتحكي عن اختياره هو بالتحديد مش عن الإجابة الصح بس.',
    'وبعدين اشرحله الفكرة في سطرين، وقول له الحاجة اللي لازم يخد باله منها في الامتحان.',
    'عامية مصرية بسيطة، جمل قصيرة، من غير أقواس ولا رموز، 60 كلمة بالكتير. ممنوع تألّف أرقام: استخدم أرقام الكارت بس.',
    'ردّك JSON فيه مفتاحين: v (right أو wrong) و s (السكريبت اللي هيتقال).'
  ].join('\n');

  function auEl() { return document.getElementById('au'); }

  function auBuild() {
    if (auEl()) return;
    var st = document.createElement('style');
    st.id = 'au-style';
    st.textContent = [
      '.au{position:fixed;left:0;right:0;bottom:0;z-index:70;background:#FFFCF3;border-top:1px solid #E6DCC8;box-shadow:0 -6px 24px rgba(22,50,79,.18);padding:0;display:none;flex-direction:column;max-height:calc(100vh - 84px);max-height:calc(100dvh - 84px)}',
      '.au.show{display:flex}',
      '.au-top{display:flex;align-items:center;gap:8px;margin:0;padding:7px 13px 6px;flex:0 0 auto;border-bottom:1px solid #F0E7D3}',
      '.au-body{overflow-y:auto;-webkit-overflow-scrolling:touch;flex:1 1 auto;min-height:0;padding:8px 13px calc(96px + env(safe-area-inset-bottom))}',
      '.au-n{font-size:11.5px;color:#8C8676;font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate}',
      '.au-x{margin-right:auto;font:inherit;font-size:12px;font-weight:700;border:1px solid #E6DCC8;background:#fff;color:#8C3A2B;border-radius:99px;padding:4px 11px;cursor:pointer}',
      '.au-q{font-size:14.5px;line-height:1.65;color:#16324F;margin:0 0 8px}',
      '.au-opt{display:block;width:100%;text-align:right;background:#fff;border:1px solid #E6DCC8;border-radius:12px;padding:8px 11px;margin:0 0 6px;min-height:40px;font:inherit;font-size:14px;line-height:1.5;color:#16324F;cursor:pointer}',
      '.au-opt:active{background:#F5EEDC}',
      '.au-opt.ok{border-color:#2E6B4F;background:#EDF5F0;color:#2E6B4F;font-weight:500}',
      '.au-opt.bad{border-color:#8C3A2B;background:#F8EDEA;color:#8C3A2B}',
      '.au-row{display:flex;gap:8px;align-items:center;margin:2px 0 0}',
      '.au-idk{font:inherit;font-size:13px;border:1px solid #E6DCC8;background:#fff;color:#4B5F72;border-radius:99px;padding:6px 12px;cursor:pointer;flex:0 0 auto}',
      '.au-skip{font:inherit;font-size:13px;font-weight:700;border:1px solid #E6DCC8;background:#FBF0DC;color:#8A6A12;border-radius:99px;padding:6px 12px;cursor:pointer;flex:0 0 auto}',
      '.au-st{font-size:12px;color:#8C8676;margin:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.auto-b{font:inherit;font-size:12.5px;font-weight:700;border:1px solid #E6DCC8;background:#FBF0DC;color:#8A6A12;border-radius:99px;padding:4px 11px;cursor:pointer;margin-right:auto}',
      '.au-guy{flex:0 0 auto;width:34px;height:44px;opacity:.95}',
      '.au-guy .mouth{transform-origin:30px 33px;transform:scaleY(.35)}',
      '.au-guy .arm-l,.au-guy .arm-r{transform-origin:28px 41px}',
      '.au-guy.talk .mouth{animation:auMouth .26s steps(2,end) infinite}',
      '.au-guy.talk .arm-l{animation:auArmL .9s ease-in-out infinite alternate}',
      '.au-guy.talk .arm-r{animation:auArmR .9s ease-in-out infinite alternate}',
      '@keyframes auMouth{0%{transform:scaleY(.25)}50%{transform:scaleY(1)}100%{transform:scaleY(.25)}}',
      '@keyframes auArmL{from{transform:rotate(-7deg)}to{transform:rotate(7deg)}}',
      '@keyframes auArmR{from{transform:rotate(7deg)}to{transform:rotate(-7deg)}}',
      '.au-fb{font-size:13.5px;line-height:1.7;color:#16324F;background:#FBF6E9;border:1px solid #EADFC2;border-radius:12px;padding:8px 10px;margin:7px 0 0}',
      '.au-fb.ok{background:#EDF5F0;border-color:#CFE3D6;color:#2E6B4F}',
      '.au-fb.bad{background:#F8EDEA;border-color:#EBD2CB;color:#8C3A2B}',
      '.au-tutor{margin:7px 0 0;padding:7px 0 0;border-top:1px solid rgba(22,50,79,.12);font-size:13px;color:#16324F}',
      '.au-cardtxt{font-size:13px;line-height:1.75;color:#16324F}',
      '.au-note{margin:7px 0 0;padding:6px 8px;background:#FBF0DC;border:1px solid #EADFC2;border-radius:9px;font-size:12.5px;color:#8A6A12}',
      '.au-fix{margin:7px 0 0;font-size:13px;line-height:1.7}',
      '.au-next{position:fixed;right:0;top:auto;bottom:12px;transform:none;z-index:68;width:38px;height:74px;border:1px solid #E6DCC8;border-right:0;border-radius:14px 0 0 14px;background:#FBF0DC;color:#8A6A12;font:inherit;font-size:11px;font-weight:700;line-height:1.15;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;box-shadow:-3px 2px 12px rgba(22,50,79,.10)}',
      '.au-next:active{background:#F5E7C6}',
      '.au-next .ar{font-size:15px;line-height:1}',
      '.au-teach{position:fixed;left:6px;bottom:70px;z-index:69;width:46px;height:64px;pointer-events:none;opacity:0;transition:opacity .2s ease,transform .25s ease}',
      '.au-teach.on{opacity:1}',
      '.au-teach svg{width:46px;height:64px;display:block}',
      '.au-teach .cane{transform-origin:30px 34px;transition:transform .25s ease}',
      '.au-teach .mouth{transform-origin:30px 27px;transform:scaleY(.35)}',
      '.au-teach.talk .mouth{animation:auMouth .26s steps(2,end) infinite}',
      '.au-joke{position:fixed;left:58px;bottom:78px;z-index:69;max-width:240px;background:#FFFCF3;border:1px solid #E6DCC8;border-radius:12px;padding:7px 10px;font-size:12.5px;line-height:1.6;color:#16324F;box-shadow:0 4px 14px rgba(22,50,79,.12);opacity:0;transition:opacity .2s ease;pointer-events:none}',
      '.au-joke.on{opacity:1}',
      '.au-hl{background:#FBF1D6;box-shadow:0 0 0 7px #FBF1D6;border-radius:5px;transition:background .18s ease}',
      '.au-idk-card{display:block;margin:9px 0 0;font:inherit;font-size:13.5px;border:1px solid #E6DCC8;background:#fff;color:#4B5F72;border-radius:99px;padding:7px 14px;cursor:pointer}'
    ].join('\n');
    document.head.appendChild(st);
    var d = document.createElement('div');
    d.id = 'au';
    d.className = 'au';
    var GUY = '<svg class="au-guy" id="au-guy" viewBox="0 0 60 80" aria-hidden="true"><g fill="#111">' +
      '<path d="M30 5 L53 15 L30 25 L7 15 Z"/><rect x="19" y="19" width="22" height="5" rx="1.5"/>' +
      '<circle cx="30" cy="31" r="8.5"/>' +
      '<rect x="28" y="39" width="4" height="17" rx="2"/>' +
      '<rect class="arm-l" x="14" y="40" width="14" height="3.6" rx="1.8"/>' +
      '<rect class="arm-r" x="32" y="40" width="14" height="3.6" rx="1.8"/>' +
      '<rect x="21.5" y="55" width="3.6" height="17" rx="1.8"/>' +
      '<rect x="34.5" y="55" width="3.6" height="17" rx="1.8"/></g>' +
      '<ellipse class="mouth" cx="30" cy="34" rx="3" ry="2" fill="#FFFCF3"/></svg>';
    d.innerHTML = '<div class="au-top">' + GUY + '<span class="au-st" id="au-st"></span>' +
      '<button class="au-skip" id="au-skip" type="button">السؤال</button>' +
      '<button class="au-x" id="au-x" type="button">⏹ وقّف</button></div>' +
      '<span class="au-n" id="au-n" style="display:none"></span>' +
      '<div class="au-body" id="au-body" style="display:none">' +
      '<div class="au-q" id="au-q"></div><div id="au-opts"></div>' +
      '<div class="au-row"><button class="au-idk" id="au-idk" type="button">مش عارف</button></div>' +
      '<div class="au-fb" id="au-fb" style="display:none"></div></div>';
    document.body.appendChild(d);
    document.getElementById('au-x').onclick = auStop;
    document.getElementById('au-idk').onclick = function () { auAnswer(-1); };
    document.getElementById('au-skip').onclick = function () { if (AU.card) auAsk(AU.card); };
  }

  /* iOS refuses a programmatic play that is not inside a tap. The clip is played after two
     network hops, so unlock the element on the tap itself. */
  function auUnlockAudio() {
    try {
      if (!AU_CLIP.audio) AU_CLIP.audio = new Audio();
      var a = AU_CLIP.audio;
      if (a.__unlocked) return;
      a.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEA6AQAABAnAAACABAAZGF0YQAAAAA=';
      a.muted = true;
      var p = a.play();
      if (p && p.catch) p.catch(function () {});
      setTimeout(function () {
        try {
          /* only silence the throwaway unlock clip; a real clip may already be loading in it */
          if (String(a.src).indexOf('data:audio') === 0) a.pause();
          a.muted = false;
          a.__unlocked = true;
        } catch (e) {}
      }, 60);
    } catch (e) {}
  }

  function auStart() {
    auUnlockAudio();
    auBuild();
    if (!cache[currentId] || !cache[currentId].cards) return;
    AU.list = cache[currentId].cards.slice();
    AU.on = true;
    AU.stopped = false;
    var first = 0, picked = -1;
    for (var i = 0; i < AU.list.length; i++) {
      if (state.answered[AU.list[i].id] === undefined) { first = i; break; }
    }
    if (AU_START) {
      for (var j = 0; j < AU.list.length; j++) { if (AU.list[j].id === AU_START) { picked = j; break; } }
    }
    AU_START = null;
    AU.i = picked >= 0 ? picked : first;
    auEl().classList.add('show');
    auStep();
    setTimeout(auPad, 60);
  }

  function auStop() {
    AU.on = false;
    AU.stopped = true;
    stopTts();
    if (AU.audio) { try { AU.audio.pause(); } catch (e) {} AU.audio = null; }
    if (AU.url) { try { URL.revokeObjectURL(AU.url); } catch (e) {} AU.url = null; }
    auGuy(false);
    auTeachHide();
    auChipShow(false);
    if (AU.card) { auArm(AU.card, false); auIdkBtn(AU.card, false); auTintClear(AU.card); }
    if (AU_CLIP.audio) { try { AU_CLIP.audio.pause(); } catch (e) {} }
    var d = auEl();
    if (d) { d.classList.remove('show'); d.style.height = ''; d.style.maxHeight = ''; }
    document.body.style.paddingBottom = '';
  }

  function auPad() {
    var d = auEl();
    if (!d || !AU.on) { document.body.style.paddingBottom = ''; return; }
    document.body.style.paddingBottom = (d.offsetHeight + 10) + 'px';
  }

  function auGuy(on) {
    var g = document.getElementById('au-guy');
    if (!g) return;
    if (on) g.classList.add('talk'); else g.classList.remove('talk');
  }

  function auTxt(s) { return String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); }

  function auScrollTo(c) {
    var el = document.getElementById(c.id);
    if (!el) return;
    var ph = auEl() ? auEl().offsetHeight : 0;
    var inset = auTopInset() + 6;
    var target;
    if (AU.phase === 'ask') {
      var qb = el.querySelector('.q') || el;
      var r = qb.getBoundingClientRect();
      target = window.scrollY + r.bottom - (window.innerHeight - ph - 16);
      var topMost = window.scrollY + el.getBoundingClientRect().top - inset;
      if (target < topMost) target = topMost;
    } else {
      var fig = el.querySelector('.drill-img') || el.querySelector('.drill');
      var anchor = fig || el;
      target = window.scrollY + anchor.getBoundingClientRect().top - inset;
    }
    if (target < 0) target = 0;
    try { window.scrollTo(0, target); } catch (e) {}
  }

  function auStatus(t) { var e = document.getElementById('au-st'); if (e) e.textContent = t || ''; }

  function auTopInset() {
    var best = 0;
    try {
      var el = document.elementFromPoint(Math.round(window.innerWidth / 2), 2);
      while (el && el !== document.body && el !== document.documentElement) {
        var cs = getComputedStyle(el), r = el.getBoundingClientRect();
        if ((cs.position === 'fixed' || cs.position === 'sticky') && r.top <= 2 && r.height < window.innerHeight * 0.5) {
          if (r.bottom > best) best = r.bottom;
        }
        el = el.parentElement;
      }
    } catch (e) {}
    return Math.round(best) || 8;
  }

  function auTeachBuild() {
    if (document.getElementById('au-teach')) return;
    var d = document.createElement('div');
    d.id = 'au-teach';
    d.className = 'au-teach';
    d.innerHTML = '<svg viewBox="0 0 60 84" aria-hidden="true"><g fill="#111">' +
      '<path d="M30 4 L52 14 L30 24 L8 14 Z"/><rect x="20" y="18" width="20" height="4.5" rx="1.5"/>' +
      '<circle cx="30" cy="30" r="8"/>' +
      '<rect x="28" y="38" width="4" height="18" rx="2"/>' +
      '<rect class="arm-l" x="15" y="40" width="13" height="3.4" rx="1.7"/>' +
      '<rect x="21.5" y="55" width="3.6" height="18" rx="1.8"/>' +
      '<rect x="34.5" y="55" width="3.6" height="18" rx="1.8"/>' +
      '<rect class="cane" x="30" y="34" width="30" height="2.6" rx="1.3"/></g>' +
      '<ellipse class="mouth" cx="30" cy="33" rx="3" ry="1.8" fill="#FFFCF3"/></svg>';
    document.body.appendChild(d);
    var j = document.createElement('div');
    j.id = 'au-joke';
    j.className = 'au-joke';
    document.body.appendChild(j);
  }

  function auTeachHide() {
    var d = document.getElementById('au-teach');
    if (d) { d.classList.remove('on', 'talk'); }
    var j = document.getElementById('au-joke');
    if (j) j.classList.remove('on');
  }

  /* park him above the strip and aim the cane at the paragraph being spoken */
  function auTeachPoint(el, talking) {
    auTeachBuild();
    var d = document.getElementById('au-teach');
    if (!d || !el) return;
    var ph = auEl() ? auEl().offsetHeight : 0;
    d.style.bottom = (ph + 8) + 'px';
    d.classList.add('on');
    if (talking) d.classList.add('talk'); else d.classList.remove('talk');
    var r = el.getBoundingClientRect();
    var cane = d.querySelector('.cane');
    if (!cane) return;
    /* shoulder sits at 30,34 inside a 46x64 box at left 6, bottom ph+8 */
    var sx = 6 + (30 / 60) * 46;
    var sy = window.innerHeight - (ph + 8) - (64 - (34 / 84) * 64);
    var tx = r.left + Math.min(r.width - 12, 60);
    var ty = r.top + Math.min(r.height - 6, 18);
    var ang = Math.atan2(ty - sy, Math.abs(tx - sx)) * 180 / Math.PI;
    if (ang > 26) ang = 26;
    if (ang < -55) ang = -55;
    cane.style.transform = 'rotate(' + (-ang) + 'deg)';
  }

  var AU_JOKES = [
    'ركّز معايا، الحتة دي بتيجي في الامتحان كل سنة.',
    'خد بالك، الغلطة الشهيرة هنا إنك تنسى الثابت.',
    'سهلة صح؟ عشان كده الناس بتنسى تقرا آخر سطر.',
    'لو حفظتها كده، السؤال اللي جاي هتبقى لعبة.',
    'متستعجلش، الرقم اللي قدامك ده هو اللي بيفرق.'
  ];

  function auJoke(seed) {
    var j = document.getElementById('au-joke');
    if (!j) return;
    var i = Math.abs(seed) % AU_JOKES.length;
    j.textContent = AU_JOKES[i];
    j.classList.add('on');
    setTimeout(function () { if (j) j.classList.remove('on'); }, 4200);
  }

  var AU_CHIP_BACK = false;

  function auChipBuild() {
    if (!document.getElementById('au-exchip-style')) {
      var st = document.createElement('style');
      st.id = 'au-exchip-style';
      st.textContent = '.au-exchip{position:fixed;right:10px;bottom:80px;z-index:69;display:none;font:inherit;font-size:12px;font-weight:700;border:1px solid #E6DCC8;background:#FFFCF3;color:#8A6A12;border-radius:99px;padding:7px 12px;box-shadow:0 3px 10px rgba(22,50,79,.12);cursor:pointer}' +
        '.au-exchip.on{display:block}';
      document.head.appendChild(st);
    }
    if (document.getElementById('au-exchip')) return;
    var b = document.createElement('button');
    b.id = 'au-exchip';
    b.className = 'au-exchip';
    b.type = 'button';
    b.textContent = 'التمرين';
    b.onclick = function () {
      var c = AU.card;
      var card = c ? auCardEl(c) : null;
      var img = card ? card.querySelector('.drill-img') : null;
      if (!img) return;
      if (!AU_CHIP_BACK) {
        AU_CHIP_BACK = true;
        b.textContent = 'ارجع للشرح';
        var top = window.scrollY + img.getBoundingClientRect().top - (auTopInset() + 6);
        if (top < 0) top = 0;
        try { window.scrollTo({ top: top, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, top); }
      } else {
        AU_CHIP_BACK = false;
        b.textContent = 'التمرين';
        var hl = card.querySelector('.au-hl');
        auReveal(hl || card);
      }
    };
    document.body.appendChild(b);
  }

  function auChipShow(on) {
    auChipBuild();
    var b = document.getElementById('au-exchip');
    if (!b) return;
    if (on) {
      var ph = auEl() ? auEl().offsetHeight : 0;
      b.style.bottom = (ph + 10) + 'px';
      b.classList.add('on');
    } else {
      b.classList.remove('on');
      AU_CHIP_BACK = false;
      b.textContent = 'التمرين';
    }
  }

  function auNextBuild() {
    if (!document.getElementById('au-next-style')) {
      var stn = document.createElement('style');
      stn.id = 'au-next-style';
      stn.textContent = [
        '.au-next{position:fixed;right:0;top:auto;bottom:12px;transform:none;z-index:68;width:38px;height:74px;border:1px solid #E6DCC8;border-right:0;border-radius:14px 0 0 14px;background:#FBF0DC;color:#8A6A12;font:inherit;font-size:11px;font-weight:700;line-height:1.15;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;box-shadow:-3px 2px 12px rgba(22,50,79,.10);padding:0}',
        '.au-next:active{background:#F5E7C6}',
        '.au-next .ar{font-size:15px;line-height:1}'
      ].join('\n');
      document.head.appendChild(stn);
    }
    if (document.getElementById('au-next')) return;
    var b = document.createElement('button');
    b.id = 'au-next';
    b.className = 'au-next';
    b.type = 'button';
    b.innerHTML = '<span class="ar">\u25b6</span><span>السؤال</span>';
    b.setAttribute('aria-label', 'روح للسؤال اللي بعده');
    b.onclick = function () {
      auUnlockAudio();
      if (!AU.on) { auStart(); return; }
      auTintClear(AU.card);
      auTeachHide();
      stopTts();
      if (AU_CLIP.audio) { try { AU_CLIP.audio.pause(); } catch (e) {} }
      AU.busy = false;
      AU.i++;
      auStep();
    };
    document.body.appendChild(b);
  }

  function auCardEl(c) { return c ? document.getElementById(c.id) : null; }

  function auIdkBtn(c, on) {
    var el = auCardEl(c);
    if (!el) return;
    var old = el.querySelector('.au-idk-card');
    if (!on) { if (old && old.parentNode) old.parentNode.removeChild(old); return; }
    if (old) return;
    var qb = el.querySelector('.q');
    if (!qb) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'au-idk-card';
    b.textContent = 'مش عارف';
    qb.appendChild(b);
  }

  function auCardClick(e) {
    if (!AU.on || AU.phase !== 'ask' || !AU.card) return;
    var t = e.target;
    if (!t || !t.closest) return;
    var idk = t.closest('.au-idk-card');
    if (idk) { e.preventDefault(); e.stopPropagation(); auAnswer(-1); return; }
    var b = t.closest('.opt');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    var k = parseInt(b.getAttribute('data-k'), 10);
    if (!isNaN(k)) auAnswer(k);
  }

  function auArm(c, on) {
    var el = auCardEl(c);
    if (!el) return;
    var qb = el.querySelector('.q');
    if (!qb) return;
    if (on) {
      if (qb.dataset.auArm === '1') return;
      qb.dataset.auArm = '1';
      qb.addEventListener('click', auCardClick, true);
    } else {
      if (qb.dataset.auArm !== '1') return;
      qb.removeEventListener('click', auCardClick, true);
      delete qb.dataset.auArm;
    }
  }

  function auStep() {
    if (!AU.on) return;
    if (AU.i >= AU.list.length) {
      auStatus('خلصت الكروت كلها');
      setTimeout(function () { if (AU.on) auStop(); }, 2500);
      return;
    }
    var c = AU.list[AU.i];
    AU.card = c;
    AU.asked = false;
    AU.explainFailed = false;
    AU.phase = 'explain';
    document.getElementById('au-n').textContent = (AU.i + 1) + ' / ' + AU.list.length;
    auPad();
    auScrollTo(c);
    auExplain(c);
  }

  function auCardText(c) {
    var out = [];
    (c.body || []).forEach(function (p) { var t = auTxt(p); if (t) out.push(t); });
    if (c.example && c.example.lines) {
      c.example.lines.forEach(function (l) { var t = auTxt(l); if (t) out.push('• ' + t); });
    }
    return out.join('\n');
  }

  /* ---------- per-option correction: why HIS choice was wrong and what to do ---------- */
  var AU_FIX = null;

  function auFixLoad(cb) {
    if (AU_FIX) { cb(AU_FIX); return; }
    fetch('assets/fix-' + currentId + '.json', { cache: 'no-store' }).then(function (r) {
      if (!r || !r.ok) throw new Error('nofix');
      return r.json();
    }).then(function (j) { AU_FIX = (j && j.cards) ? j : { cards: {} }; cb(AU_FIX); })
      .catch(function () { AU_FIX = { cards: {} }; cb(AU_FIX); });
  }

  function auFixGet(cid, k) {
    var one = null;
    if (AU_FIX && AU_FIX.cards && AU_FIX.cards[cid]) one = AU_FIX.cards[cid][String(k)];
    if (one && one.why) return one;
    try {
      var raw = localStorage.getItem('study-fix-cache-v1');
      var j = raw ? JSON.parse(raw) : null;
      if (j && j[cid + '|' + k] && j[cid + '|' + k].why) return j[cid + '|' + k];
    } catch (e) {}
    return null;
  }

  function auFixPut(cid, k, o) {
    try {
      var raw = localStorage.getItem('study-fix-cache-v1');
      var j = raw ? JSON.parse(raw) : {};
      j[cid + '|' + k] = o;
      localStorage.setItem('study-fix-cache-v1', JSON.stringify(j));
    } catch (e) {}
  }

  function auFixAsk(c, k, done) {
    if (!c.q.options || !c.q.options.length || c.q.correct == null) { done(null); return; }
    var chosen = 'رقم ' + (k + 1) + ': ' + auTxt(c.q.options[k]);
    var right = 'رقم ' + (c.q.correct + 1) + ': ' + auTxt(c.q.options[c.q.correct]);
    var body = JSON.stringify({
      systemInstruction: { parts: [{ text: AU_FIX_SYS }] },
      contents: [{ parts: [{ text: 'الكارت:\n' + aiCardCtx(c) + '\n\nالسؤال: ' + auTxt(c.q.text) +
        '\nالاختيارات: ' + (c.q.options || []).map(function (o, i) { return (i + 1) + ') ' + auTxt(o); }).join(' | ') +
        '\nهو اختار: ' + chosen + '\nالصح: ' + right +
        '\nالشرح من الكارت: ' + (c.q.why || '') }] }],
      generationConfig: {
        temperature: 0.4, maxOutputTokens: 400,
        responseMimeType: 'application/json',
        responseSchema: { type: 'OBJECT', properties: { why: { type: 'STRING' }, do: { type: 'STRING' } }, required: ['why', 'do'] }
      }
    });
    aiCall(body, 0).then(function (res) {
      if (!res.ok) { done(null); return; }
      var j = null;
      try { j = JSON.parse(res.text); } catch (e) { j = null; }
      var raw = ((j && j.candidates && j.candidates[0] && j.candidates[0].content &&
        j.candidates[0].content.parts) || []).map(function (p) { return p.text || ''; }).join('');
      var o = null;
      try { o = JSON.parse(raw); } catch (e) { o = null; }
      if (!o || !o.why) { done(null); return; }
      var fix = { why: auTxt(o.why), do: auTxt(o.do || '') };
      auFixPut(c.id, k, fix);
      done(fix);
    }).catch(function () { done(null); });
  }

  /* ---------- follow-along: tint the paragraph that is being spoken ---------- */
  var AU_MAP = null;

  function auMapLoad(cb) {
    if (AU_MAP) { cb(AU_MAP); return; }
    fetch('assets/audio-map.json', { cache: 'no-store' }).then(function (r) {
      if (!r || !r.ok) throw new Error('nomap');
      return r.json();
    }).then(function (j) { AU_MAP = j || {}; cb(AU_MAP); })
      .catch(function () { AU_MAP = {}; cb(AU_MAP); });
  }

  function auParas(c) {
    var el = auCardEl(c), out = [], i, ch;
    if (!el) return out;
    for (i = 0; i < el.children.length; i++) {
      ch = el.children[i];
      if (ch.tagName === 'P' && String(ch.className).indexOf('fb') < 0) out.push(ch);
    }
    var lis = el.querySelectorAll('.ex li');
    for (i = 0; i < lis.length; i++) out.push(lis[i]);
    return out;
  }

  function auTint(el, on) {
    if (!el) return;
    if (on) el.classList.add('au-hl'); else el.classList.remove('au-hl');
  }

  function auTintClear(c) {
    auParas(c).forEach(function (e) { e.classList.remove('au-hl'); });
  }

  function auReveal(el) {
    if (!el) return;
    var ph = auEl() ? auEl().offsetHeight : 0;
    var inset = auTopInset() + 6;
    var r = el.getBoundingClientRect();
    var bottomLimit = window.innerHeight - ph - 12;
    if (r.top < inset || r.bottom > bottomLimit) {
      var target = window.scrollY + r.top - inset - 8;
      if (target < 0) target = 0;
      try { window.scrollTo(0, target); } catch (e) {}
    }
  }

  var AU_CLIP = { audio: null, src: '' };
  /* auto mode: play the part's dialogue clip that matches this card */
  function auPartPlay(part, paras, done) {
    var src = dlgSrc(part);
    if (!AU_CLIP.audio) AU_CLIP.audio = new Audio();
    var a = AU_CLIP.audio;
    if (AU_CLIP.src !== src) { AU_CLIP.src = src; a.src = src; }
    var ended = false;
    var finish = function (ok) {
      if (ended) return;
      ended = true;
      auTintClear(paras[0] ? paras[0].parentNode : null);
      done(ok);
    };
    a.onended = function () { finish(true); };
    a.onerror = function () { finish(false); };
    try {
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function () { finish(false); });
    } catch (e) { finish(false); }
  }


  var GOV_DLG = {"الجزء النظري · المحاضرة 1: مقدمة في المحاسبة الحكومية": ["gov-L01-p1.mp3", "gov-L01-p2.mp3"], "الجزء النظري · المحاضرة 2: الإطار المفاهيمي للمحاسبة الحكومية": ["gov-L02-p1.mp3", "gov-L02-p2.mp3"], "الجزء العملي · المحاضرة 3: مقومات النظام المحاسبي الحكومي (الأجزاء المركّزة)": ["gov-L03-p1.mp3", "gov-L03-p2.mp3"], "الجزء العملي · المحاضرة 4: إثبات المعاملات المالية الحكومية": ["gov-L04-p1.mp3", "gov-L04-p2.mp3", "gov-L04-p3.mp3"], "الجزء العملي · المحاضرة 5: النظام المحاسبي في الوحدات الحكومية": ["gov-L05-p1.mp3", "gov-L05-p2.mp3", "gov-L05-p3.mp3", "gov-L05-p4.mp3", "gov-L05-p5.mp3"], "بنك أسئلة — الباب الأول": ["gov-LB01-p1.mp3"], "بنك أسئلة — الباب الثاني": ["gov-LB02-p1.mp3"], "بنك أسئلة — الباب الثالث": ["gov-LB03-p1.mp3"], "بنك أسئلة — الباب الرابع": ["gov-LB04-p1.mp3"], "بنك أسئلة — الباب الخامس": ["gov-LB05-p1.mp3"], "بنك أسئلة — الباب السادس": ["gov-LB06-p1.mp3"], "بنك أسئلة — الباب السابع": ["gov-LB07-p1.mp3"], "بنك أسئلة — الباب الثامن": ["gov-LB08-p1.mp3"]};
  var DLG_MAN = null;
  function dlgManLoad(cb) {
    if (DLG_MAN) { cb(DLG_MAN); return; }
    fetch('data/audio-manifest.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { DLG_MAN = j || {}; cb(DLG_MAN); })
      .catch(function () { DLG_MAN = {}; cb(DLG_MAN); });
  }
  /* the dialogue part that covers a card, and the clip inside it that matches the card's place */
  function dlgPartFor(cardId) {
    var m = DLG_MAN && DLG_MAN.subjects ? DLG_MAN.subjects[currentId] : null;
    if (!m || !m.parts) return null;
    var dir = String(m.dir || '').replace(/^study\//, '');
    for (var i = 0; i < m.parts.length; i++) {
      var pt = m.parts[i];
      if (!pt.files || !pt.files.length || !pt.cards) continue;
      var k = pt.cards.indexOf(cardId);
      if (k < 0) continue;
      var j = Math.min(pt.files.length - 1, Math.floor(k * pt.files.length / pt.cards.length));
      return { dir: dir, file: pt.files[j], files: pt.files, part: pt, index: k };
    }
    return null;
  }
  function dlgSrc(part) { return part.dir + '/' + part.file; }

  var SUBJ_DLG = {"public-relations": ["pr-L01-p1.mp3", "pr-L01-p2.mp3", "pr-L01-p3.mp3", "pr-L01-p4.mp3", "pr-L01-p5.mp3", "pr-L01-p6.mp3", "pr-L01-p7.mp3", "pr-L01-p8.mp3", "pr-L01-p9.mp3", "pr-L01-p10.mp3", "pr-L01-p11.mp3", "pr-L01-p12.mp3", "pr-L01-p13.mp3", "pr-L01-p14.mp3", "pr-L01-p15.mp3", "pr-L01-p16.mp3"], "stats": ["stats-L01-p1.mp3", "stats-L01-p2.mp3", "stats-L01-p3.mp3", "stats-L01-p4.mp3", "stats-L01-p5.mp3", "stats-L01-p6.mp3", "stats-L01-p7.mp3", "stats-L01-p8.mp3", "stats-L01-p9.mp3"], "materials": ["mat-L01-p1.mp3", "mat-L01-p2.mp3", "mat-L01-p3.mp3", "mat-L01-p4.mp3", "mat-L01-p5.mp3", "mat-L01-p6.mp3", "mat-L01-p7.mp3", "mat-L01-p8.mp3", "mat-L01-p9.mp3", "mat-L01-p10.mp3", "mat-L01-p11.mp3", "mat-L01-p12.mp3"], "finance": ["fin-L01-p1.mp3", "fin-L01-p2.mp3", "fin-L01-p3.mp3", "fin-L01-p4.mp3", "fin-L01-p5.mp3", "fin-L01-p6.mp3", "fin-L01-p7.mp3", "fin-L01-p8.mp3"], "auditing-full": ["aud-L01-p1.mp3", "aud-L01-p2.mp3", "aud-L01-p3.mp3", "aud-L01-p4.mp3", "aud-L01-p5.mp3", "aud-L01-p6.mp3"]};
  var DLG_DIR = { "public-relations": "pr-dialogue", "stats": "stats-dialogue", "materials": "mat-dialogue", "finance": "fin-dialogue", "auditing-full": "aud-dialogue", "gov": "gov-dialogue" };
  var AU_CARDCLIP = {};

  var DLG_P = { audio: null, btn: null, label: '', list: [], i: 0 };

  function dlgStop() {
    if (DLG_P.audio) { try { DLG_P.audio.pause(); } catch (e) {} DLG_P.audio = null; }
    if (DLG_P.btn) {
      DLG_P.btn.classList.remove('on');
      DLG_P.btn.textContent = DLG_P.label || '🎧 الحوار الكامل';
    }
    DLG_P.btn = null; DLG_P.list = []; DLG_P.i = 0;
  }

  function dlgPlay(btn) {
    if (DLG_P.btn === btn) { dlgStop(); return; }
    var sec = btn.getAttribute('data-sec');
    var files = (sec === '__subject') ? SUBJ_DLG[currentId] : GOV_DLG[sec];
    if (!files || !files.length) return;
    dlgStop();
    DLG_P.btn = btn;
    DLG_P.label = btn.textContent;
    DLG_P.list = files;
    DLG_P.i = 0;
    btn.classList.add('on');
    btn.textContent = '⏹ وقّف الحوار';
    var next = function () {
      if (DLG_P.i >= DLG_P.list.length) { dlgStop(); return; }
      var folder = ((sec === '__subject' ? (DLG_DIR[currentId] || 'dialogue') : 'gov-dialogue')) + '/';
      var a = new Audio('assets/audio/' + folder + DLG_P.list[DLG_P.i++]);
      DLG_P.audio = a;
      a.onended = next;
      a.onerror = next;
      try { a.play().catch(function () { dlgStop(); }); } catch (e) { dlgStop(); }
    };
    next();
  }

  function auMapSrc(cid) {
    var m = AU_MAP;
    if (!m) return '';
    var pick = function (o) {
      if (o == null) return '';
      if (typeof o === 'string') return o;
      if (typeof o === 'object') return o.src || o.file || o.url || o.path || '';
      return '';
    };
    var subj = (m.subjects && m.subjects[currentId]) ? m.subjects[currentId] : (m[currentId] || null);
    var cards = (subj && subj.cards) ? subj.cards : (m.cards || m.files || null);
    var s = '';
    if (cards && cards[cid] != null) s = pick(cards[cid]);
    if (!s) s = pick(subj && subj.clips ? subj.clips[cid] : '');
    if (!s) return '';
    if (s.indexOf('/') < 0) s = 'assets/audio/' + currentId + '/' + s;
    return s;
  }

  /* A part's dialogue clip covers a run of cards, not one. Playing the whole file for every
     card made auto replay the same lecture and never read the card itself, so each card now
     plays only its own slice of the clip and the playhead only ever moves forward. */
  var AU_PLAY = { played: {}, max: 45 };

  function auBucket(part, k) {
    var files = (part && part.files) ? part.files.length : 0;
    var cards = (part && part.part && part.part.cards) ? part.part.cards.length : 0;
    if (!files || !cards || k < 0) return null;
    var j = Math.min(files - 1, Math.floor(k * files / cards));
    var k0 = k, k1 = k, i, b;
    for (i = k; i >= 0; i--) {
      b = Math.min(files - 1, Math.floor(i * files / cards));
      if (b !== j) break;
      k0 = i;
    }
    for (i = k; i < cards; i++) {
      b = Math.min(files - 1, Math.floor(i * files / cards));
      if (b !== j) break;
      k1 = i;
    }
    return { file: part.files[j], pos: k - k0, size: k1 - k0 + 1 };
  }

  function auSlicePlay(part, c, paras, texts, done) {
    var b = auBucket(part, part.index);
    if (!b || AU_PLAY.played[c.id]) { done(false); return; }
    var src = part.dir + '/' + b.file;
    if (!AU_CLIP.audio) AU_CLIP.audio = new Audio();
    var a = AU_CLIP.audio;
    if (AU_CLIP.src !== src) { AU_CLIP.src = src; a.src = src; }
    var ended = false, tick = null, guard = null, cur = -1;
    var finish = function (ok) {
      if (ended) return;
      ended = true;
      if (tick) { clearInterval(tick); tick = null; }
      if (guard) { clearTimeout(guard); guard = null; }
      try { a.pause(); } catch (e) {}
      auGuy(false);
      auTeachHide();
      auTintClear(c);
      if (ok) AU_PLAY.played[c.id] = true;
      done(ok);
    };
    var paint = function (f) {
      if (!paras.length) return;
      var k = Math.floor(f * paras.length);
      if (k < 0) k = 0;
      if (k >= paras.length) k = paras.length - 1;
      if (k === cur) return;
      if (cur >= 0 && paras[cur]) auTint(paras[cur], false);
      cur = k;
      if (paras[k]) { auTint(paras[k], true); auReveal(paras[k]); auTeachPoint(paras[k], true); }
    };
    var go = function () {
      if (!AU.on || AU.card !== c || AU.phase !== 'explain') { finish(false); return; }
      var dur = a.duration || 0;
      if (!dur) { finish(false); return; }
      var from = dur * b.pos / b.size;
      var to = dur * (b.pos + 1) / b.size;
      if (to - from > AU_PLAY.max) to = from + AU_PLAY.max;
      var at = a.currentTime || 0;
      /* this card's part of the clip has already gone by: read the text instead of rewinding */
      if (at > to - 0.4) { finish(false); return; }
      if (at < from) { try { a.currentTime = from; } catch (e) {} }
      auStatus('بيشرح الكارت…');
      a.onplay = function () { auGuy(true); };
      a.onended = function () { finish(true); };
      a.onerror = function () { finish(false); };
      var started = function () { return !a.paused || (a.currentTime || 0) > from + 0.05; };
      var tryPlay = function (attempt) {
        var pr = a.play();
        if (!pr || !pr.catch) return;
        pr.catch(function () {
          /* a rejected play() often still starts once the clip has buffered; only a clip that
             stays silent after a retry counts as no voice for this card */
          setTimeout(function () {
            if (ended || started()) return;
            if (attempt < 2) { tryPlay(attempt + 1); return; }
            finish(false);
          }, 1400);
        });
      };
      tryPlay(0);
      tick = setInterval(function () {
        if (!AU.on || AU.card !== c || AU.phase !== 'explain') { finish(false); return; }
        var t = a.currentTime || 0;
        if (t >= to - 0.05) { finish(true); return; }
        paint((t - from) / Math.max(0.1, to - from));
      }, 200);
      guard = setTimeout(function () { finish(true); }, Math.max(8000, (to - from + 10) * 1000));
    };
    if (a.readyState >= 1 && a.duration) go();
    else a.addEventListener('loadedmetadata', function () { go(); }, { once: true });
  }

  function auCardClipFollow(c, paras, texts, done) {
    /* a card with a file of its own plays only that file; the shared lesson clip is the fallback */
    var src = auMapSrc(c.id) || ('assets/audio/' + currentId + '/' + c.id + '.mp3');
    var fallback = function () {
      var part = dlgPartFor(c.id);
      if (part) { auSlicePlay(part, c, paras, texts, done); return; }
      done(false);
    };
    var begin = function () {
      if (!AU_CLIP.audio) AU_CLIP.audio = new Audio();
      var a = AU_CLIP.audio;
      if (AU_CLIP.src !== src) { AU_CLIP.src = src; a.src = src; }
      var total = 0, cum = [0], i;
      for (i = 0; i < texts.length; i++) { total += Math.max(1, texts[i].length); cum.push(total); }
      var dur = 0, cur = -1, tick = null, ended = false;
      var finish = function () {
        if (ended) return;
        ended = true;
        if (tick) { clearInterval(tick); tick = null; }
        try { a.pause(); } catch (e) {}
        auGuy(false);
        auTeachHide();
        auTintClear(c);
        /* only claim the clip if sound actually came out of it; otherwise let the caller
           fall back to the per-paragraph clips or live TTS */
        done(AU.voiceOk === true);
      };
      var paint = function (k) {
        if (k === cur) return;
        if (cur >= 0 && paras[cur]) auTint(paras[cur], false);
        cur = k;
        if (paras[k]) { auTint(paras[k], true); auReveal(paras[k]); auTeachPoint(paras[k], true); }
      };
      var go = function () {
        dur = a.duration || 0;
        try { a.currentTime = 0; } catch (e) {}
        var pr = a.play();
        if (pr && pr.catch) pr.catch(function () { finish(); });
        tick = setInterval(function () {
          if (!AU.on) { finish(); return; }
          var f = dur ? (a.currentTime / dur) : 0;
          var k = 0;
          for (var j = 0; j < texts.length; j++) { if (f >= cum[j] / total) k = j; }
          paint(k);
        }, 220);
      };
      a.onended = finish;
      a.onerror = finish;
      a.onplay = function () { AU.voiceOk = true; auGuy(true); };
      if (a.readyState >= 1) go(); else a.addEventListener('loadedmetadata', function () { go(); }, { once: true });
    };
    if (AU_CARDCLIP[src] === true) { begin(); return; }
    if (AU_CARDCLIP[src] === false) { fallback(); return; }
    fetch(src, { method: 'HEAD' }).then(function (r) {
      var ok = !!(r && r.ok);
      AU_CARDCLIP[src] = ok;
      if (ok) begin(); else fallback();
    }).catch(function () { AU_CARDCLIP[src] = false; fallback(); });
  }

  function auClipPlay(src, from, to, done) {
    if (!AU_CLIP.audio) AU_CLIP.audio = new Audio();
    var a = AU_CLIP.audio, tick = null, ended = false;
    if (AU_CLIP.src !== src) { AU_CLIP.src = src; a.src = src; }
    var finish = function () {
      if (ended) return;
      ended = true;
      if (tick) { clearInterval(tick); tick = null; }
      try { a.pause(); } catch (e) {}
      auGuy(false);
      if (done) done();
    };
    a.onplay = function () { AU.voiceOk = true; auGuy(true); };
    a.onended = finish;
    a.onerror = finish;
    var go = function () {
      try { a.currentTime = from; } catch (e) {}
      var pr = a.play();
      if (pr && pr.catch) pr.catch(finish);
      tick = setInterval(function () {
        if (!AU.on) { finish(); return; }
        if (to != null && a.currentTime >= to - 0.03) finish();
      }, 120);
    };
    if (a.readyState >= 1) go();
    else a.addEventListener('loadedmetadata', function () { go(); }, { once: true });
  }

  function auPace(t, done) {
    var ms = auTxt(t).length * 55;
    if (ms < 2400) ms = 2400;
    if (ms > 14000) ms = 14000;
    setTimeout(done, ms);
  }

  function auExplain(c) {
    var q = document.getElementById('au-q'), box = document.getElementById('au-opts');
    var fb = document.getElementById('au-fb'), idk = document.getElementById('au-idk');
    var skip = document.getElementById('au-skip');
    q.style.display = 'none';
    box.style.display = 'none';
    box.innerHTML = '';
    idk.style.display = 'none';
    if (skip) skip.style.display = '';
    fb.style.display = 'block';
    fb.className = 'au-fb';
    fb.innerHTML = '<div class="au-cardtxt">' + auCardText(c).replace(/\n/g, '<br>') + '</div>';
    auStatus('بيشرح الكارت…');
    auPad();
    auScrollTo(c);

    var go = function (g, a, s) {
      if (!AU.on || AU.card !== c || AU.phase !== 'explain') return;
      var script = (s && s.trim()) ? s : (a || '');
      var said = auTxt(a || script || '');
      if (said) fb.innerHTML = '<div class="au-tutor">' + said + '</div>';
      auPad();
      var paras = auParas(c);
      var texts = paras.map(function (e) { return auTxt(e.textContent); });
      if (!paras.length) { auDone(c); return; }
      auMapLoad(function (m) {
        var sub = (m && currentId) ? m[currentId] : null;
        var meta = (sub && sub.cards && sub.cards[c.id]) ? sub.cards[c.id] : null;
        var unit = (sub && sub.paras_unit === 'abs') ? 'abs' : 'frac';
        var i = 0, triedCardClip = false;
        var step = function () {
          if (!AU.on || AU.card !== c || AU.phase !== 'explain') { auTintClear(c); return; }
          if (i >= paras.length) { auTintClear(c); auDone(c); return; }
          var el = paras[i], t = texts[i];
          var drill = auCardEl(c) ? auCardEl(c).querySelector('.drill-img') : null;
          auTint(el, true);
          auReveal(el);
          auTeachPoint(el, true);
          auChipShow(!!drill);
          if (i > 0 && i % 3 === 0) auJoke(aiHashStr(c.id) + i);
          var after = function () {
            if (!AU.on || AU.card !== c || AU.phase !== 'explain') { auTintClear(c); return; }
            auTint(el, false);
            i++;
            step();
          };
          var from = null, to = null, src = '';
          if (meta && meta.start != null) {
            var f = meta.paras && meta.paras[i] != null ? meta.paras[i] : null;
            var base = meta.src ? meta.src : (sub && sub.src ? sub.src : '');
            if (f != null && base) {
              src = base;
              if (meta.src) { from = (unit === 'abs') ? f : f * (meta.end - meta.start); to = (unit === 'abs') ? (meta.paras[i + 1] != null ? meta.paras[i + 1] : meta.end) : (meta.paras[i + 1] != null ? meta.paras[i + 1] * (meta.end - meta.start) : meta.end); }
              else { from = (unit === 'abs') ? f : meta.start + f * (meta.end - meta.start); to = (unit === 'abs') ? (meta.paras[i + 1] != null ? meta.paras[i + 1] : (meta.q != null ? meta.q : meta.end)) : meta.start + ((meta.paras[i + 1] != null ? meta.paras[i + 1] : (meta.q != null ? meta.q : 1)) * (meta.end - meta.start)); }
            }
          }
          if (src) { auClipPlay(src, from, to, after); return; }
          /* the lesson clip is only the voice when no AI voice is set up on this device */
          if (!triedCardClip && !aiKey()) {
            triedCardClip = true;
            auCardClipFollow(c, paras, texts, function (used) {
              /* the card clip carried the whole explanation: go on to the question */
              if (used) { if (AU.on && AU.card === c && AU.phase === 'explain') auDone(c); return; }
              if (!AU.on || AU.card !== c || AU.phase !== 'explain') { auTintClear(c); return; }
              step();
            });
            return;
          }
          var key = 'p|' + c.id + '|' + (i + 1) + '|' + aiHashStr(t);
          AU.voiceOk = false;
          auSpeak(t, key, function () {
            if (AU.voiceOk) { after(); return; }
            auStatus('الصوت مش شغال دلوقتي — بقرا معاك');
            auPace(t, after);
          });
        };
        step();
      });
    };

    var cached = aiCacheGet(c);
    if (cached && (cached.a || cached.s)) { go(cached.g, cached.a, cached.s); return; }
    if (!aiKey()) { auStatus('بقرا لك الكارت زي ما هو'); go(null, auCardText(c), null); return; }
    aiCall(aiBody([{ role: 'user', text: aiFirstPrompt(c) }]), 0).then(function (res) {
      if (!res.ok) {
        AU.explainFailed = true;
        auStatus('الشرح مش شغال دلوقتي (' + res.status + ') — بمشي معاك في الكارت');
        go(null, auCardText(c), null);
        return;
      }
      var data = null;
      try { data = JSON.parse(res.text); } catch (e) { data = null; }
      var parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content &&
        data.candidates[0].content.parts) || [];
      var raw = parts.map(function (p) { return p.text || ''; }).join('');
      if (!raw.trim()) { auDone(c); return; }
      var ans = aiParse(raw);
      aiCachePut(c, ans.g, ans.a, ans.s);
      go(ans.g, ans.a, ans.s);
    }).catch(function () {
      AU.explainFailed = true;
      auStatus('مفيش نت — بمشي معاك في الكارت');
      go(null, auCardText(c), null);
    });
  }

  /* a card he already answered is never asked again: explain it, show the saved answer, move on */
  function auDone(c) {
    if (!AU.on || AU.card !== c || AU.phase !== 'explain') return;
    if (state.answered[c.id] === undefined) { auAsk(c); return; }
    AU.asked = true;
    AU.phase = 'done';
    auIdkBtn(c, false);
    auArm(c, false);
    auTintClear(c);
    try { paintAnswer(c, state.answered[c.id], null); } catch (e) {}
    auStatus('الكارت ده جاوبته قبل كده — بكمّل');
    AU.i++;
    setTimeout(function () { if (AU.on) auStep(); }, 1100);
  }

  function auAsk(c) {
    if (!AU.on || AU.asked || !c) return;
    AU.asked = true;
    AU.phase = 'ask';
    AU.askAt = Date.now();
    stopTts();
    if (AU.audio) { try { AU.audio.pause(); } catch (e) {} AU.audio = null; }
    auTeachHide();
    auChipShow(false);
    var skip = document.getElementById('au-skip');
    if (skip) skip.style.display = 'none';
    auIdkBtn(c, true);
    auArm(c, true);
    auStatus('بيقرا السؤال…');
    auPad();
    auScrollTo(c);
    auSpeak(auTxt(c.q.text), 'q|' + c.id + '|' + aiHashStr(c.q.text), function () {
      auStatus('مستنيك تجاوب');
    });
  }

  var AU_STATIC = {};

  function auStaticUrl(key) {
    var p = String(key || '').split('|');
    if (p.length < 2 || !currentId) return '';
    if (p[0] !== 'q' && p[0] !== 'e' && p[0] !== 'p' && p[0] !== 'w') return '';
    if (p[0] === 'p') return 'assets/audio/' + currentId + '/' + p[1] + '-p' + p[2] + '.mp3';
    if (p[0] === 'w') return 'assets/audio/' + currentId + '/' + p[1] + '-w' + p[2] + '.mp3';
    return 'assets/audio/' + currentId + '/' + p[1] + (p[0] === 'q' ? '-q' : '') + '.mp3';
  }

  function auSpeak(text, key, done) {
    stopTts();
    if (AU.audio) { try { AU.audio.pause(); } catch (e) {} AU.audio = null; }
    if (AU.url) { try { URL.revokeObjectURL(AU.url); } catch (e) {} AU.url = null; }
    AU.voiceOk = false;
    var run = function (src) {
      if (!AU.on) return;
      AU.url = (typeof src === 'string') ? src : URL.createObjectURL(src);
      AU.audio = new Audio(AU.url);
      AU.audio.onplay = function () { AU.voiceOk = true; auGuy(true); };
      AU.audio.onended = function () { auGuy(false); if (done) done(); };
      AU.audio.onerror = function () { auGuy(false); if (done) done(); };
      AU.audio.onpause = function () { auGuy(false); };
      var p = AU.audio.play();
      if (p && p.catch) p.catch(function () { auStatus('الصوت مش شغال دلوقتي'); if (done) done(); });
    };
    var live = function () {
    idbGet('a', key).then(function (hit) {
      if (hit) { run(hit); return null; }
      if (!aiKey()) { if (done) done(); return null; }
      var attempt = function (n) {
        return ttsFetch(text).catch(function (e) {
          if (n > 0 && /5\d\d/.test(String(e && e.message))) {
            auStatus('بحاول تاني…');
            return new Promise(function (res) {
              setTimeout(function () { res(attempt(n - 1)); }, 900);
            });
          }
          throw e;
        });
      };
      return attempt(1).then(function (bytes) {
        return loadEncoder().then(function (lame) {
          var w = wavToPcm(bytes);
          var blob = encodeMp3(lame, w.pcm, w.rate, TTS_KBPS);
          idbPut('a', key, blob).then(function () { ttsRemember(key); });
          return blob;
        });
      }).then(run);
    }).catch(function () { auStatus('الصوت مش شغال دلوقتي'); if (done) done(); });
    };

    var st = auStaticUrl(key);
    if (st && AU_STATIC[st] !== 'miss') {
      if (AU_STATIC[st] === 'hit') { run(st); return; }
      fetch(st, { method: 'HEAD' }).then(function (r) {
        if (!r || !r.ok) throw new Error('miss');
        AU_STATIC[st] = 'hit';
        run(st);
      }).catch(function () {
        AU_STATIC[st] = 'miss';
        live();
      });
      return;
    }
    live();
  }

  function auAnswer(k) {
    if (!AU.on || AU.busy || !AU.card) return;
    if (k >= 0 && AU.askAt && Date.now() - AU.askAt < 700) return;
    var c = AU.card;
    AU.busy = true;
    var cel = auCardEl(c);
    var opts = cel ? cel.querySelectorAll('.opt') : [];
    for (var oi = 0; oi < opts.length; oi++) opts[oi].disabled = true;
    var right = (k >= 0 && k === c.q.correct);
    if (k >= 0 && opts[k]) opts[k].classList.add(right ? 'ok' : 'bad');
    if (!right && opts[c.q.correct]) opts[c.q.correct].classList.add('ok');
    auIdkBtn(c, false);
    state.answered[c.id] = k >= 0 ? k : -2;
    histNote(c.id, k, c.q.correct);
    save();
    paint();

    /* verdict on the card itself, right under the options: computed locally, no key, no network, no quota */
    var idk = (k < 0);
    var fb = document.getElementById('fb-' + c.id);
    if (fb) {
      fb.style.display = 'block';
      fb.className = 'fb show ' + ((idk || right) ? 'ok' : 'bad');
      fb.innerHTML = '<b>' + (idk ? 'مش عارف \u2014 دي الإجابة الصح.' : (right ? 'صح.' : 'غلط.')) + '</b> ' + (c.q.why || '');
    }
    auStatus(idk ? 'مش عارف \u2014 دي الإجابة الصح' : (right ? 'صح.' : 'غلط.'));
    auPad();
    auScrollTo(c);

    var next = function (delay) {
      AU.busy = false;
      if (!AU.on) return;
      AU.i++;
      setTimeout(function () { auStep(); }, delay == null ? 350 : delay);
    };

    var showFix = function (fix) {
      if (!fix || !fb) { next(3800); return; }
      var d1 = document.createElement('div');
      d1.className = 'au-fix';
      d1.innerHTML = '<b>ليه اختيارك غلط:</b> ' + fix.why;
      fb.appendChild(d1);
      if (fix.do) {
        var d2 = document.createElement('div');
        d2.className = 'au-fix';
        d2.innerHTML = '<b>اللي كان المفروض تعمله:</b> ' + fix.do;
        fb.appendChild(d2);
      }
      auPad();
      auScrollTo(c);
      var said = 'ليه اختيارك غلط. ' + fix.why + (fix.do ? ' اللي كان المفروض تعمله. ' + fix.do : '');
      AU.voiceOk = false;
      auSpeak(said, 'w|' + c.id + '|' + k + '|' + aiHashStr(said), function () {
        if (AU.voiceOk) { next(350); return; }
        next(3800);
      });
    };

    if (k >= 0 && !right) {
      auFixLoad(function () {
        var fix = auFixGet(c.id, k);
        if (fix) { showFix(fix); return; }
        if (!aiKey()) { next(3800); return; }
        auFixAsk(c, k, function (got) {
          if (got) { showFix(got); return; }
          next(3800);
        });
      });
      return;
    }

    if (!aiKey()) { next(3800); return; }

    var chosen = k >= 0 ? ('رقم ' + (k + 1) + ': ' + auTxt(c.q.options[k])) : 'مش عارف';
    var body = JSON.stringify({
      systemInstruction: { parts: [{ text: AU_SYS }] },
      contents: [{ parts: [{ text: 'الكارت:\n' + aiCardCtx(c) + '\n\nالسؤال: ' + auTxt(c.q.text) +
        '\nالاختيارات: ' + (c.q.options || []).map(function (o, i) { return (i + 1) + ') ' + auTxt(o); }).join(' | ') +
        '\nهو اختار: ' + chosen +
        (k < 0 ? '\nملاحظة مهمة: الطالب مقالش أي اختيار، هو بس قال «مش عارف». ممنوع تقول له «انت اخترت» أو تنسب له اختيار. اشرحله ليه الإجابة الصح هي دي في سطرين.' : '') +
        '\nالصح: رقم ' + ((c.q.correct == null ? 0 : c.q.correct) + 1) + ': ' + auTxt((c.q.options || [])[c.q.correct] || '') +
        '\nالشرح من الكارت: ' + (c.q.why || '') }] }],
      generationConfig: {
        temperature: 0.4, maxOutputTokens: 400,
        responseMimeType: 'application/json',
        responseSchema: { type: 'OBJECT', properties: { v: { type: 'STRING', enum: ['right', 'wrong'] }, s: { type: 'STRING' } }, required: ['v', 's'] }
      }
    });
    aiCall(body, 0).then(function (res) {
      if (!res.ok) { auStatus('التفسير الصوتي مش شغال دلوقتي (' + res.status + ')'); next(3800); return; }
      var j = null;
      try { j = JSON.parse(res.text); } catch (e) { j = null; }
      var raw = ((j && j.candidates && j.candidates[0] && j.candidates[0].content &&
        j.candidates[0].content.parts) || []).map(function (p) { return p.text || ''; }).join('');
      var o = null;
      try { o = JSON.parse(raw); } catch (e) { o = null; }
      var script = (o && o.s) ? auTxt(o.s) : '';
      if (!script) { next(3800); return; }
      if (fb) {
        var td = document.createElement('div');
        td.className = 'au-tutor';
        td.textContent = script;
        fb.appendChild(td);
      }
      auPad();
      auScrollTo(c);
      auSpeak(script, 'f|' + c.id + '|' + k + '|' + aiHashStr(script), function () { next(350); });
    }).catch(function () {
      auStatus('مفيش نت — الشرح من الكارت');
      next(3800);
    });
  }

  /* ---------- smart: weakness tracking + targeted drills ---------- */
  var SMART_REPHRASE_MAX = 10;
  var SMART_SEED = String(Date.now());

  function histNote(cid, k, correct) {
    if (!state.hist) state.hist = {};
    var h = state.hist[cid] || (state.hist[cid] = { n: 0, w: 0, picks: {} });
    h.n = (h.n || 0) + 1;
    if (!(k >= 0 && k === correct)) h.w = (h.w || 0) + 1;
    if (!h.picks) h.picks = {};
    h.picks[k] = (h.picks[k] || 0) + 1;
    h.t = Date.now();
    save();
  }

  function smartShortSec(sec) {
    return String(sec || '').replace(/^الفصل\s+\S+\s*·\s*/, '');
  }

  function weakTopics(d) {
    var map = {}, order = [];
    d.cards.forEach(function (c) {
      if (state.answered[c.id] === undefined) return;
      var s = map[c.sec];
      if (!s) { s = map[c.sec] = { sec: c.sec, seen: 0, wrong: 0, ids: [] }; order.push(s); }
      s.seen++;
      if (c.q.correct != null && state.answered[c.id] !== c.q.correct) { s.wrong++; s.ids.push(c.id); }
    });
    return order.filter(function (s) { return s.wrong > 0; }).sort(function (a, b) {
      return (b.wrong - a.wrong) || (b.wrong / b.seen - a.wrong / a.seen);
    });
  }

  function smartStyle() {
    if (document.getElementById('sm-style')) return;
    var st = document.createElement('style');
    st.id = 'sm-style';
    st.textContent = [
      '.bar-top{display:flex;align-items:center;gap:8px;flex-wrap:nowrap}',
      '.bar-title{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.bar-count{flex:0 0 auto;white-space:nowrap}',
      '.bar-chips{display:flex;align-items:center;gap:7px;margin:6px 0 0;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none}',
      '.bar-chips::-webkit-scrollbar{display:none}',
      '.bar-chips > *{flex:0 0 auto;white-space:nowrap}',
      '.auto-b,.laws-link{white-space:nowrap}',
      '.sm-list{margin:6px 0 18px}',
      '.sm-row{display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #E6DCC8;border-radius:14px;padding:11px 12px;margin:0 0 9px}',
      '.sm-txt{flex:1 1 auto;min-width:0}',
      '.sm-sec{font-size:14.5px;font-weight:700;color:#16324F;margin:0 0 3px;line-height:1.45}',
      '.sm-n{font-size:12.5px;color:#8C3A2B;margin:0}',
      '.sm-go{flex:0 0 auto;font-size:13.5px;font-weight:700;color:#16324F;background:#FBF0DC;border:1px solid #E6DCC8;border-radius:99px;padding:7px 14px;text-decoration:none}',
      '.sm-empty{background:#fff;border:1px dashed #E6DCC8;border-radius:14px;padding:16px;margin:8px 0}',
      '.sm-e1{font-size:15px;font-weight:700;color:#16324F;margin:0 0 6px}',
      '.sm-e2{font-size:13.5px;color:#6B7787;margin:0;line-height:1.7}',
      '.sm-q{background:#fff;border:1px solid #E6DCC8;border-radius:14px;padding:12px;margin:0 0 11px}',
      '.sm-qh{display:flex;align-items:center;gap:8px;margin:0 0 7px}',
      '.sm-i{font-size:11.5px;color:#8C8676;background:#FBF6E9;border:1px solid #EADFC2;border-radius:99px;padding:2px 9px}',
      '.sm-stem{font-size:14.5px;line-height:1.7;color:#16324F;margin:0 0 9px}',
      '.sm-opt{display:block;width:100%;text-align:right;background:#fff;border:1px solid #E6DCC8;border-radius:12px;padding:9px 11px;margin:0 0 7px;min-height:42px;font:inherit;font-size:14px;line-height:1.5;color:#16324F;cursor:pointer}',
      '.sm-opt:active{background:#F5EEDC}',
      '.sm-opt.ok{border-color:#2E6B4F;background:#EDF5F0;color:#2E6B4F;font-weight:500}',
      '.sm-opt.bad{border-color:#8C3A2B;background:#F8EDEA;color:#8C3A2B}',
      '.sm-fb{display:none;font-size:13.5px;line-height:1.75;border-radius:12px;padding:9px 10px;margin:8px 0 0}',
      '.sm-fb.show{display:block}',
      '.sm-fb.ok{background:#EDF5F0;border:1px solid #CFE3D6;color:#2E6B4F}',
      '.sm-fb.bad{background:#F8EDEA;border:1px solid #EBD2CB;color:#8C3A2B}',
      '.sm-note{font-size:12.5px;color:#8C8676;margin:0 0 12px;line-height:1.7}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function renderWeak(id) {
    smartStyle();
    getSubject(id).then(function (d) {
      var rows = weakTopics(d);
      var tot = rows.reduce(function (a, s) { return a + s.wrong; }, 0);
      var head = '<div class="bar"><div class="bar-top">' +
        '<a class="bar-title" href="#/' + id + '">نقاط ضعفي</a>' +
        '<span class="bar-count">' + tot + ' غلط</span>' +
        '</div><div class="bar-chips">' +
        '<a class="laws-link" href="#/' + id + '">الكروت</a>' +
        '</div><div class="track"><div class="fill" style="width:' +
        (d.cards.length ? Math.min(100, 100 * tot / d.cards.length) : 0) + '%"></div></div></div>';
      var body;
      if (!rows.length) {
        body = '<div class="sm-empty"><p class="sm-e1">لسه مفيش حاجة باينة.</p>' +
          '<p class="sm-e2">جاوب كام سؤال في الكروت وأنا هجمعلك اللي بتغلط فيه وأدربك عليه لوحده.</p></div>';
      } else {
        body = '<p class="sm-note">دي الحاجات اللي غلطت فيها. دوس «درّبني» وأجيبلك أسئلة على نفس النقطة بصياغة تانية.</p>' +
          '<div class="sm-list">' + rows.map(function (s) {
            return '<div class="sm-row"><div class="sm-txt">' +
              '<p class="sm-sec">' + smartShortSec(s.sec) + '</p>' +
              '<p class="sm-n">' + s.wrong + ' غلط من ' + s.seen + '</p></div>' +
              '<a class="sm-go" href="#/' + id + '/drill/' + encodeURIComponent(s.sec) + '">درّبني</a></div>';
          }).join('') + '</div>';
      }
      app.innerHTML = head + '<div class="wrap">' + body + '</div>';
    }).catch(function () {
      app.innerHTML = '<div class="home"><p class="sub">المادة دي مش موجودة.</p></div>';
    });
  }

  function smartShuffle(arr, seed) {
    var a = arr.slice(), s = 0, str = String(seed), i, j, t, r;
    for (i = 0; i < str.length; i++) s = (s * 31 + str.charCodeAt(i)) | 0;
    s = Math.abs(s) || 7;
    for (j = a.length - 1; j > 0; j--) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      r = s % (j + 1);
      t = a[j]; a[j] = a[r]; a[r] = t;
    }
    return a;
  }

  function smartPack(html) {
    var nums = [], re = /<span class=['"]f['"]>([\s\S]*?)<\/span>/g, m, out = '', last = 0;
    while ((m = re.exec(html))) {
      out += html.slice(last, m.index) + '\u27E6' + nums.length + '\u27E7';
      nums.push(m[1]);
      last = m.index + m[0].length;
    }
    out += html.slice(last);
    var plain = out.replace(/\u27E6\d+\u27E7/g, '');
    return { text: out, nums: nums, digits: (plain.match(/\d/g) || []).join('') };
  }

  function smartUnpack(pk, raw) {
    var t = String(raw || '').trim();
    t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    var obj = null;
    try { obj = JSON.parse(t); } catch (e) { obj = null; }
    var stem = (obj && typeof obj.stem === 'string') ? obj.stem : '';
    if (!stem) return '';
    stem = stem.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    var i, ph;
    var found = (stem.match(/\u27E6\d+\u27E7/g) || []);
    if (found.length !== pk.nums.length) return '';
    for (i = 0; i < pk.nums.length; i++) {
      ph = '\u27E6' + i + '\u27E7';
      if (stem.split(ph).length - 1 !== 1) return '';
    }
    if (/[\u27E6\u27E7]/.test(stem.replace(/\u27E6\d+\u27E7/g, ''))) return '';
    var digits = (stem.replace(/\u27E6\d+\u27E7/g, '').match(/\d/g) || []).join('');
    if (digits !== pk.digits) return '';
    if (stem.length < pk.text.length * 0.55 || stem.length > pk.text.length * 2.1) return '';
    var out = stem;
    for (i = 0; i < pk.nums.length; i++) {
      out = out.replace('\u27E6' + i + '\u27E7', '<span class="f">' + pk.nums[i] + '</span>');
    }
    return out;
  }

  function smartFetch(body, i) {
    i = i || 0;
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + AI_MODELS[i] + ':generateContent';
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiKey() },
      body: body
    }).then(function (r) {
      return r.text().then(function (t) { return { ok: r.ok, status: r.status, text: t }; });
    }).then(function (res) {
      if (!res.ok && i + 1 < AI_MODELS.length &&
          (res.status === 404 || res.status === 429 || res.status >= 500)) {
        return smartFetch(body, i + 1);
      }
      return res;
    });
  }

  function smartStem(c) {
    if (!aiKey() || !c || !c.q || !c.q.text) return Promise.resolve('');
    var key = 'r2|' + c.id + '|' + aiHashStr(c.q.text);
    return idbGet('a', key).then(function (hit) {
      if (typeof hit === 'string' && hit) return hit;
      var pk = smartPack(c.q.text);
      var body = JSON.stringify({
        systemInstruction: { parts: [{ text: [
          'انت مدرس محاسبة في معهد فني مصري.',
          'هتاخد سؤال اختيار من متعدد من ملزمة الطالب، وترجع نفس السؤال بصياغة تانية خالص، بعامية مصرية بسيطة، بنفس المعنى بالظبط.',
          (pk.nums.length
            ? 'الأرقام في السؤال مكتوبة على شكل ⟦0⟧ ⟦1⟧. سيبها زي ما هي، في نفس مكانها، ومتغيّرش الرقم اللي جواها.'
            : 'ممنوع تزوّد أي أرقام أو رموز مش موجودة في السؤال.'),
          'ممنوع تزوّد معطيات جديدة، وممنوع تغيّر المطلوب، وممنوع تحل السؤال أو تقول الإجابة.',
          'ردّك JSON فيه مفتاح واحد: stem.'
        ].join('\n') }] },
        contents: [{ parts: [{ text: pk.text }] }],
        generationConfig: {
          temperature: 0.75,
          maxOutputTokens: 400,
          responseMimeType: 'application/json',
          responseSchema: { type: 'OBJECT', properties: { stem: { type: 'STRING' } }, required: ['stem'] }
        }
      });
      var once = function () {
        return smartFetch(body, 0).then(function (res) {
          if (!res.ok) return '';
          var data = null;
          try { data = JSON.parse(res.text); } catch (e) { data = null; }
          var parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content &&
            data.candidates[0].content.parts) || [];
          var raw = parts.map(function (p) { return p.text || ''; }).join('');
          var stem = smartUnpack(pk, raw);
          if (!stem) {
            try {
              window.__smDbg = (window.__smDbg || []);
              window.__smDbg.push(c.id + ' :: ' + raw.slice(0, 140));
            } catch (e) {}
            return '';
          }
          return stem;
        });
      };
      return once().then(function (stem) {
        if (stem) return stem;
        return once();
      }).then(function (stem) {
        if (!stem) return '';
        idbPut('a', key, stem);
        return stem;
      });
    }).catch(function () { return ''; });
  }

  function renderDrill(id, sec) {
    smartStyle();
    getSubject(id).then(function (d) {
      var wrong = [], rest = [];
      d.cards.forEach(function (c) {
        if (c.sec !== sec) return;
        if (c.drillImg) return;
        if (c.q.correct == null || !c.q.options || !c.q.options.length) return;
        if (state.answered[c.id] !== undefined && state.answered[c.id] !== c.q.correct) wrong.push(c);
        else rest.push(c);
      });
      var list = wrong.concat(rest).slice(0, 12);
      var head = '<div class="bar"><div class="bar-top">' +
        '<a class="bar-title" href="#/' + id + '/weak">تدريب</a>' +
        '<span class="bar-count">' + list.length + ' سؤال</span>' +
        '</div><div class="bar-chips">' +
        '<a class="laws-link" href="#/' + id + '">رجوع للكروت</a>' +
        '</div></div>';
      if (!list.length) {
        app.innerHTML = head + '<div class="wrap"><div class="sm-empty">' +
          '<p class="sm-e1">مفيش أسئلة على النقطة دي.</p>' +
          '<p class="sm-e2">النقطة دي أسئلتها كلها فيها صور بيانات، وسيبتها زي ما هي.</p></div></div>';
        return;
      }
      var html = '<p class="sm-note">' + smartShortSec(sec) + ' · نفس النقطة، صياغة تانية. الإجابة الصح من الكارت نفسه.</p>' +
        list.map(function (c, i) {
          var order = smartShuffle([0, 1, 2], c.id + '|' + i + '|' + SMART_SEED);
          return '<section class="sm-q" data-id="' + c.id + '" data-map="' + order.join(',') + '">' +
            '<div class="sm-qh"><span class="sm-i">' + (i + 1) + '</span></div>' +
            '<div class="sm-stem">' + c.q.text + '</div>' +
            '<div class="sm-opts">' + order.map(function (oi, k) {
              return '<button class="sm-opt" type="button" data-k="' + k + '">' + c.q.options[oi] + '</button>';
            }).join('') + '</div>' +
            '<p class="sm-fb"></p></section>';
        }).join('');
      app.innerHTML = head + '<div class="wrap" id="sm-drill">' + html + '</div>';
      var box = document.getElementById('sm-drill');
      var byId = {};
      d.cards.forEach(function (c) { byId[c.id] = c; });

      box.addEventListener('click', function (e) {
        var b = e.target.closest('.sm-opt');
        if (!b || b.disabled) return;
        var q = b.closest('.sm-q');
        var c = byId[q.dataset.id];
        if (!c) return;
        var map = q.dataset.map.split(',').map(Number);
        var k = +b.dataset.k;
        var orig = map[k];
        var right = (orig === c.q.correct);
        var opts = q.querySelectorAll('.sm-opt');
        opts.forEach(function (x) { x.disabled = true; });
        b.classList.add(right ? 'ok' : 'bad');
        if (!right) {
          var ri = map.indexOf(c.q.correct);
          if (opts[ri]) opts[ri].classList.add('ok');
        }
        var fb = q.querySelector('.sm-fb');
        fb.className = 'sm-fb show ' + (right ? 'ok' : 'bad');
        fb.innerHTML = (right ? '<b>صح.</b> ' : '<b>مش صح.</b> ') + (c.q.why || '');
        var stemEl = q.querySelector('.sm-stem');
        if (stemEl) stemEl.dataset.done = '1';
        histNote(c.id, orig, c.q.correct);
      });

      list.slice(0, SMART_REPHRASE_MAX).forEach(function (c) {
        smartStem(c).then(function (txt) {
          if (!txt) return;
          var el = box.querySelector('.sm-q[data-id="' + c.id + '"] .sm-stem');
          if (el && !el.dataset.done) el.innerHTML = txt;
        }).catch(function () {});
      });
    }).catch(function () {
      app.innerHTML = '<div class="home"><p class="sub">المادة دي مش موجودة.</p></div>';
    });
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

  function revealWhy(cid, src) {
    var c = cardById(cid);
    if (!c) return;
    var qtxt = src ? String(src.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 240) : '';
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
      var q = t && t.closest ? t.closest('.q-t, .opt, .card') : null;
      if (q) {
        var card = q.closest('.card');
        if (card) { revealWhy(card.id, q); armLens(false); }
      }
    });
    lensEl.addEventListener('pointercancel', function () { lensStart = null; lensEl.classList.remove('dragging'); });
  }

  document.addEventListener('click', function (e) {
    if (!lensArmed) return;
    /* العدسة شغالة على الكارت كله: السؤال أو أي اختيار جواه. بنمسك الدوسة قبل
       ما الاختيار يتسجل. */
    var hit = e.target.closest ? e.target.closest('.q-t, .opt, .card') : null;
    if (!hit) return;
    var card = hit.closest ? hit.closest('.card') : null;
    if (!card) return;
    e.preventDefault();
    e.stopPropagation();
    revealWhy(card.id, hit);
    armLens(false);
  }, true);

  /* ---------- backup and restore ---------- */
  function two(n) { return (n < 10 ? '0' : '') + n; }

  function exportProgress() {
    var d = new Date();
    var name = 'study-progress-' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + '.json';
    var out = { app: 'study-feed', v: 1, at: d.toISOString(), answered: state.answered, last: state.last, done: state.done || {} };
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
      state.done = data.done || {};
    } else {
      Object.keys(data.done || {}).forEach(function (k) { state.done[k] = 1; });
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
  function doneMap() { if (!state.done) state.done = {}; return state.done; }

  function examPassed(s) {
    if (!s || !s.examDate) return false;
    var t = new Date(s.examDate + 'T23:59:59');
    if (isNaN(t.getTime())) return false;
    return t.getTime() < Date.now();
  }

  function liveSubjects() {
    return subjects.filter(function (s) { return !examPassed(s); });
  }

  function nextSubject() {
    var d = doneMap();
    var open = liveSubjects().filter(function (s) { return s.ready && !d[s.id]; });
    return open.length ? open[0].id : '';
  }

  function doneStyle() {
    if (document.getElementById('done-style')) return;
    var s = document.createElement('style');
    s.id = 'done-style';
    s.textContent = [
      '.srow{position:relative}',
      '.srow .t{padding-left:44px}',
      '.srow .doneb{position:absolute;left:12px;top:12px;width:28px;height:28px;border-radius:50%;',
      'display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:800;line-height:1;',
      'border:1.5px solid var(--line);background:#fff;color:#c9d3cf;cursor:pointer;z-index:2}',
      '.srow.done{opacity:.72}',
      '.srow.done .t{text-decoration:line-through;text-decoration-thickness:2px;text-decoration-color:#14713d}',
      '.srow.done .doneb{background:#14713d;border-color:#14713d;color:#fff}',
      '.srow.next{border-color:#14713d;box-shadow:0 0 0 2px rgba(20,113,61,.12)}',
      '.srow .nx{display:inline-block;font-size:11.5px;font-weight:800;color:#14713d;background:#eaf5ee;',
      'border-radius:999px;padding:1px 9px;margin-left:6px;vertical-align:middle}'
    ].join('');
    document.head.appendChild(s);
  }

  function wireDone() {
    if (app.__doneWired) return;
    app.__doneWired = 1;
    app.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.doneb') : null;
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      var id = b.getAttribute('data-done');
      var d = doneMap();
      if (d[id]) delete d[id]; else d[id] = 1;
      save();
      renderHome();
    });
  }

  function renderHome() {
    doneStyle();
    var d = doneMap();
    var nx = nextSubject();
    var grpDone = false;
    var rows = liveSubjects().map(function (s) {
      var head = '';
      if (s.section === 'other' && !grpDone) {
        grpDone = true;
        head = '<p class="grp-h" style="margin:22px 4px 8px;font-weight:700;font-size:15px;color:#5b6b67">مواد تانية</p>';
      }
      if (!s.ready) {
        return head + '<div class="srow soon"><p class="t">' + s.title + '</p>' +
               '<p class="m">' + s.exam + ' · لسه</p></div>';
      }
      var cls = 'srow' + (d[s.id] ? ' done' : '') + (s.id === nx ? ' next' : '');
      return head + '<a class="' + cls + '" href="#/' + s.id + '" data-id="' + s.id + '">' +
             '<span class="doneb" data-done="' + s.id + '" role="button" aria-label="المادة خلصت">✓</span>' +
             '<p class="t">' + s.title + (s.id === nx ? '<span class="nx">الجاي</span>' : '') + '</p>' +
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
    wireDone();
    liveSubjects().filter(function (s) { return s.ready; }).forEach(function (s) {
      getSubject(s.id).then(function (d) {
        var a = answeredCount(d), n = d.cards.length;
        var el = app.querySelector('[data-id="' + s.id + '"]');
        if (!el) return;
        el.querySelector('.p i').style.width = (n ? 100 * a / n : 0) + '%';
        el.querySelector('.n').textContent = a + ' / ' + n;
      }).catch(function () {});
    });
  }

  /* ---------- video ---------- */
  function closeVideo() {
    var o = document.getElementById('zk-video');
    if (!o) return;
    var v = o.querySelector('video');
    if (v) { try { v.pause(); } catch (e) {} v.removeAttribute('src'); try { v.load(); } catch (e) {} }
    if (o.parentNode) o.parentNode.removeChild(o);
  }
  function openVideo(src, poster) {
    closeVideo();
    var d = document.createElement('div');
    d.id = 'zk-video';
    d.setAttribute('role', 'dialog');
    d.style.cssText = 'position:fixed;inset:0;z-index:9600;background:#0b1f1c;display:flex;align-items:center;' +
      'justify-content:center;padding:0;margin:0';
    var v = document.createElement('video');
    v.controls = true; v.playsInline = true; v.preload = 'metadata'; v.setAttribute('playsinline', '');
    v.src = src;
    if (poster) v.poster = poster;
    v.style.cssText = 'width:100%;max-height:100%;background:#000';
    var x = document.createElement('button');
    x.type = 'button'; x.textContent = '✕';
    x.style.cssText = 'position:fixed;top:calc(10px + env(safe-area-inset-top));left:12px;z-index:9601;' +
      'width:42px;height:42px;border-radius:50%;border:0;background:rgba(255,255,255,.16);color:#fff;font-size:20px';
    x.onclick = closeVideo;
    d.appendChild(v); d.appendChild(x);
    document.body.appendChild(d);
    try { v.play(); } catch (e) {}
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

  function drillBlock(c) {
    if (c.drillImg && c.drillImg.src) {
      var w = parseInt(c.drillImg.w, 10) || 0, h = parseInt(c.drillImg.h, 10) || 0;
      return '<div class="drill drill-img"><img src="' + c.drillImg.src + '" alt="بيانات السؤال"' +
        (w && h ? ' width="' + w + '" height="' + h + '"' : '') + ' loading="lazy" decoding="async"></div>';
    }
    if (!c.drill || !c.drill.lines || !c.drill.lines.length) return '';
    return '<div class="drill"><div class="drill-h">' + (c.drill.title || 'بيانات السؤال') + '</div><ul>' +
      c.drill.lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') + '</ul></div>';
  }

  function solBlock(c) {
    if (!c.q.steps || !c.q.steps.length) return '';
    return '<button class="opt sol-b" data-id="' + c.id + '" type="button">شوف الحل</button>' +
      '<ol class="sol" id="sol-' + c.id + '" style="display:none;margin:0;padding:0 20px 0 0;line-height:1.9;font-size:15px">' +
      c.q.steps.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>';
  }

  function cardEl(c, firstOfSec, isFirst) {
    c = c || {};
    if (!c.id) c.id = 'card-' + Math.random().toString(36).slice(2, 8);
    var hasQ = !!(c.q && (c.q.text || (c.q.options && c.q.options.length)));
    var el = document.createElement('section');
    el.className = 'card';
    el.id = c.id;
    el.innerHTML =
      '<div class="card-top"><span class="chip">' + c.sec + '</span>' +
      '<button class="ai-b" data-id="' + c.id + '" type="button" aria-label="اشرحلي بالذكاء الاصطناعي">✨ اشرحلي</button>' +
      '<button class="say" data-id="' + c.id + '" aria-label="اسمع الكارت">🔊 اسمع الشرح</button>' +
      ((firstOfSec && GOV_DLG[c.sec]) ? '<button class="dlg-b" type="button" data-sec="' +
        String(c.sec).replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '">🎧 الحوار الكامل</button>' : '') +
      ((isFirst && SUBJ_DLG[currentId]) ? '<button class="dlg-b" type="button" data-sec="__subject">🎧 الحوار الكامل</button>' : '') + '</div>' +
      '<h2>' + c.title + '</h2>' +
      (c.body || []).map(function (p) { return '<p>' + p + '</p>'; }).join('') +
      (c.example && c.example.lines ? '<div class="ex"><div class="ex-h">' + (c.example.title || '') + '</div><ul>' +
      c.example.lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') + '</ul></div>' : '') +
      lawBlock(c.law) +
      (hasQ ? ('<div class="q"><div class="q-h">سؤال سريع</div>' + drillBlock(c) + '<div class="q-t">' + c.q.text + '</div>' +
      ((c.q.options && c.q.options.length) ? c.q.options.map(function (o, k) {
        return '<button class="opt" data-id="' + c.id + '" data-k="' + k + '">' + o + '</button>';
      }).join('') : solBlock(c)) +
      '<p class="fb" id="fb-' + c.id + '"></p></div>')
        : ('<div class="q"><div class="q-h">ملاحظة</div><p class="fb show">الكارت ده شرح من غير سؤال، تقدر تعدّيه.</p></div>'));
    if (state.answered[c.id] !== undefined) paintAnswer(c, state.answered[c.id], el);
    return el;
  }

  function paintAnswer(c, k, scope) {
    if (!c || !c.q) return;
    var card = scope || document.getElementById(c.id);
    if (!card) return;
    var fb = scope ? scope.querySelector('.fb') : document.getElementById('fb-' + c.id);
    var opts = card.querySelectorAll('.opt');
    opts.forEach(function (b) { b.disabled = true; });
    if (c.q.correct == null) {
      var sol = scope ? scope.querySelector('.sol') : document.getElementById('sol-' + c.id);
      if (sol) sol.style.display = '';
      var sb = card.querySelector('.sol-b');
      if (sb) sb.style.display = 'none';
      if (fb) { fb.className = 'fb show ok'; fb.innerHTML = '<b>الحل:</b> ' + (c.q.why || ''); }
      return;
    }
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
    if (!c || !c.q) return;
    paintAnswer(c, k);
    state.answered[cid] = k;
    if (c.q.correct != null) histNote(cid, k, c.q.correct);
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
        '<span class="bar-count" id="cnt">0 / ' + d.cards.length + '</span>' +
        '</div><div class="bar-chips">' +
        '<button class="auto-b" id="auto-b" type="button">▶ أوتو</button>' +
        '<a class="laws-link" href="#/' + id + '/weak">نقاط ضعفي</a>' +
        '<a class="laws-link" href="#/' + id + '/laws">القوانين</a>' +
        (d.links || []).map(function (l) {
          if (l.video) return '<button class="laws-link vid-b" type="button" data-video="' + l.video + '"' +
            (l.poster ? ' data-poster="' + l.poster + '"' : '') + '>' + l.label + '</button>';
          return '<a class="laws-link" href="' + l.href + '">' + l.label + '</a>';
        }).join('') +
        '</div><div class="track"><div class="fill" id="fill"></div></div></div>' +
        '<div class="wrap" id="feed"></div>' +
        '<div class="wrap" style="padding-top:0"><p class="foot">' +
        (d.foot || 'مبني على ملازم المادة وشرح المحاضرات.') + '</p></div>';

      app.querySelectorAll('.vid-b').forEach(function (b) {
        b.onclick = function () { openVideo(b.getAttribute('data-video'), b.getAttribute('data-poster')); };
      });
      var feed = document.getElementById('feed');
      var lastSec = null, firstDone = false;
      d.cards.forEach(function (c) {
        var el = null;
        try { el = cardEl(c, c.sec !== lastSec, !firstDone); }
        catch (e) {
          el = document.createElement('section');
          el.className = 'card';
          el.id = (c && c.id) || ('card-' + Math.random().toString(36).slice(2, 8));
          el.innerHTML = '<h2>' + ((c && c.title) || 'كارت') + '</h2>' +
            '<p class="fb show">الكارت ده فيه مشكلة في بياناته، بس باقي المادة شغالة.</p>';
        }
        feed.appendChild(el);
        firstDone = true;
        lastSec = c && c.sec;
      });
      paint();
      /* ارجع لنفس المكان اللي كان فيه، واحفظه وهو بينزل */
      (function () {
        var POS = 'study-pos-v1', saved = 0, t = null;
        try { var ps = JSON.parse(localStorage.getItem(POS) || '{}'); saved = ps[id] || 0; } catch (e) {}
        if (saved) setTimeout(function () { window.scrollTo(0, saved); }, 80);
      })();

      feed.addEventListener('click', function (e) {
        var ab = e.target.closest('.ai-b');
        if (ab) {
          var ac = d.cards.filter(function (x) { return x.id === ab.dataset.id; })[0];
          if (ac) aiOpen(ac);
          return;
        }
        var db = e.target.closest('.dlg-b');
        if (db) { dlgPlay(db); return; }
        var s = e.target.closest('.say');
        if (s) {
          var card = d.cards.filter(function (x) { return x.id === s.dataset.id; })[0];
          if (card) speakCard(card, s);
          return;
        }
        var sb = e.target.closest('.sol-b');
        if (sb) { answer(sb.dataset.id, -1); return; }
        var b = e.target.closest('.opt');
        if (b && !b.disabled && b.dataset.k !== undefined) answer(b.dataset.id, +b.dataset.k);
      });
      var posTimer = null;
      window.onscroll = function () {
        var cards = feed.querySelectorAll('.card');
        for (var i = 0; i < cards.length; i++) {
          var r = cards[i].getBoundingClientRect();
          if (r.top >= -40) { state.last[id] = cards[i].id; break; }
        }
        save();
        if (posTimer) return;
        posTimer = setTimeout(function () {
          posTimer = null;
          try {
            var m2 = JSON.parse(localStorage.getItem('study-pos-v1') || '{}');
            m2[id] = Math.round(window.scrollY);
            localStorage.setItem('study-pos-v1', JSON.stringify(m2));
          } catch (e) {}
        }, 400);
      };

      var ab = document.getElementById('auto-b');
      if (ab) ab.onclick = function () { auStart(); };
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
        '<span class="bar-count">' + withLaw.length + ' قانون</span>' +
        '</div><div class="bar-chips">' +
        '<a class="laws-link" href="#/' + id + '">الكروت</a>' +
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
    var h = location.hash || '';
    var md = h.match(/^#\/([A-Za-z0-9_-]+)\/drill\/(.+)$/);
    var mw = h.match(/^#\/([A-Za-z0-9_-]+)\/weak$/);
    var m = h.match(/^#\/([A-Za-z0-9_-]+)(\/laws)?/);
    window.onscroll = null;
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    if (md) {
      currentId = md[1]; view = 'drill';
      renderDrill(md[1], decodeURIComponent(md[2]));
    } else if (mw) {
      currentId = mw[1]; view = 'weak';
      renderWeak(mw[1]);
    } else if (m) {
      currentId = m[1];
      view = m[2] ? 'laws' : 'feed';
      if (view === 'laws') renderLaws(m[1]);
      else {
        if (!document.getElementById('feed')) {
          app.innerHTML = '<div class="wrap" style="padding:28px 12px;text-align:center"><p class="sub">بيحمّل…</p></div>';
        }
        renderSubject(m[1]);
      }
    } else {
      currentId = null; view = 'feed';
      renderHome();
    }
  }

  load();
  aiStyle();
  auNextBuild();
  smartStyle();
  dlgManLoad(function () {});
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
