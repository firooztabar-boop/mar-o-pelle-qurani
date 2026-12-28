(function(){
'use strict';
const API=String(window.MAR_AUTH_API_BASE||'').replace(/\/$/,'');
const KEY='marQuraniAuthTokenV1';
const gate=document.createElement('section');
gate.id='marAuthGate';
gate.setAttribute('role','dialog');
gate.setAttribute('aria-modal','true');
gate.innerHTML='<div class="auth-card"><div class="auth-logo">📖</div><h1>ورود به مار و پله قرآنی</h1><p class="auth-sub">برای نگهداری حساب و پیشرفت بازی، ابتدا وارد شوید یا حساب بسازید.</p><div class="auth-tabs"><button class="auth-tab active" data-tab="login">ورود به حساب</button><button class="auth-tab" data-tab="register">ساخت حساب</button></div><div class="auth-step active" id="authLogin"><label>ایمیل یا شماره موبایل</label><input id="authIdentifier" autocomplete="username" placeholder="ایمیل یا +98912..."><label>رمز امنیتی ۸ رقمی</label><input id="authLoginPin" class="auth-pin" inputmode="numeric" maxlength="8" autocomplete="current-password" placeholder="••••••••"><button class="auth-primary" id="authLoginBtn">ورود به بازی</button></div><div class="auth-step" id="authRegister"><label>نشانی ایمیل</label><input id="authEmail" type="email" autocomplete="email" placeholder="name@example.com"><label>شماره موبایل با کد کشور</label><input id="authPhone" type="tel" autocomplete="tel" placeholder="+98912..."><button class="auth-primary" id="authSendCode">ارسال کد چهاررقمی به هر دو</button></div><div class="auth-step" id="authVerify"><label>کد چهاررقمی ارسال‌شده به ایمیل و موبایل</label><input id="authOtp" class="auth-code" inputmode="numeric" maxlength="4" autocomplete="one-time-code" placeholder="••••"><button class="auth-primary" id="authVerifyBtn">تأیید کد</button></div><div class="auth-step" id="authSetPin"><label>رمز امنیتی ۸ رقمی حساب</label><input id="authNewPin" class="auth-pin" inputmode="numeric" maxlength="8" autocomplete="new-password" placeholder="••••••••"><label>تکرار رمز امنیتی</label><input id="authConfirmPin" class="auth-pin" inputmode="numeric" maxlength="8" autocomplete="new-password" placeholder="••••••••"><button class="auth-primary" id="authCreateAccount">ثبت حساب و ورود به بازی</button></div><div class="auth-message" id="authMessage" aria-live="polite"></div><p class="auth-hint">کد چهاررقمی فقط برای تأیید اولیه است. رمز هشت‌رقمی را برای ورودهای بعدی نزد خود نگه دارید.</p></div>';
document.addEventListener('DOMContentLoaded',async function(){
 document.body.appendChild(gate);
 if(!API) message('اتصال سرور هنوز تنظیم نشده است؛ ورود تا زمان راه‌اندازی سرور امکان‌پذیر نیست.');
 const $=id=>document.getElementById(id);
 let challengeId='',verificationToken='';
 function message(t,good){$('authMessage').textContent=t||'';$('authMessage').style.color=good?'#168765':'#a33';}
 function step(id){document.querySelectorAll('#marAuthGate .auth-step').forEach(x=>x.classList.remove('active'));$(id).classList.add('active');}
 function busy(btn,on,label){btn.disabled=on;btn.textContent=on?'لطفاً صبر کنید…':label;}
 async function request(path,data,token){
  if(!API)throw new Error('سرور ورود هنوز به APK متصل نشده است. ابتدا سرویس احراز هویت باید مستقر و نشانی آن تنظیم شود.');
  const res=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
  const result=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(result.error||'ارتباط با سرور برقرار نشد.');
  return result;
 }
 function enter(token){localStorage.setItem(KEY,token);gate.remove();}
 const saved=localStorage.getItem(KEY);
 if(saved){
  try{const r=await fetch(API+'/auth/me',{headers:{Authorization:'Bearer '+saved}});if(r.ok){gate.remove();return;}localStorage.removeItem(KEY);}
  catch{message('برای بررسی حساب به اینترنت و اتصال سرور نیاز است.');}
 }
 document.querySelectorAll('#marAuthGate .auth-tab').forEach(tab=>tab.addEventListener('click',()=>{
  document.querySelectorAll('#marAuthGate .auth-tab').forEach(x=>x.classList.toggle('active',x===tab));
  step(tab.dataset.tab==='login'?'authLogin':'authRegister');message('');
 }));
 $('authLoginBtn').addEventListener('click',async()=>{
  const btn=$('authLoginBtn');busy(btn,true,'ورود به بازی');
  try{const r=await request('/auth/login',{identifier:$('authIdentifier').value.trim(),pin:$('authLoginPin').value});enter(r.token);}
  catch(e){message(e.message);}finally{busy(btn,false,'ورود به بازی');}
 });
 $('authSendCode').addEventListener('click',async()=>{
  const btn=$('authSendCode');busy(btn,true,'ارسال کد چهاررقمی به هر دو');
  try{const r=await request('/auth/register/request-code',{email:$('authEmail').value.trim(),phone:$('authPhone').value.trim()});challengeId=r.challengeId;step('authVerify');message('کد یکسان به ایمیل و شماره موبایل ارسال شد.',true);}
  catch(e){message(e.message);}finally{busy(btn,false,'ارسال کد چهاررقمی به هر دو');}
 });
 $('authVerifyBtn').addEventListener('click',async()=>{
  const btn=$('authVerifyBtn');busy(btn,true,'تأیید کد');
  try{const r=await request('/auth/register/verify-code',{challengeId,code:$('authOtp').value.trim()});verificationToken=r.verificationToken;step('authSetPin');message('کد تأیید شد؛ اکنون رمز هشت‌رقمی تعیین کنید.',true);}
  catch(e){message(e.message);}finally{busy(btn,false,'تأیید کد');}
 });
 $('authCreateAccount').addEventListener('click',async()=>{
  const pin=$('authNewPin').value,confirm=$('authConfirmPin').value,btn=$('authCreateAccount');
  if(!/^\d{8}$/.test(pin)){message('رمز باید دقیقاً ۸ رقم باشد.');return;}
  if(pin!==confirm){message('دو رمز واردشده یکسان نیستند.');return;}
  busy(btn,true,'ثبت حساب و ورود به بازی');
  try{const r=await request('/auth/register/set-pin',{verificationToken,pin});enter(r.token);}
  catch(e){message(e.message);}finally{busy(btn,false,'ثبت حساب و ورود به بازی');}
 });
});
})();