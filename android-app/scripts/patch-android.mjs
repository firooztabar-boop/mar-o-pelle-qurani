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
// Keep only the 64-bit ARM native libraries used by modern Android phones to reduce APK size.\nif (!appGradle.includes("abiFilters 'arm64-v8a'")) {\n  appGradle = appGradle.replace('defaultConfig {', "defaultConfig {\\n        ndk { abiFilters 'arm64-v8a' }");\n}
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

console.log('Android Tilawa bridge and native permissions configured.');
