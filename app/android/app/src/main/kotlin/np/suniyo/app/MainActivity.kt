package np.suniyo.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.location.Location
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.ExifInterface
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.MediaStore
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.view.WindowManager
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.location.LocationManagerCompat
import com.google.firebase.messaging.FirebaseMessaging
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.lang.ref.WeakReference
import java.util.Locale
import kotlin.concurrent.thread

class MainActivity : FlutterActivity() {
    private val main = Handler(Looper.getMainLooper())
    private var first: JSONObject? = null                        // what opened the app, kept until the screens are ready
    private var asked: MethodChannel.Result? = null              // one permission question at a time
    private var voice: MediaPlayer? = null
    private var speech: TextToSpeech? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        current = WeakReference(this)
        if (savedInstanceState == null) opened(intent)
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); opened(intent) }
    override fun onDestroy() { stopVoice(); speech?.shutdown(); AlertCenter.listener = null; super.onDestroy() }

    private fun opened(intent: Intent) {
        val alert = intent.getStringExtra("alert")
        overLockScreen(intent.getBooleanExtra("alarm", false))
        val event = when {
            alert != null -> JSONObject().put("type", "open").put("id", alert)
            intent.hasExtra("page") -> JSONObject().put("type", "page").put("page", intent.getStringExtra("page"))
            intent.data?.scheme == "suniyo" -> JSONObject().put("type", "connect").put("server", intent.data?.getQueryParameter("server") ?: return)
            else -> return
        }
        AlertCenter.listener?.invoke(event) ?: run { first = event }
    }
    /** Only while a danger alert is on the screen. The app calls "lock_again" when it closes. */
    private fun overLockScreen(on: Boolean) {
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(on); setTurnScreenOn(on) }
        else @Suppress("DEPRECATION") (WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON).let { if (on) window.addFlags(it) else window.clearFlags(it) }
    }

    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        EventChannel(engine.dartExecutor.binaryMessenger, "suniyo/events").setStreamHandler(object : EventChannel.StreamHandler {
            override fun onListen(arguments: Any?, sink: EventChannel.EventSink) {
                AlertCenter.listener = { sink.success(it.toString()) }
                first?.let { sink.success(it.toString()); first = null }
            }
            override fun onCancel(arguments: Any?) { AlertCenter.listener = null }
        })
        MethodChannel(engine.dartExecutor.binaryMessenger, "suniyo/native").setMethodCallHandler(::onCall)
    }

    private fun onCall(call: MethodCall, result: MethodChannel.Result) {
        val store = Store(this)
        when (call.method) {
            "load" -> result.success(mapOf("server" to store.server, "built_in" to store.builtIn, "token" to store.token, "language" to store.language, "home" to store.home, "waiting_help" to store.waitingHelp,
                "online" to LinkService.online, "model" to "${Build.MANUFACTURER} ${Build.MODEL}", "version" to packageManager.getPackageInfo(packageName, 0).versionName,
                "theme" to store.theme, "intro" to store.intro, "build" to Updates.installed(this), "update_later" to store.updateLater))
            "save" -> { // only what is given
                call.argument<String>("server")?.let { store.server = it }; call.argument<String>("built_in")?.let { store.builtIn = it }; call.argument<String>("token")?.let { store.token = it }
                call.argument<String>("theme")?.let { store.theme = it }; call.argument<String>("intro")?.let { store.intro = it }
                call.argument<String>("language")?.let { store.language = it; LinkService.start(this) }; call.argument<String>("home")?.let { store.home = it }
                call.argument<String>("waiting_help")?.let { store.waitingHelp = it }
                result.success(null)
            }
            "firebase" -> { store.firebase = call.arguments as String?; if (App.startFirebase(this)) FirebaseMessaging.getInstance().token.addOnSuccessListener { thread { Server.pushToken(applicationContext, it) } }; result.success(null) }
            "start" -> { LinkService.start(this); result.success(null) }
            "sign_out" -> { LinkService.stop(this); store.signOut(); NotificationManagerCompat.from(this).cancelAll(); Siren.stop(); result.success(null) }
            "permissions" -> result.success(permissions())
            "allow" -> allow(call.arguments as String, result)
            "reply" -> { val id = call.argument<String>("id")!!; val reply = call.argument<String>("reply")!!
                if (reply != "seen") AlertCenter.answered(this, id)
                thread { val sent = ReplyReceiver.answer(applicationContext, id, reply); main.post { result.success(sent) } } }
            "update" -> thread { runCatching { Updates.refresh(applicationContext) }; val latest = store.update; main.post { result.success(latest) } }
            "update_later" -> { store.updateLater = (call.arguments as Number).toLong(); result.success(null) }
            "download" -> thread { Updates.install(applicationContext) }.also { result.success(null) }
            "allow_install" -> { if (Build.VERSION.SDK_INT >= 26) open(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.fromParts("package", packageName, null))); result.success(null) }
            "photo" -> photo(call.argument<Boolean>("camera")!!, call.argument<Int>("size")!!, result)
            "quiet" -> { Siren.next(); result.success(null) }        // the sound only: the ward's voice follows
            "silence" -> { Siren.stop(); result.success(null) }
            "sound" -> result.success(Siren.phase)
            "lock_again" -> { // back behind the lock: only the alert itself may be used without unlocking
                overLockScreen(false)
                if ((getSystemService(KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked) moveTaskToBack(true)
                result.success(null)
            }
            "test" -> { Siren.start(applicationContext, 5, R.raw.siren, longArrayOf(0, 800, 300)); result.success(null) }
            "voice" -> playVoice(call.arguments as String, result)
            "speak" -> speak(call.argument<String>("text")!!, call.argument<String>("language")!!, result)
            "hush" -> { stopVoice(); speech?.stop(); if (Siren.phase == "voice") Siren.stop(); result.success(null) }
            "dial" -> result.success(open(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", call.arguments as String, null))))
            "sms" -> result.success(open(Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", call.argument<String>("phone")!!, null)).putExtra("sms_body", call.argument<String>("text"))))
            "map" -> { val at = "${call.argument<Double>("lat")},${call.argument<Double>("lng")}"
                result.success(open(Intent(Intent.ACTION_VIEW, Uri.parse("geo:$at?q=$at(${Uri.encode(call.argument<String>("name"))})")))) }
            "open_url" -> { val uri = Uri.parse(call.arguments as String)
                result.success(if (uri.scheme == "https" || uri.scheme == "http") open(Intent(Intent.ACTION_VIEW, uri)) else false) }
            "place" -> place(result)
            else -> result.notImplemented()
        }
    }
    private fun open(intent: Intent) = runCatching { startActivity(intent) }.isSuccess

    // ---------- permissions ----------
    private fun permissions() = mapOf(
        "notifications" to NotificationManagerCompat.from(this).areNotificationsEnabled(),
        "battery" to (getSystemService(POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(packageName),
        "lock_screen" to (Build.VERSION.SDK_INT < 34 || getSystemService(NotificationManager::class.java).canUseFullScreenIntent()))
    @SuppressLint("BatteryLife") // a flood warning must not wait until the phone wakes up by itself
    private fun allow(what: String, result: MethodChannel.Result) {
        val app = Uri.fromParts("package", packageName, null)
        when (what) {
            "notifications" -> if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                val refusedBefore = getPreferences(MODE_PRIVATE).getBoolean("asked_notifications", false) && !ActivityCompat.shouldShowRequestPermissionRationale(this, Manifest.permission.POST_NOTIFICATIONS)
                if (!refusedBefore) { getPreferences(MODE_PRIVATE).edit().putBoolean("asked_notifications", true).apply(); return ask(result, 10, Manifest.permission.POST_NOTIFICATIONS) }
                open(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
            } else if (Build.VERSION.SDK_INT >= 26) open(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
            "battery" -> open(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app))
            "place_refused" -> open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app))
            "place_off" -> open(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
            "lock_screen" -> if (Build.VERSION.SDK_INT >= 34) open(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app))
        }
        result.success(null) // the app asks again when the person comes back
    }
    private fun ask(result: MethodChannel.Result, code: Int, vararg names: String) { asked?.success(null); asked = result; ActivityCompat.requestPermissions(this, names, code) }
    override fun onRequestPermissionsResult(code: Int, names: Array<out String>, answers: IntArray) {
        super.onRequestPermissionsResult(code, names, answers)
        val result = asked ?: return
        asked = null
        if (code != 11) result.success(null) else if (answers.any { it == PackageManager.PERMISSION_GRANTED }) place(result) else result.success(mapOf("problem" to "refused"))
    }

    // ---------- where am I: read only for a help request ----------
    /** {lat, lng, accuracy, age in seconds}, or {problem: "refused" | "off" | "none"}. */
    @SuppressLint("MissingPermission")
    private fun place(result: MethodChannel.Result) {
        fun has(p: String) = ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED
        val fine = has(Manifest.permission.ACCESS_FINE_LOCATION)
        if (!fine && !has(Manifest.permission.ACCESS_COARSE_LOCATION)) return ask(result, 11, Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        val manager = getSystemService(LOCATION_SERVICE) as LocationManager
        if (!LocationManagerCompat.isLocationEnabled(manager)) return result.success(mapOf("problem" to "off"))
        val providers = listOfNotNull(if (Build.VERSION.SDK_INT >= 31) LocationManager.FUSED_PROVIDER else null, LocationManager.GPS_PROVIDER.takeIf { fine }, LocationManager.NETWORK_PROVIDER)
            .filter { runCatching { manager.isProviderEnabled(it) }.getOrDefault(false) }
        fun age(l: Location) = ((SystemClock.elapsedRealtimeNanos() - l.elapsedRealtimeNanos) / 1e9).coerceAtLeast(0.0)
        val stop = CancellationSignal()
        var done = false
        var best: Location? = null
        // Nothing new found: the last known place still helps a rescue team. Its age goes with it, so nobody takes it for the present one.
        fun last() = providers.mapNotNull { runCatching { manager.getLastKnownLocation(it) }.getOrNull() }.filter { age(it) < 30 * 60 }.minByOrNull { age(it) }
        fun finish() {
            if (done) return
            done = true; stop.cancel()
            val l = best ?: last()
            result.success(if (l == null) mapOf("problem" to "none") else mapOf("lat" to l.latitude, "lng" to l.longitude, "accuracy" to l.accuracy.toDouble(), "age" to age(l)))
        }
        if (providers.isEmpty()) return finish()
        // Ask GPS and the network together: in a village there is often only GPS, indoors only the network.
        // An exact answer ends the search. A rough one waits for a better one.
        var open = providers.size
        for (provider in providers) LocationManagerCompat.getCurrentLocation(manager, provider, stop, ContextCompat.getMainExecutor(this)) {
            open--
            if (it != null && age(it) < 120 && it.accuracy < (best?.accuracy ?: Float.MAX_VALUE)) best = it
            if (open == 0 || (best?.accuracy ?: Float.MAX_VALUE) <= 50) finish()
        }
        main.postDelayed({ finish() }, 25_000) // a cold GPS needs time. The request can be sent without waiting.
    }

    // ---------- a photo from the camera or the gallery ----------
    private var picking: Triple<MethodChannel.Result, Int, File?>? = null
    private fun photo(camera: Boolean, size: Int, result: MethodChannel.Result) {
        picking?.first?.success(null)
        val file = if (camera) File(cacheDir, "photos").apply { mkdirs() }.resolve("photo.jpg").apply { delete() } else null
        val ask = if (file != null) Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, FileProvider.getUriForFile(this, "$packageName.files", file)).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            else Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE)
        picking = Triple(result, size, file)
        @Suppress("DEPRECATION") if (runCatching { startActivityForResult(ask, 20) }.isFailure) { picking = null; result.success(null) }
    }
    @Deprecated("Deprecated in Java")
    override fun onActivityResult(code: Int, answer: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(code, answer, data)
        if (code != 20) return
        val (result, size, file) = picking ?: return
        picking = null
        if (answer != RESULT_OK) return result.success(null)
        thread {
            val bytes = runCatching {
                val open = { if (file != null) file.inputStream() else contentResolver.openInputStream(data!!.data!!)!! }
                small(open, size)
            }.getOrNull()
            file?.delete() // an identity card must not stay on the phone
            main.post { result.success(bytes) }
        }
    }
    /** Upright, at most [size] pixels, as JPEG. */
    private fun small(open: () -> InputStream, size: Int): ByteArray {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        open().use { BitmapFactory.decodeStream(it, null, bounds) }
        val options = BitmapFactory.Options().apply { inSampleSize = Integer.highestOneBit(maxOf(1, maxOf(bounds.outWidth, bounds.outHeight) / size)) }
        val raw = open().use { BitmapFactory.decodeStream(it, null, options) }!!
        val turned = when (open().use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) }) { 3 -> 180f; 6 -> 90f; 8 -> 270f; else -> 0f }
        val scale = minOf(1f, size.toFloat() / maxOf(raw.width, raw.height))
        val done = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, Matrix().apply { postScale(scale, scale); postRotate(turned) }, true)
        return ByteArrayOutputStream().also { done.compress(Bitmap.CompressFormat.JPEG, 82, it) }.toByteArray()
    }

    // ---------- the officer's voice, or the phone reads the words aloud ----------
    private val spoken = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    private fun stopVoice() { voice?.run { runCatching { stop() }; release() }; voice = null }
    private fun playVoice(id: String, result: MethodChannel.Result) {
        Siren.stop(); stopVoice()
        thread {
            val file = Server.voice(applicationContext, id)
            main.post {
                val ok = file != null && !isDestroyed && runCatching { voice = MediaPlayer().apply { setAudioAttributes(spoken); setDataSource(file.path); prepare(); setOnCompletionListener { stopVoice() }; start() } }.isSuccess
                result.success(ok)
            }
        }
    }
    private fun speak(text: String, language: String, result: MethodChannel.Result) {
        Siren.stop(); stopVoice()
        fun say(t: TextToSpeech) {
            val ok = t.setLanguage(if (language == "ne") Locale("ne", "NP") else Locale.ENGLISH) >= TextToSpeech.LANG_AVAILABLE
            if (ok) { t.setAudioAttributes(spoken); t.speak(text, TextToSpeech.QUEUE_FLUSH, null, "alert") }
            result.success(ok)
        }
        speech?.let { return say(it) }
        var engine: TextToSpeech? = null
        engine = TextToSpeech(applicationContext) { status -> main.post { val e = engine; if (status == TextToSpeech.SUCCESS && e != null) { speech = e; say(e) } else result.success(false) } }
    }

    companion object {
        private var current = WeakReference<MainActivity>(null)
        /** If the app was open when the phone was locked, Android keeps it behind the lock and the alert would not show. */
        fun allowOverLock() { Handler(Looper.getMainLooper()).post { current.get()?.takeIf { !it.isDestroyed }?.overLockScreen(true) } }
        fun openAlert(c: Context, id: String, alarm: Boolean): PendingIntent = PendingIntent.getActivity(c, id.hashCode(),
            Intent(c, MainActivity::class.java).putExtra("alert", id).putExtra("alarm", alarm).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
