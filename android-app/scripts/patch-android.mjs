import { mkdir, readFile, writeFile, unlink, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const appDir = resolve(dirname(new URL(import.meta.url).pathname), '..');
const androidDir = resolve(appDir, 'android');
const appModule = resolve(androidDir, 'app');
const read = p => readFile(p, 'utf8');
const write = (p, s) => writeFile(p, s, 'utf8');

let rootGradle = await read(resolve(androidDir, 'build.gradle'));
rootGradle = rootGradle.replace("classpath 'com.android.tools.build:gradle:8.2.1'", "classpath 'com.android.tools.build:gradle:8.13.2'");
if (!rootGradle.includes('kotlin-gradle-plugin')) {
  rootGradle = rootGradle.replace("classpath 'com.google.gms:google-services:4.4.0'", "classpath 'com.google.gms:google-services:4.4.0'\n        classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.20'");
}
await write(resolve(androidDir, 'build.gradle'), rootGradle);

const wrapperPath = resolve(androidDir, 'gradle/wrapper/gradle-wrapper.properties');
let wrapper = await read(wrapperPath);
wrapper = wrapper.replace(/gradle-[0-9.]+-(?:bin|all)\.zip/, 'gradle-8.13-all.zip');
await write(wrapperPath, wrapper);

const appGradlePath = resolve(appModule, 'build.gradle');
let appGradle = await read(appGradlePath);
appGradle = appGradle.replace('namespace "com.getcapacitor.myapp"', 'namespace "com.maropelle.qurani"').replace('applicationId "com.getcapacitor.app"', 'applicationId "com.maropelle.qurani"');
appGradle = appGradle.replace('compileSdk rootProject.ext.compileSdkVersion', 'compileSdk 36').replace('minSdkVersion rootProject.ext.minSdkVersion', 'minSdkVersion 24');
// Keep only the 64-bit ARM native libraries used by modern Android phones to reduce APK size.
if (!appGradle.includes("abiFilters 'arm64-v8a'")) {
  appGradle = appGradle.replace('defaultConfig {', "defaultConfig {\n        ndk { abiFilters 'arm64-v8a' }");
}
if (!appGradle.includes("apply plugin: 'kotlin-android'")) {
  appGradle = appGradle.replace("apply plugin: 'com.android.application'", "apply plugin: 'com.android.application'\napply plugin: 'kotlin-android'");
}
if (!appGradle.includes('dev.tilawa:tilawa-android')) {
  appGradle = appGradle.replace("implementation project(':capacitor-cordova-android-plugins')", "implementation project(':capacitor-cordova-android-plugins')\n    implementation 'dev.tilawa:tilawa-android:2.5.1'");
}
if (!appGradle.includes('kotlinOptions')) {
  appGradle += "\n\ntasks.withType(org.jetbrains.kotlin.gradle.tasks.KotlinCompile).configureEach {\n    kotlinOptions.jvmTarget = '17'\n}\n";
}
await write(appGradlePath, appGradle);

const manifestPath = resolve(appModule, 'src/main/AndroidManifest.xml');
let manifest = await read(manifestPath);
// The APK loads the Porsline questionnaire over HTTPS at launch.
for (const permission of ['android.permission.INTERNET', 'android.permission.RECORD_AUDIO']) {
  if (!manifest.includes(permission)) {
    manifest = manifest.replace('<application', `<uses-permission android:name="${permission}" />\n    <application`);
  }
}
await write(manifestPath, manifest);

async function removeMainActivities(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) await removeMainActivities(path);
    else if (/^MainActivity\.(java|kt)$/.test(entry.name)) await unlink(path);
  }
}
await removeMainActivities(resolve(appModule, 'src/main/java'));
const kotlinDir = resolve(appModule, 'src/main/java/com/maropelle/qurani');
await mkdir(kotlinDir, { recursive: true });

await write(resolve(kotlinDir, 'MainActivity.kt'), `package com.maropelle.qurani

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(TilawaVoicePlugin::class.java)
        registerPlugin(PremiumAccessPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
`);

await write(resolve(kotlinDir, 'TilawaVoicePlugin.kt'), `package com.maropelle.qurani

import android.Manifest
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import dev.tilawa.Passage
import dev.tilawa.SessionPolicy
import dev.tilawa.Tilawa
import dev.tilawa.TilawaEvent
import dev.tilawa.TilawaOptions
import dev.tilawa.TilawaSession
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

@CapacitorPlugin(
    name = "TilawaVoice",
    permissions = [Permission(alias = "microphone", strings = [Manifest.permission.RECORD_AUDIO])]
)
class TilawaVoicePlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var engine: Tilawa? = null
    private var activeSession: TilawaSession? = null
    private var eventJob: Job? = null
    private var microphone: dev.tilawa.Microphone? = null

    @PluginMethod
    fun initialize(call: PluginCall) {
        engine?.let {
            call.resolve(JSObject().put("model", it.model.id).put("ready", true))
            return
        }
        scope.launch {
            try {
                val loaded = Tilawa.create(
                    getContext(),
                    TilawaOptions(
                        tier = "lite",
                        telemetry = false,
                        onProgress = { progress ->
                            getActivity().runOnUiThread {
                                notifyListeners(
                                    "downloadProgress",
                                    JSObject()
                                        .put("key", progress.key)
                                        .put("loaded", progress.loaded)
                                        .put("total", progress.total)
                                    )
                            }
                        }
                    )
                )
                engine = loaded
                call.resolve(JSObject().put("model", loaded.model.id).put("ready", true))
            } catch (error: Exception) {
                call.reject("بارگذاری مدل آفلاین ناموفق بود: \${error.message ?: "خطای نامشخص"}")
            }
        }
    }

    @PluginMethod
    fun startListening(call: PluginCall) {
        requestPermissionForAlias("microphone", call, "startWithMicrophonePermission")
    }

    @PermissionCallback
    private fun startWithMicrophonePermission(call: PluginCall) {
        scope.launch {
            try {
                val loaded = engine ?: throw IllegalStateException("ابتدا مدل گفتار را آماده کنید.")
                val surah = call.getInt("surah") ?: throw IllegalArgumentException("شماره سوره دریافت نشد.")
                val ayah = call.getInt("ayah") ?: throw IllegalArgumentException("شماره آیه دریافت نشد.")
                val session = loaded.startMemorization(
                    Passage(surah, ayah, ayah),
                    SessionPolicy(pronunciation = SessionPolicy.Pronunciation.All)
                )
                activeSession = session
                eventJob = scope.launch(Dispatchers.IO) {
                    session.events.collect { event ->
                        val payload = JSObject().put("event", JSONObject(event.json))
                        getActivity().runOnUiThread { notifyListeners("tilawaEvent", payload) }
                    }
                }
                microphone = session.listen()
                call.resolve(JSObject().put("started", true).put("pronunciation", true))
            } catch (error: Exception) {
                call.reject("شروع تشخیص گفتار ممکن نشد: \${error.message ?: "خطای نامشخص"}")
            }
        }
    }

    @PluginMethod
    fun stopListening(call: PluginCall) {
        scope.launch {
            try {
                val mic = microphone
                val session = activeSession
                if (mic != null) mic.stop() else session?.end()
                eventJob?.join()
                val mistakes = session?.mistakes().orEmpty()
                session?.dispose()
                eventJob = null
                microphone = null
                activeSession = null
                val result = JSONArray()
                mistakes.forEach { result.put(JSONObject(it.json)) }
                call.resolve(JSObject().put("mistakes", result))
            } catch (error: Exception) {
                call.reject("پایان ارزیابی گفتار با خطا روبه‌رو شد: \${error.message ?: "خطای نامشخص"}")
            }
        }
    }

    override fun handleOnDestroy() {
        scope.launch {
            try { microphone?.stop() } catch (_: Exception) {}
            activeSession?.dispose()
            try { engine?.dispose() } catch (_: Exception) {}
            engine = null
            scope.cancel()
        }
        super.handleOnDestroy()
    }
}
`);


await write(resolve(kotlinDir, 'PremiumAccessPlugin.kt'), `package com.maropelle.qurani

import android.content.Intent
import android.net.Uri
import android.util.Base64
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.UUID

@CapacitorPlugin(name = "PremiumAccess")
class PremiumAccessPlugin : Plugin() {
    private val prefs by lazy { context.getSharedPreferences("premium_access", 0) }
    private val productId = "mar-o-pelle-premium-v1"
    private val publicKey = """-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAwhvyNSc2JGXMoHS4WS/0
d2Kz1g5bjITXEWMnbBEbXhWqckdYgyqLnJ134r+A2xXdiXCqzSqkwMW13Mj2vsBv
Sn5NmQWfyweYjL5qCIyXfgB9SOCs3CC4Jhn78KR+eYFfysCd7jaNY9dybyOfMhjb
3QpPijw3ZttSUTUlhEyPkhiYVuw5b3Mq6HOJ7wpXoIEbJe3pp8b/4/v9z0LGPT3Y
pObsYVJT7OKB9O6lwwg7yqTS10a8jN+9lnyFEpN8GhQ0qa3AR8QKv2+cSHN2KbTa
Mtn24xPsykj/duiox7U+8b4alaSWMElpJRUQEfhVciM8oceYugGhmLaXzpdjSTs/
nwIDAQAB
-----END PUBLIC KEY-----"""

    private fun deviceId(): String {
        val existing = prefs.getString("device_id", null)
        if (existing != null) return existing
        val created = UUID.randomUUID().toString()
        prefs.edit().putString("device_id", created).apply()
        return created
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        call.resolve(JSObject()
            .put("deviceId", deviceId())
            .put("active", prefs.getBoolean("active", false)))
    }

    @PluginMethod
    fun activate(call: PluginCall) {
        try {
            val token = call.getString("code")?.trim() ?: throw IllegalArgumentException("کد فعال‌سازی وارد نشده است.")
            val parts = token.split(".")
            if (parts.size != 2) throw IllegalArgumentException("ساختار کد فعال‌سازی معتبر نیست.")
            val decoder = Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
            val payloadBytes = Base64.decode(parts[0], decoder)
            val signatureBytes = Base64.decode(parts[1], decoder)
            val keyBytes = publicKey.replace("-----BEGIN PUBLIC KEY-----", "")
                .replace("-----END PUBLIC KEY-----", "").replace("\\\\s".toRegex(), "")
            val key = KeyFactory.getInstance("RSA").generatePublic(
                X509EncodedKeySpec(Base64.decode(keyBytes, Base64.DEFAULT))
            )
            val verifier = Signature.getInstance("SHA256withRSA")
            verifier.initVerify(key)
            verifier.update(parts[0].toByteArray(Charsets.US_ASCII))
            if (!verifier.verify(signatureBytes)) throw IllegalArgumentException("امضای کد معتبر نیست.")
            val payload = JSONObject(String(payloadBytes, Charsets.UTF_8))
            if (payload.optString("product") != productId || payload.optString("deviceId") != deviceId()) {
                throw IllegalArgumentException("این کد برای این دستگاه صادر نشده است.")
            }
            prefs.edit().putBoolean("active", true).apply()
            call.resolve(JSObject().put("active", true))
        } catch (error: Exception) {
            call.reject(error.message ?: "فعال‌سازی انجام نشد.")
        }
    }

    @PluginMethod
    fun openSms(call: PluginCall) {
        val number = call.getString("number") ?: ""
        if (number !in listOf("09388552797", "09106147424")) {
            call.reject("شماره مقصد مجاز نیست.")
            return
        }
        val text = call.getString("text") ?: "درخواست فعال‌سازی بازی مار و پله قرآنی"
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$number"))
        intent.putExtra("sms_body", text)
        try { activity.startActivity(intent); call.resolve() }
        catch (error: Exception) { call.reject("برنامه پیامک در دسترس نیست.") }
    }

    @PluginMethod
    fun shareEitaaText(call: PluginCall) {
        val text = call.getString("text") ?: ""
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
        }
        try { activity.startActivity(Intent.createChooser(send, "ارسال پیام و انتخاب ایتا")); call.resolve() }
        catch (error: Exception) { call.reject("امکان بازکردن برنامه اشتراک‌گذاری نیست.") }
    }

    @PluginMethod
    fun chooseReceipt(call: PluginCall) {
        val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
            type = "image/*"
            addCategory(Intent.CATEGORY_OPENABLE)
        }
        startActivityForResult(call, intent, "receiptPicked")
    }

    @ActivityCallback
    private fun receiptPicked(call: PluginCall, result: ActivityResult) {
        val uri = result.data?.data
        if (uri == null) {
            call.reject("تصویری انتخاب نشد.")
            return
        }
        val text = call.getString("text") ?: "رسید پرداخت بازی مار و پله قرآنی"
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "image/*"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_TEXT, text)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try { activity.startActivity(Intent.createChooser(send, "ارسال تصویر رسید؛ ایتا را انتخاب کنید")); call.resolve() }
        catch (error: Exception) { call.reject("امکان اشتراک‌گذاری تصویر رسید نیست.") }
    }
}
`);

console.log('Android Tilawa and PremiumAccess bridges configured.');
