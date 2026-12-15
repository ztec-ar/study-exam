'use strict';
const STORAGE='study-admin-regular-year3-v1';
const app=document.getElementById('app');
const E=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el};
const button=(text,fn)=>{const b=E('button','',text);b.type='button';b.onclick=fn;return b};
const link=(text,href,cls)=>{const a=E('a',cls,text);a.href=href;return a};
const slug=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const sameAsset=(path,kind)=>typeof path==='string'&&new RegExp('^assets/'+kind+'/[a-z0-9][a-z0-9./-]*$','i').test(path)&&!path.includes('..');
let progress={answered:{},last:{}};try{const s=JSON.parse(localStorage.getItem(STORAGE));if(s?.answered&&s?.last)progress=s}catch{}
function save(){try{localStorage.setItem(STORAGE,JSON.stringify(progress))}catch{}}
async function load(path){const response=await fetch(path,{cache:'no-cache'});if(!response.ok)throw Error('read failed');return response.json()}
function rich(el,value){
 const t=document.createElement('template');t.innerHTML=String(value??'');
 function append(parent,node){if(node.nodeType===3){parent.append(document.createTextNode(node.data));return}if(node.nodeType!==1)return;
  if(['B','STRONG','EM','BR'].includes(node.tagName)||node.tagName==='SPAN'&&node.classList.contains('f')){const child=E(node.tagName.toLowerCase(),node.tagName==='SPAN'?'f':'');for(const n of node.childNodes)append(child,n);parent.append(child);return}
  if(!['SCRIPT','STYLE','IFRAME','OBJECT','TEMPLATE'].includes(node.tagName))for(const n of node.childNodes)append(parent,n);
 }
 for(const n of t.content.childNodes)append(el,n);return el;
}
const line=(tag,cls,v)=>rich(E(tag,cls),v);
const all=size=>String(size);
let catalog=[], versions={}, serial=0, audio=null, auto=false, current=null, armed=null, observer=null, pending=null;
function stopAudio(){if(audio){audio.pause();audio.onended=null;audio.onerror=null;audio=null}window.speechSynthesis?.cancel();document.querySelectorAll('.au-hl').forEach(n=>n.classList.remove('au-hl'))}
function reset(){stopAudio();clearTimeout(pending);auto=false;current=null;armed=null;observer?.disconnect();document.body.classList.remove('adm-feed');document.getElementById('au-next')?.remove()}
function home(){
 const panel=E('main','home adm-home');panel.append(E('p','adm-home-kicker','إدارة انتظام · الفرقة التالتة'),E('h1','','منهج الترم'),E('p','sub','الشرح، الأمثلة والأسئلة، كارت كارت.'));
 if(!catalog.length){const empty=E('section','adm-empty');empty.append(E('h2','','لسه مفيش مواد هنا'),E('p','','المواد هتظهر هنا بعد إضافة الملازم.'));panel.append(empty)}
 for(const s of catalog){const tile=link(s.title,'#/'+s.id,'srow');if(s.exam)tile.append(E('p','m',s.exam));panel.append(tile)}
 app.replaceChildren(panel);window.scrollTo(0,0);
}
function heading(title,controls){const header=E('header','bar');const row=E('div','bar-top');const label=E('span','bar-title',title);const count=E('span','bar-count');row.append(label,count);const menu=E('div','bar-chips adm-controls');menu.append(link('المواد','#/'),...controls);const status=E('p','feed-status');status.setAttribute('role','status');const track=E('div','track');const fill=E('div','fill');track.append(fill);header.append(row,track,menu,status);return {header,count,fill,status}}
function lawBlock(law){const box=E('div','law');box.append(E('div','law-h','قانون · '+law.name),line('div','law-f',law.formula));for(const [key,label] of [['when','بيتستخدم: '],['not','ما بيتستخدمش: ']])if(law[key]){const p=E('p','lw');p.append(E('b','',label));rich(p,law[key]);box.append(p)}return box}
function drill(c){if(c.drillImg&&sameAsset(c.drillImg.src,'exercises')){const box=E('div','drill drill-img');const img=E('img');img.src=c.drillImg.src;img.alt=c.drillImg.alt||'بيانات السؤال من الملزمة';if(c.drillImg.w&&c.drillImg.h){img.width=c.drillImg.w;img.height=c.drillImg.h}img.loading='lazy';box.append(img);return box}if(c.drill?.lines?.length){const box=E('div','drill');const rows=E('ul');for(const l of c.drill.lines)rows.append(line('li','',l));box.append(E('div','drill-h',c.drill.title||'بيانات السؤال'),rows);return box}}
function listen(c,node,onEnd){stopAudio();const key=++serial;const end=()=>{if(key!==serial)return;node.classList.remove('au-hl');onEnd?.()};
 if(sameAsset(c.audio,'audio')){const a=new Audio(c.audio);audio=a;node.classList.add('au-hl');a.onended=end;a.onerror=end;a.play().catch(()=>{if(a===audio)end()});return}
 const ss=window.speechSynthesis;const voice=ss?.getVoices().find(v=>v.localService&&/^ar([_-]|$)/i.test(v.lang));
 if(voice){const msg=new SpeechSynthesisUtterance(node.textContent);msg.voice=voice;msg.lang=voice.lang;msg.onend=end;msg.onerror=end;node.classList.add('au-hl');ss.speak(msg);return}
 end();
}
function feed(s,d){
 const cards=d.cards;document.body.classList.add('adm-feed');const wrap=E('main','wrap'), nodes=new Map();
 const autoBtn=button('تشغيل تلقائي',start), stopBtn=button('وقّف',stop), skip=button('روح للسؤال',()=>{if(current)ask(current)});stopBtn.hidden=skip.hidden=true;
 const menu=[autoBtn,stopBtn,skip];if(cards.some(c=>c.law))menu.push(link('القوانين','#/'+s.id+'/laws'));
 const tab=button('▶ السؤال',()=>current?ask(current):start());tab.id='au-next';tab.className='au-next';document.body.append(tab);
 const head=heading(d.title||s.title,menu);const key=c=>s.id+'/'+c.id;
 const refresh=()=>{const n=cards.filter(c=>Object.hasOwn(progress.answered,key(c))).length;head.count.textContent=n+' / '+cards.length;head.fill.style.width=(cards.length?n/cards.length*100:0)+'%'};
 function stop(){++serial;resetLocal();head.status.textContent='';}
 function resetLocal(){stopAudio();clearTimeout(pending);auto=false;armed?.removeAttribute('aria-current');armed=null;current=null;autoBtn.hidden=false;stopBtn.hidden=skip.hidden=true;}
 function ask(c){++serial;stopAudio();const v=nodes.get(c.id);armed?.removeAttribute('aria-current');armed=v.q;armed.setAttribute('aria-current','true');skip.hidden=true;head.status.textContent='دورك تجاوب';armed.scrollIntoView({block:'start'});}
 function start(){if(auto)return;auto=true;autoBtn.hidden=true;stopBtn.hidden=false;next()}
 function next(){if(!auto||!wrap.isConnected)return;current=cards.find(c=>!Object.hasOwn(progress.answered,key(c)));if(!current){stop();head.status.textContent='خلصت أسئلة المادة.';return}const c=current,v=nodes.get(c.id);v.el.scrollIntoView({block:'start'});head.status.textContent='شرح الكارت';skip.hidden=false;listen(c,v.lesson,()=>{if(auto&&current===c)ask(c)});}
 function paint(c,k,feedback){const v=nodes.get(c.id);for(const [i,b] of v.options.entries()){b.disabled=true;b.classList.toggle('ok',i===c.q.correct);b.classList.toggle('bad',i===k&&k!==c.q.correct)}
  if(!feedback)return;const right=k===c.q.correct;v.fb.replaceChildren();v.fb.className='fb show '+(right?'ok':'bad');v.fb.append(E('b','',right?'صح. ':'مش صح. '));rich(v.fb,c.q.why);if(!right&&c.q.feedback?.[k])v.fb.append(line('p','',c.q.feedback[k]));}
 function answer(c,k){progress.answered[key(c)]=k;save();paint(c,k,true);refresh();if(auto&&current===c){head.status.textContent=k===c.q.correct?'صح':'راجع التصحيح';pending=setTimeout(next,3400);}}
 for(const c of cards){
  const el=E('section','card');el.id=c.id;
  const top=E('div','card-top');top.append(E('span','chip',c.sec));const lesson=E('div','adm-lesson');
  const say=button('🔊 اسمع الشرح',()=>{if(auto)stop();listen(c,lesson);});top.append(say);
  lesson.append(E('h2','',c.title));for(const b of c.body)lesson.append(line('p','',b));
  if(c.example?.lines?.length){const example=E('div','ex');const steps=E('ul');for(const t of c.example.lines)steps.append(line('li','',t));example.append(E('div','ex-h',c.example.title),steps);lesson.append(example)}if(c.law)lesson.append(lawBlock(c.law));
  const q=E('div','q');q.append(E('div','q-h','سؤال سريع'));const img=drill(c);if(img)q.append(img);q.append(line('div','q-t',c.q.text));const options=c.q.options.map((x,i)=>rich(button('',()=>answer(c,i)),x));options.forEach(b=>{b.className='opt';q.append(b)});const fb=E('div','fb');fb.setAttribute('aria-live','polite');q.append(fb);
  el.append(top,lesson,q);nodes.set(c.id,{el,lesson,q,options,fb});if(Object.hasOwn(progress.answered,key(c)))paint(c,progress.answered[key(c)],true);wrap.append(el);
 }
 if(!cards.length){wrap.append(E('p','adm-empty','لسه مفيش كروت في المادة دي.'));tab.hidden=true;autoBtn.disabled=true}
 app.replaceChildren(head.header,wrap);refresh();
 const last=progress.last[s.id];const saved=last&&nodes.get(last);if(saved)saved.el.scrollIntoView({block:'start'});else window.scrollTo(0,0);
 observer=new IntersectionObserver(entries=>{const v=entries.filter(x=>x.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top)[0];if(v){progress.last[s.id]=v.target.id;save()}},{rootMargin:'-96px 0px -65% 0px'});for(const v of nodes.values())observer.observe(v.el);
}
function laws(s,d){const wrap=E('main','wrap');const head=heading(d.title||s.title,[link('الكروت','#/'+s.id)]);for(const c of d.cards.filter(x=>x.law)){const a=link('','#/'+s.id,'lrow');a.onclick=()=>{progress.last[s.id]=c.id;save()};a.append(lawBlock(c.law),E('p','lc',c.title));wrap.append(a)}app.replaceChildren(head.header,wrap);window.scrollTo(0,0)}
async function route(){++serial;reset();const request=location.hash;const parts=request.match(/^#\/([a-z0-9-]+)(\/laws)?$/);if(!parts){home();return}const s=catalog.find(x=>x.id===parts[1]);if(!s){home();return}
 try{const d=await load('data/'+s.id+'.json'+(versions[s.id]?'?v='+encodeURIComponent(versions[s.id]):''));if(location.hash!==request)return;parts[2]?laws(s,d):feed(s,d)}catch{if(location.hash===request)app.replaceChildren(E('p','adm-empty','مش قادر أحمّل المادة دلوقتي.'),link('الرجوع للمواد','#/'))}}
(async()=>{try{const v=await load('data/version.json');versions=v.files||{};catalog=(await load('data/subjects.json'+(versions.subjects?'?v='+encodeURIComponent(versions.subjects):''))).filter(x=>slug.test(x.id));addEventListener('hashchange',route);route()}catch{app.replaceChildren(E('p','adm-empty','مش قادر أحمّل المواد دلوقتي.'))}})();
