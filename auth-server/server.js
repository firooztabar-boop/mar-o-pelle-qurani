import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import Database from 'better-sqlite3';
import nodemailer from 'nodemailer';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';

const smsProvider = String(process.env.SMS_PROVIDER || 'twilio').toLowerCase();
const required = ['JWT_SECRET','OTP_PEPPER','SMTP_HOST','SMTP_USER','SMTP_PASS','EMAIL_FROM', ...(smsProvider === 'kavenegar' ? ['KAVENEGAR_API_KEY','KAVENEGAR_TEMPLATE'] : ['TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_FROM_NUMBER'])];
const missing = required.filter(k => !process.env[k]);
const app = express();
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '12kb' }));
app.use((req,res,next) => {
  const origin=req.headers.origin;
  const allowed=(process.env.APP_ORIGIN || 'capacitor://localhost').split(',').map(x=>x.trim());
  if(origin && allowed.includes(origin)){
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Vary','Origin');
    res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
  }
  if(req.method==='OPTIONS') return res.sendStatus(204);
  next();
});
const db=new Database(process.env.DATABASE_PATH || './auth.sqlite');
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,email TEXT NOT NULL UNIQUE,phone TEXT NOT NULL UNIQUE,pin_hash TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS challenges(id TEXT PRIMARY KEY,email TEXT NOT NULL,phone TEXT NOT NULL,code_hash TEXT NOT NULL,purpose TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,verified_at INTEGER);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL,expires_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES users(id));
`);
const now=()=>Date.now();
const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
const otpHash=(id,code)=>crypto.createHmac('sha256',process.env.OTP_PEPPER || 'unset').update(id+':'+code).digest('hex');
const safeEqual=(a,b)=>crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const emailNorm=v=>String(v||'').trim().toLowerCase();
const phoneNorm=v=>String(v||'').replace(/[\s()-]/g,'');
const validEmail=v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)&&v.length<=254;
const validPhone=v=>/^\+[1-9]\d{7,14}$/.test(v);
const mailer=()=>nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:String(process.env.SMTP_SECURE).toLowerCase()==='true',auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}});
const sendEmail=(email,code)=>mailer().sendMail({from:process.env.EMAIL_FROM,to:email,subject:'کد ورود بازی مار و پله قرآنی',text:'کد تأیید شما: '+code+'\nاین کد تا ۵ دقیقه معتبر است.',html:'<div dir="rtl" style="font-family:tahoma"><h2>مار و پله قرآنی</h2><p>کد تأیید شما:</p><strong style="font-size:30px;letter-spacing:8px">'+code+'</strong><p>این کد تا ۵ دقیقه معتبر است.</p></div>'});
const sendSms=async(phone,code)=>{
  if(smsProvider==='kavenegar'){
    const receptor=phone.startsWith('+98')?'0'+phone.slice(3):phone;
    const params=new URLSearchParams({receptor,token:code,template:process.env.KAVENEGAR_TEMPLATE,type:'sms'});
    const url='https://api.kavenegar.com/v1/'+encodeURIComponent(process.env.KAVENEGAR_API_KEY)+'/verify/lookup.json?'+params.toString();
    const response=await fetch(url);
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data?.return?.status!==200) throw new Error('Kavenegar SMS delivery failed');
    return;
  }
  const sid=process.env.TWILIO_ACCOUNT_SID;
  const url='https://api.twilio.com/2010-04-01/Accounts/'+sid+'/Messages.json';
  const body=new URLSearchParams({To:phone,From:process.env.TWILIO_FROM_NUMBER,Body:'کد تأیید مار و پله قرآنی: '+code+' (اعتبار ۵ دقیقه)'});
  const auth=Buffer.from(sid+':'+process.env.TWILIO_AUTH_TOKEN).toString('base64');
  const response=await fetch(url,{method:'POST',headers:{Authorization:'Basic '+auth,'Content-Type':'application/x-www-form-urlencoded'},body});
  if(!response.ok) throw new Error('SMS delivery failed');
};
const sendLimiter=rateLimit({windowMs:3600000,limit:3,standardHeaders:true,legacyHeaders:false});
const authLimiter=rateLimit({windowMs:900000,limit:10,standardHeaders:true,legacyHeaders:false});
app.get('/health',(_req,res)=>res.json({ok:true,configured:missing.length===0}));
app.get('/health/config',(_req,res)=>res.status(missing.length?503:200).json({ready:missing.length===0,missing:missing.map(k=>k.replace(/PASS|TOKEN|SECRET/g,'credential'))}));
app.post('/auth/register/request-code',sendLimiter,async(req,res)=>{
 try{
  if(missing.length) return res.status(503).json({error:'سرویس ارسال ایمیل و پیامک هنوز پیکربندی نشده است.'});
  const email=emailNorm(req.body.email),phone=phoneNorm(req.body.phone);
  if(!validEmail(email)||!validPhone(phone)) return res.status(400).json({error:'ایمیل یا شماره موبایل معتبر نیست. شماره را با کد کشور وارد کنید؛ مانند +98912…'});
  if(db.prepare('SELECT id FROM users WHERE email=? OR phone=?').get(email,phone)) return res.status(409).json({error:'این ایمیل یا شماره قبلاً ثبت شده است؛ از بخش ورود استفاده کنید.'});
  const id=crypto.randomUUID(),code=String(crypto.randomInt(0,10000)).padStart(4,'0');
  const expires=now()+Number(process.env.OTP_TTL_MINUTES||5)*60000;
  db.prepare('INSERT INTO challenges(id,email,phone,code_hash,purpose,expires_at) VALUES(?,?,?,?,?,?)').run(id,email,phone,otpHash(id,code),'register',expires);
  const results=await Promise.allSettled([sendEmail(email,code),sendSms(phone,code)]);
  if(results.some(x=>x.status==='rejected')){db.prepare('DELETE FROM challenges WHERE id=?').run(id);return res.status(502).json({error:'ارسال کد به هر دو مقصد موفق نبود. تنظیمات ایمیل یا پیامک را بررسی کنید.'});}
  res.json({challengeId:id,expiresIn:Number(process.env.OTP_TTL_MINUTES||5)*60});
 }catch{res.status(500).json({error:'درخواست ارسال کد انجام نشد.'});}
});
app.post('/auth/register/verify-code',authLimiter,(req,res)=>{
 const {challengeId,code}=req.body||{};
 if(typeof challengeId!=='string'||!/^\d{4}$/.test(String(code||''))) return res.status(400).json({error:'کد چهاررقمی را درست وارد کنید.'});
 const row=db.prepare('SELECT * FROM challenges WHERE id=? AND purpose=?').get(challengeId,'register');
 if(!row||row.expires_at<now()||row.verified_at||row.attempts>=5) return res.status(400).json({error:'کد منقضی شده یا معتبر نیست. دوباره کد بگیرید.'});
 const candidate=otpHash(challengeId,String(code));
 if(!safeEqual(row.code_hash,candidate)){db.prepare('UPDATE challenges SET attempts=attempts+1 WHERE id=?').run(challengeId);return res.status(400).json({error:'کد واردشده صحیح نیست.'});}
 db.prepare('UPDATE challenges SET verified_at=? WHERE id=?').run(now(),challengeId);
 const proof=jwt.sign({challengeId,purpose:'register'},process.env.JWT_SECRET,{expiresIn:'10m'});
 res.json({verificationToken:proof});
});
app.post('/auth/register/set-pin',authLimiter,async(req,res)=>{
 try{
  const {verificationToken,pin}=req.body||{};
  if(!/^\d{8}$/.test(String(pin||''))) return res.status(400).json({error:'رمز امنیتی باید دقیقاً ۸ رقم باشد.'});
  const proof=jwt.verify(String(verificationToken||''),process.env.JWT_SECRET);
  if(proof.purpose!=='register') return res.status(400).json({error:'درخواست ثبت‌نام معتبر نیست.'});
  const challenge=db.prepare('SELECT * FROM challenges WHERE id=? AND purpose=?').get(proof.challengeId,'register');
  if(!challenge||!challenge.verified_at||challenge.expires_at<now()) return res.status(400).json({error:'مهلت ثبت‌نام تمام شده است؛ دوباره کد تأیید بگیرید.'});
  const pinHash=await bcrypt.hash(String(pin),12);
  const info=db.prepare('INSERT INTO users(email,phone,pin_hash,created_at) VALUES(?,?,?,?)').run(challenge.email,challenge.phone,pinHash,now());
  db.prepare('DELETE FROM challenges WHERE id=?').run(challenge.id);
  const token=crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(sha(token),info.lastInsertRowid,now()+30*86400000);
  res.json({token,expiresIn:30*86400});
 }catch(e){if(e&&e.code==='SQLITE_CONSTRAINT_UNIQUE')return res.status(409).json({error:'این ایمیل یا شماره قبلاً ثبت شده است.'});res.status(400).json({error:'ثبت رمز امنیتی انجام نشد؛ دوباره تلاش کنید.'});}
});
app.post('/auth/login',authLimiter,async(req,res)=>{
 const identifier=String(req.body.identifier||'').trim().toLowerCase(),pin=String(req.body.pin||'');
 if(!/^\d{8}$/.test(pin)) return res.status(400).json({error:'رمز ورود باید ۸ رقمی باشد.'});
 const user=db.prepare('SELECT * FROM users WHERE email=? OR phone=?').get(identifier,identifier);
 if(!user||!(await bcrypt.compare(pin,user.pin_hash))) return res.status(401).json({error:'اطلاعات ورود صحیح نیست.'});
 const token=crypto.randomBytes(32).toString('base64url');
 db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(sha(token),user.id,now()+30*86400000);
 res.json({token,expiresIn:30*86400});
});
const requireSession=(req,res,next)=>{
 const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
 if(!token)return res.status(401).json({error:'ابتدا وارد حساب شوید.'});
 const row=db.prepare('SELECT users.id,users.email,users.phone,sessions.expires_at FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=?').get(sha(token));
 if(!row||row.expires_at<now())return res.status(401).json({error:'نشست ورود منقضی شده است.'});
 req.user=row;req.token=token;next();
};
app.get('/auth/me',requireSession,(req,res)=>res.json({user:{email:req.user.email,phone:req.user.phone}}));
app.post('/auth/logout',requireSession,(req,res)=>{db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(req.token));res.json({ok:true});});
const port=Number(process.env.PORT||10000);
app.listen(port,'0.0.0.0',()=>console.log('Auth API listening on '+port+'; delivery configured: '+(missing.length===0)));
