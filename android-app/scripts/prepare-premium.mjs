import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const here = dirname(new URL(import.meta.url).pathname);
const appDir = resolve(here, '..');
const repoDir = resolve(appDir, '..');
const source = resolve(repoDir, 'advanced/advanced.html');
const targetDir = resolve(appDir, 'www/advanced');
const target = resolve(targetDir, 'advanced.html');

let html = await readFile(source, 'utf8');
const oldGuard = 'if(new URLSearchParams(location.search).get("app")!=="android"){location.replace("../index.html");}';
const nativeGuard = 'if(!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform())){location.replace("../index.html");}';
if (!html.includes(oldGuard)) throw new Error('محافظ دسترسی نسخه وب پیدا نشد.');
html = html.replace(oldGuard, nativeGuard);

const gate = String.raw\`
<style>
#premiumGate{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:linear-gradient(145deg,#082f25,#145d47);font-family:inherit;color:#183b30}
#premiumGate[hidden]{display:none}
#premiumGate .pg-card{width:min(540px,100%);max-height:94vh;overflow:auto;background:#fff;border-radius:22px;padding:22px;box-shadow:0 18px 60px #0005}
#premiumGate h1{font-size:22px;margin:0 0 8px;color:#12543f}
#premiumGate p{line-height:1.9;font-size:13px}
#premiumGate .pg-price{font-size:25px;font-weight:900;color:#9a6b13;margin:12px 0}
#premiumGate .pg-cardno{direction:ltr;text-align:center;letter-spacing:1px;font-size:20px;font-weight:900;background:#f5f4ed;border:1px dashed #a78b4a;border-radius:12px;padding:13px}
#premiumGate button{width:100%;min-height:44px;border:0;border-radius:12px;padding:10px;margin-top:8px;font:inherit;font-weight:800;background:#146b50;color:#fff}
#premiumGate button.pg-light{background:#edf5f0;color:#15583f}
#premiumGate input{width:100%;box-sizing:border-box;padding:13px;border:1px solid #b9cfc4;border-radius:10px;font:inherit;direction:ltr;margin-top:8px}
#premiumGate .pg-small{font-size:11px;color:#66766e}
#premiumGate .pg-status{background:#f4f8f5;padding:10px;border-radius:10px;overflow-wrap:anywhere}
</style>
<div id="premiumGate">
 <section class="pg-card" dir="rtl">
  <h1>🏆 فعال‌سازی حالت پیشرفته</h1>
  <p>این بخش فقط در نسخه اندروید ارائه می‌شود. پس از واریز مبلغ و تأیید دستی رسید، کد فعال‌سازی مخصوص همین دستگاه برای شما صادر می‌شود.</p>
  <div class="pg-price">۵۰٬۰۰۰ تومان · پرداخت یک‌باره</div>
  <div class="pg-cardno">6037997564504539</div>
  <p class="pg-small">شماره کارت به نام صاحب حساب را پیش از پرداخت در برنامه بانکی بررسی کنید.</p>
  <button id="pgCopy" class="pg-light">کپی شماره کارت</button>
  <button id="pgReceipt">🖼️ انتخاب تصویر رسید و ارسال به ایتا</button>
  <button id="pgEitaa" class="pg-light">ارسال مشخصات پرداخت در ایتا</button>
  <button id="pgSms1" class="pg-light">ارسال پیامک به ۰۹۳۸۸۵۵۲۷۹۷</button>
  <button id="pgSms2" class="pg-light">ارسال پیامک به ۰۹۱۰۶۱۴۷۴۲۴</button>
  <hr>
  <p><b>کد فعال‌سازی</b> را پس از بررسی رسید از پشتیبانی دریافت و وارد کنید:</p>
  <input id="pgCode" autocomplete="off" placeholder="کد فعال‌سازی دستگاه" aria-label="کد فعال‌سازی">
  <button id="pgActivate">فعال‌سازی دائمی روی این دستگاه</button>
  <p id="pgDevice" class="pg-status pg-small">در حال آماده‌سازی شناسه دستگاه…</p>
  <p id="pgMessage" class="pg-small" role="status" aria-live="polite"></p>
 </section>
</div>
<script>
(async()=>{
 const gate=document.getElementById('premiumGate');
 const message=document.getElementById('pgMessage');
 const deviceBox=document.getElementById('pgDevice');
 const api=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.PremiumAccess;
 if(!api){message.textContent='پل امن اندروید بارگذاری نشد؛ برنامه را دوباره باز کنید.';return;}
 let deviceId='';
 let status;
 try{status=await api.getStatus();deviceId=status.deviceId||'';deviceBox.textContent='شناسه دستگاه: '+deviceId;if(status.active){gate.hidden=true;return;}}
 catch(e){message.textContent='دریافت وضعیت فعال‌سازی ناموفق بود.';return;}
 const messageText=()=> 'درخواست فعال‌سازی حالت پیشرفته بازی مار و پله قرآنی\\nمبلغ: ۵۰٬۰۰۰ تومان\\nشماره کارت: 6037997564504539\\nشناسه دستگاه: '+deviceId+'\\nلطفاً پس از بررسی رسید، کد فعال‌سازی مخصوص این دستگاه را ارسال کنید.';
 document.getElementById('pgCopy').onclick=async()=>{try{await navigator.clipboard.writeText('6037997564504539');message.textContent='شماره کارت کپی شد.';}catch(e){message.textContent='شماره کارت را دستی کپی کنید.';}};
 document.getElementById('pgReceipt').onclick=async()=>{try{await api.chooseReceipt({text:messageText()});}catch(e){message.textContent='انتخاب یا اشتراک‌گذاری رسید انجام نشد.';}};
 document.getElementById('pgEitaa').onclick=async()=>{try{await api.shareEitaaText({text:messageText()});}catch(e){message.textContent='امکان بازکردن اشتراک‌گذاری نیست.';}};
 document.getElementById('pgSms1').onclick=async()=>{try{await api.openSms({number:'09388552797',text:messageText()});}catch(e){message.textContent='برنامه پیامک در دسترس نیست.';}};
 document.getElementById('pgSms2').onclick=async()=>{try{await api.openSms({number:'09106147424',text:messageText()});}catch(e){message.textContent='برنامه پیامک در دسترس نیست.';}};
 document.getElementById('pgActivate').onclick=async()=>{const code=document.getElementById('pgCode').value.trim();if(!code){message.textContent='کد فعال‌سازی را وارد کنید.';return;}try{const result=await api.activate({code});if(result.active){gate.hidden=true;message.textContent='حالت پیشرفته روی این دستگاه فعال شد.';}}catch(e){message.textContent='کد معتبر نیست یا برای دستگاه دیگری صادر شده است.';}};
})();
</script>
\`;
if (!html.includes('</body>')) throw new Error('محل درج درگاه پرداخت پیدا نشد.');
html = html.replace('</body>', gate + '\\n</body>');
await mkdir(targetDir, { recursive: true });
await writeFile(target, html, 'utf8');
console.log('Advanced mode packaged for Android with device-bound premium gate.');
