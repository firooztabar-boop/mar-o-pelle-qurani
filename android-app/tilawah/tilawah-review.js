(()=>{
'use strict';
const categories=[
 {id:'tajwid',name:'تجوید و مخارج',detail:'مد، غنه، قلقله، تفخیم و خطاهای حروف'},
 {id:'harakat',name:'اعراب و ادای کلمات',detail:'حرکات، شَدّه و کشش واکه‌ها'},
 {id:'hifz',name:'حُسن حفظ',detail:'حذف، اضافه، جابه‌جایی و اشتباه کلمات'},
 {id:'voice',name:'صوت و وضوح دریافت',detail:'فقط اطمینان دریافت و ردیابی صدا؛ نه زیبایی صوت'},
 {id:'lahn',name:'لحن، وقف و ابتدا',detail:'برای داوری معتبر، بررسی استاد لازم است'}
];
let plugin=null,listener=null,initPromise=null,active=false,onUpdate=()=>{},metrics=null,lastWord=null,lastTime=null,transitions=0,longPauses=0;
const el=id=>document.getElementById(id);
function reset(){
 metrics={words:new Set(),tajwid:new Set(),harakat:new Set(),hifz:new Set(),confidence:[],uncertain:0,current:'در انتظار آغاز قرائت'};
 lastWord=null;lastTime=null;transitions=0;longPauses=0;render();
}
function score(count){return Math.max(0,Math.round(100-(count/Math.max(1,metrics.words.size))*100));}
function values(){
 const enough=metrics.words.size>=3;
 const voice=metrics.confidence.length?Math.round(metrics.confidence.reduce((a,b)=>a+b,0)/metrics.confidence.length*100):null;
 const lah=null;
 return {
  tajwid:enough?score(metrics.tajwid.size):null,
  harakat:enough?score(metrics.harakat.size):null,
  hifz:enough?score(metrics.hifz.size):null,
  voice:voice===null?null:voice,
  lahn:lah
 };
}
function render(){
 if(!metrics)return;
 const v=values();
 for(const c of categories){
  const n=v[c.id==='lahn'?'lahn':c.id];
  const value=el('trScore-'+c.id),bar=el('trBar-'+c.id),meta=el('trMeta-'+c.id);
  if(value)value.textContent=c.id==='lahn'?'بررسی استاد':(n===null?'در حال سنجش':n+'٪');
  if(bar)bar.style.width=(n===null?0:n)+'%';
  if(meta)meta.textContent=c.detail;
 }
 const current=el('trCurrent');if(current)current.textContent=metrics.current;
 const progress=el('trProgress');if(progress)progress.textContent='کلمات ردیابی‌شده: '+metrics.words.size+'  •  موارد نامطمئن: '+metrics.uncertain;
 const note=el('trScoreNote');if(note)note.textContent=metrics.words.size<3?'با شناسایی دست‌کم ۳ کلمه، درصدهای اولیه نمایش داده می‌شوند.': 'درصدها برآورد ماشینی از داده‌های همین تلاوت‌اند؛ موارد نامطمئن برای بررسی استاد نگه داشته می‌شوند.';
 onUpdate({scores:v,words:metrics.words.size,current:metrics.current,uncertain:metrics.uncertain});
}
function handleEvent(raw){
 let e=raw;
 if(e&&e.event)e=e.event;
 if(typeof e==='string'){try{e=JSON.parse(e)}catch(_){return}}
 if(!e||!metrics)return;
 if(e.type==='position'){
  if(e.state==='locked'&&Array.isArray(e.observed)&&e.observed[0]){
   const p=e.observed[0],w=p.word||{},key=[w.surah,w.ayah,w.word].join(':');
   if(w.surah&&w.ayah&&w.word){
    metrics.words.add(key);
    metrics.current='سوره '+w.surah+'، آیه '+w.ayah+'، کلمه '+w.word;
    const conf=Number(p.confidence);if(Number.isFinite(conf))metrics.confidence.push(Math.max(0,Math.min(1,conf)));
    const t=Number(e.timeMs);
    if(lastWord!==key&&lastWord!==null&&Number.isFinite(t)&&Number.isFinite(lastTime)){
      transitions++;if(t-lastTime>3500)longPauses++;
    }
    if(lastWord!==key){lastWord=key;lastTime=t;}
   }
  } else if(e.state==='lost') metrics.current='ردیابی تلاوت موقتاً از دست رفت؛ واضح‌تر بخوانید.';
  render();
 }
 if(e.type==='checker'){
  if(e.state==='uncertain'){metrics.uncertain++;render();return;}
  if(e.state!=='confirmed')return;
  const cls=String(e.errorClass||''),loc=e.location||{},key=[loc.surah,loc.ayah,loc.word].join(':')||String(e.id);
  if(['tafkheem','ghunna','qalqalah','madd_natural'].includes(cls)||cls.startsWith('consonant_'))metrics.tajwid.add(key);
  if(['short_vowel','long_vowel','vowel_length','missing_shadda'].includes(cls))metrics.harakat.add(key);
  if(['wrong_word','omitted_word','added_word','skipped_passage'].includes(cls))metrics.hifz.add(String(e.id||key));
  render();
 }
}
async function start(surah,ayah,status){
 if(active)await stop();
 plugin=window.Capacitor?.Plugins?.TilawaVoice||window.Capacitor?.registerPlugin?.('TilawaVoice');
 if(!plugin){if(status)status('موتور ارزیابی آفلاین فقط در نسخه APK فعال است.');return false;}
 reset();onUpdate=typeof status==='function'?status:()=>{};
  const board=el('tilawaScoreBoard');if(board)board.classList.remove('hidden');
 try{
  if(!initPromise)initPromise=plugin.initialize().catch(e=>{initPromise=null;throw e});
  onUpdate({loading:true,message:'در حال آماده‌سازی مدل ارزیابی آفلاین…'});
  await initPromise;
  if(!listener&&plugin.addListener)listener=await plugin.addListener('tilawaEvent',payload=>handleEvent(payload));
  await plugin.startListening({surah:Number(surah),ayah:Number(ayah)});
  active=true;onUpdate({ready:true,message:'میکروفون فعال است؛ هم‌زمان با خواندن آیه، ارزیابی انجام می‌شود.'});return true;
 }catch(error){const board=el('tilawaScoreBoard');if(board)board.classList.add('hidden');onUpdate({error:true,message:error?.message||'راه‌اندازی ارزیابی ناموفق بود.'});return false;}
}
async function stop(){
 if(!plugin||!active)return;
 try{await plugin.stopListening();}catch(e){onUpdate({error:true,message:e?.message||'پایان ارزیابی با خطا روبه‌رو شد.'});}
 active=false;render();
}
function renderScoreboard(){
 const host=el('tilawaScoreBoard');if(!host||host.dataset.ready)return;
 host.dataset.ready='1';host.classList.add('hidden');
 host.innerHTML='<div class="tr-score-head"><b>📊 ارزیابی زندهٔ تلاوت</b><span id="trProgress">در انتظار آغاز</span></div><div class="tr-current" id="trCurrent">هنوز قرائت آغاز نشده است.</div><div class="tr-score-grid">'+categories.map(c=>'<div class="tr-score-card"><div class="tr-score-title"><b>'+c.name+'</b><strong id="trScore-'+c.id+'">در حال سنجش</strong></div><div class="tr-score-track"><i id="trBar-'+c.id+'"></i></div><small id="trMeta-'+c.id+'">'+c.detail+'</small></div>').join('')+'</div><p class="tr-score-note" id="trScoreNote">ارزیابی با شروع قرائت آغاز می‌شود.</p>';
}
window.TilawaGameReview={start,stop,reset,renderScoreboard,get active(){return active;}};
document.addEventListener('DOMContentLoaded',renderScoreboard);
})();