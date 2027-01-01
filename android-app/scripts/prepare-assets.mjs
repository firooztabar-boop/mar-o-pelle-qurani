import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const here = dirname(new URL(import.meta.url).pathname);
const appDir = resolve(here, '..');
const repoDir = resolve(appDir, '..');
const wwwDir = resolve(appDir, 'www');

const [arabicResponse, persianResponse] = await Promise.all([
  fetch('https://quran-json.risanb.com/text/uthmani/quran.json'),
  fetch('https://quran-json.risanb.com/translations/fa-ih/quran.json')
]);

if (!arabicResponse.ok || !persianResponse.ok) {
  throw new Error(`دریافت داده‌های قرآن ناموفق بود: Arabic=${arabicResponse.status}, Persian=${persianResponse.status}`);
}

const [arabic, persian] = await Promise.all([
  arabicResponse.json(),
  persianResponse.json()
]);

if (!Array.isArray(arabic) || !Array.isArray(persian) || arabic.length !== 114 || persian.length !== 114) {
  throw new Error('داده‌ها باید دقیقاً شامل ۱۱۴ سوره باشند.');
}

const bundled = {};
let totalVerses = 0;
for (let i = 0; i < 114; i++) {
  const a = arabic[i];
  const p = persian[i];
  if (a.id !== i + 1 || p.id !== i + 1 || !Array.isArray(a.verses) || !Array.isArray(p.verses) || a.verses.length !== p.verses.length) {
    throw new Error(`ساختار سوره شماره ${i + 1} معتبر نیست.`);
  }
  const verses = a.verses.map((verse, index) => {
    const translation = p.verses[index];
    if (verse.id !== translation.id || !verse.text || !translation.translation) {
      throw new Error(`آیه ${i + 1}:${index + 1} ناقص یا ناهماهنگ است.`);
    }
    return { id: verse.id, ar: verse.text, fa: translation.translation };
  });
  bundled[a.id] = verses;
  totalVerses += verses.length;
}
if (totalVerses !== 6236) throw new Error(`تعداد آیات غیرمنتظره است: ${totalVerses}`);

await mkdir(wwwDir, { recursive: true });
await copyFile(resolve(repoDir, 'hero.png'), resolve(wwwDir, 'hero.png'));
const originalHtml = await readFile(resolve(repoDir, 'index.html'), 'utf8');
let html = originalHtml;

// Remove the old Porsline gate from the Android package only.
const surveyCssStart = html.indexOf('\n#surveyWelcome{');
if (surveyCssStart >= 0) {
  const surveyCssEnd = html.indexOf('\n</style>', surveyCssStart);
  if (surveyCssEnd < 0) throw new Error('پایان سبک پرسش‌نامه پیدا نشد.');
  html = html.slice(0, surveyCssStart) + html.slice(surveyCssEnd);
}
const surveyDialogStart = html.indexOf('\n<div id="surveyWelcome"');
const appHeaderStart = html.indexOf('\n<header class="appbar">', surveyDialogStart);
if (surveyDialogStart >= 0) {
  if (appHeaderStart < 0) throw new Error('محل حذف پرسش‌نامه پیدا نشد.');
  html = html.slice(0, surveyDialogStart) + html.slice(appHeaderStart);
}
html = html.replace("document.getElementById('enterGameAfterSurvey')?.addEventListener('click',()=>{document.getElementById('surveyWelcome')?.remove();});\n", '');
if (html.includes('survey.porsline.ir') || html.includes('surveyWelcome')) {
  throw new Error('بخشی از پرسش‌نامه هنوز در نسخه APK باقی مانده است.');
}

const marker = 'async function requestSurahPayload(num){\n const errors=[];';
const replacement = `async function requestSurahPayload(num){\n const bundledVerses = window.OFFLINE_QURAN_DATA && window.OFFLINE_QURAN_DATA[num];\n if(Array.isArray(bundledVerses) && bundledVerses.length){\n  return {result:bundledVerses.map(v=>({arabic_text:v.ar,translation:v.fa})),_translationSource:'متن عربی: Tanzil؛ ترجمه فارسی: مرکز ترجمه رواد / QuranEnc'};\n }\n const errors=[];`;
if (!html.includes(marker)) throw new Error('محل درج داده آفلاین در index.html پیدا نشد.');
html = html.replace(marker, replacement);

const offlineGuard = "if(!navigator.onLine)throw new Error('برای دریافت آیات این سوره، اتصال اینترنت لازم است. پس از دریافت، سوره در دستگاه ذخیره می‌شود.');";
const offlineGuardReplacement = "if(!navigator.onLine && !(window.OFFLINE_QURAN_DATA && window.OFFLINE_QURAN_DATA[surah.num]))throw new Error('برای دریافت آیات این سوره، اتصال اینترنت لازم است.');";
if (!html.includes(offlineGuard)) throw new Error('شرط اتصال اینترنت در index.html پیدا نشد.');
html = html.replace(offlineGuard, offlineGuardReplacement);

const scriptTag = '<script src="./quran-offline.js"></script>\n';
if (!html.includes(scriptTag)) html = html.replace('</head>', scriptTag + '</head>');
if (!html.includes('Tanzil Project') && !html.includes('quran-offline-sources')) {
  html = html.replace('</body>', `<footer id="quran-offline-sources" dir="rtl" style="padding:12px 16px;text-align:center;font-size:11px;color:#668078">متن عربی قرآن: پروژهٔ تنزیل (Tanzil Project)، با حفظ متن اصلی؛ <a href="https://tanzil.net" target="_blank" rel="noopener">tanzil.net</a>. ترجمهٔ فارسی: مرکز ترجمهٔ رواد، نسخهٔ ۱.۱.۳؛ منبع بازنشر: <a href="https://quranenc.com" target="_blank" rel="noopener">QuranEnc.com</a>.</footer>\n</body>`);
}

const nativeEntryScript = '(()=>{const isAndroidApp=new URLSearchParams(location.search).get("app")==="android";const entry=document.getElementById("advancedModeEntry");if(entry&&isAndroidApp)entry.style.display="block";})();';
const nativeEntryReplacement = '(()=>{const isAndroidApp=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform());const entry=document.getElementById("advancedModeEntry");if(entry&&isAndroidApp)entry.style.display="block";})();';
if (!html.includes(nativeEntryScript)) throw new Error('نشانگر نمایش حالت پیشرفته پیدا نشد.');
html = html.replace(nativeEntryScript, nativeEntryReplacement);

const tilawahDir = resolve(appDir, 'tilawah');
const [tilawahCss, tilawahJs, quranEvaluationJs] = await Promise.all([
  readFile(resolve(tilawahDir, 'tilawah-review.css'), 'utf8'),
  readFile(resolve(tilawahDir, 'tilawah-review.js'), 'utf8'),
  readFile(resolve(tilawahDir, 'quran-evaluation.js'), 'utf8')
]);
html = html.replace('</head>', '<link rel="stylesheet" href="./tilawah-review.css">\n</head>');
html = html.replace('</body>', '<script src="./quran-evaluation.js"></script>\n<script src="./tilawah-review.js"></script>\n</body>');
await writeFile(resolve(wwwDir, 'tilawah-review.css'), tilawahCss, 'utf8');
await writeFile(resolve(wwwDir, 'tilawah-review.js'), tilawahJs, 'utf8');
await writeFile(resolve(wwwDir, 'quran-evaluation.js'), quranEvaluationJs, 'utf8');
await writeFile(resolve(wwwDir, 'index.html'), html, 'utf8');
await writeFile(resolve(wwwDir, 'quran-offline.js'), 'window.OFFLINE_QURAN_DATA=' + JSON.stringify(bundled) + ';\n', 'utf8');

console.log(`آماده شد: ۱۱۴ سوره و ${totalVerses} آیه در دادهٔ آفلاین.`);
