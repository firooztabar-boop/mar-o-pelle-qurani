/* quran-evaluation.js
 * Hafs an Asim; reference reciter: Mahmoud Khalil Al-Husary (Radio recording).
 * Audio/acoustic providers are injected by the native recitation engine.
 * Unsupported or uncalibrated findings are never presented as certain.
 */
const QURAN_EVALUATION_CONFIG = {
  riwayah: "Hafs an Asim",
  referenceReciter: "Mahmoud Khalil Al-Husary",
  referenceRecording: "Radio recording",
  language: "ar",
  categories: ["tajweed","harakat","hifz","voice","melody","waqf_ibtida"]
};
const TAJWEED_RULES = [
  "makharij","sifat","noon_sakinah_izhar","noon_sakinah_idgham",
  "noon_sakinah_iqlab","noon_sakinah_ikhfa","tanween",
  "meem_sakinah_izhar","meem_sakinah_idgham","meem_sakinah_ikhfa",
  "ghunnah","qalqalah","madd_tabii","madd_muttasil","madd_munfasil",
  "madd_lazim","madd_arid","madd_leen","tafkhim","tarqiq",
  "lam_shamsiyyah","lam_qamariyyah","lam_allah","ra_rules","shaddah",
  "idgham_mithlayn","idgham_mutajanisayn","idgham_mutaqaribayn","waqf","ibtida"
];
function normalizeArabic(text) {
  return String(text || "").normalize("NFC").replace(/\u0640/g,"")
    .replace(/[أإآٱ]/g,"ا").replace(/ى/g,"ي").replace(/ک/g,"ك")
    .replace(/ۀ/g,"ه").replace(/\s+/g," ").trim();
}
function arabicLetters(text) {
  return normalizeArabic(text).replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g,"")
    .replace(/[^\u0621-\u064A]/g,"");
}
function levenshtein(a,b) {
  const row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){let diagonal=row[0];row[0]=i;
    for(let j=1;j<=b.length;j++){const previous=row[j];
      row[j]=Math.min(row[j]+1,row[j-1]+1,diagonal+(a[i-1]===b[j-1]?0:1));diagonal=previous;}}
  return row[b.length];
}
function compareText(reference,recognized) {
  const expected=arabicLetters(reference),actual=arabicLetters(recognized);
  if(!expected||!actual)return {status:"unavailable",score:null,errors:[]};
  const distance=levenshtein(expected,actual);
  return {status:"estimated",score:Math.max(0,1-distance/Math.max(expected.length,actual.length)),errors:distance,expected,actual};
}
function compareHarakat(reference,recognized) {
  const marks=/[\u064B-\u065F\u0670]/g;
  const expected=normalizeArabic(reference).match(marks)||[],actual=normalizeArabic(recognized).match(marks)||[];
  if(!expected.length||!actual.length)return {status:"unavailable",score:null,reason:"متن تشخیص‌داده‌شده اطلاعات کافی درباره حرکات ندارد."};
  const a=expected.join(""),b=actual.join(""),distance=levenshtein(a,b);
  return {status:"estimated",score:Math.max(0,1-distance/Math.max(a.length,b.length))};
}
function assessMemorization(reference,recognized) {
  const expected=arabicLetters(reference),actual=arabicLetters(recognized);
  if(!expected||!actual)return {status:"unavailable",omissions:[],repetitions:[],substitutions:[]};
  return {status:"estimated",characterAccuracy:compareText(reference,recognized).score,
    referenceLength:normalizeArabic(reference).split(/\s+/).length,
    recognizedLength:normalizeArabic(recognized).split(/\s+/).length,
    note:"تشخیص دقیق حذف و تکرار نیازمند هم‌ترازی واژه‌ای و مدل قرآنی است."};
}
function validateProviderResult(result,fields) {
  if(!result||typeof result!=="object")throw new Error("خروجی موتور تحلیل معتبر نیست.");
  for(const field of fields)if(!(field in result))throw new Error("فیلد ضروری موتور تحلیل موجود نیست: "+field);
  return result;
}
async function analyzeRecitation({audio,referenceAyah,recognizedText,tajweedProvider,voiceProvider,melodyProvider,husaryReference}) {
  if(!referenceAyah)throw new Error("متن مرجع آیه مشخص نشده است.");
  const result={
    configuration:QURAN_EVALUATION_CONFIG,
    reference:{ayah:referenceAyah,reciter:QURAN_EVALUATION_CONFIG.referenceReciter,recording:QURAN_EVALUATION_CONFIG.referenceRecording},
    tajweed:{status:"unavailable",rules:TAJWEED_RULES.map(rule=>({rule,status:"not_assessed",error:null,confidence:null}))},
    harakat:compareHarakat(referenceAyah,recognizedText),
    hifz:assessMemorization(referenceAyah,recognizedText),
    voice:{status:"unavailable",measurements:null},
    melody:{status:"unavailable",comparison:null},
    waqfIbtida:{status:"unavailable",findings:[]},warnings:[]
  };
  if(tajweedProvider){
    const t=validateProviderResult(await tajweedProvider.analyze({audio,referenceText:referenceAyah,riwayah:"Hafs an Asim",rules:TAJWEED_RULES}),["rules","calibrated"]);
    if(t.calibrated===true)result.tajweed={status:"assessed",rules:t.rules};
    else{result.tajweed.status="uncalibrated";result.warnings.push("خروجی تجوید کالیبره نشده و برای اعلام خطای قطعی قابل استفاده نیست.");}
  }
  if(voiceProvider)result.voice=validateProviderResult(await voiceProvider.analyze({audio}),["status","measurements"]);
  if(melodyProvider&&husaryReference)result.melody=validateProviderResult(await melodyProvider.compare({audio,referenceAudio:husaryReference,referenceReciter:"Mahmoud Khalil Al-Husary",recording:"Radio recording"}),["status","comparison"]);
  if(!tajweedProvider)result.warnings.push("موتور تخصصی تجوید متصل نیست.");
  if(!voiceProvider)result.warnings.push("تحلیل تخصصی صوت انجام نشده است.");
  if(!melodyProvider||!husaryReference)result.warnings.push("مرجع صوتی حصری یا موتور مقایسه لحن متصل نیست.");
  return result;
}
window.QuranRecitationEvaluator={analyze:analyzeRecitation,normalizeArabic,compareText,compareHarakat,assessMemorization,tajweedRules:TAJWEED_RULES};
