package np.suniyo.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import kotlin.concurrent.thread

/** Shows an alert as loudly as its level asks for. The same path for the own connection and for Firebase. */
object AlertCenter {
    private val COLOR = mapOf("info" to 0xFF0A62AB.toInt(), "watch" to 0xFF7A5200.toInt(), "warning" to 0xFFA84300.toInt(), "danger" to 0xFFB91C1C.toInt())
    private const val INFO = "info_2"
    private const val WARNING = "warning_2"
    /** The open app listens here. */
    var listener: ((JSONObject) -> Unit)? = null

    fun tell(event: JSONObject) = Handler(Looper.getMainLooper()).post { listener?.invoke(event) }

    fun makeChannels(c: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val alarm = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        fun channel(id: String, name: String, importance: Int, more: NotificationChannel.() -> Unit = {}) =
            NotificationChannel(id, name, importance).apply(more).also { c.getSystemService(NotificationManager::class.java).createNotificationChannel(it) }
        channel("link", "जडान (Connection)", NotificationManager.IMPORTANCE_MIN) { setShowBadge(false) }
        channel("update", "एपको नयाँ संस्करण (App update)", NotificationManager.IMPORTANCE_LOW) { setShowBadge(false) }
        // Android keeps the first sound of a channel for ever, so a new sound needs a new channel.
        c.getSystemService(NotificationManager::class.java).run { deleteNotificationChannel("info"); deleteNotificationChannel("warning") }
        channel(INFO, "जानकारी (Information)", NotificationManager.IMPORTANCE_DEFAULT) {
            setSound(Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://${c.packageName}/raw/soft"), Notification.AUDIO_ATTRIBUTES_DEFAULT); enableVibration(false)
        }
        channel("watch", "तयार रहनुहोस् (Get ready)", NotificationManager.IMPORTANCE_DEFAULT)
        channel("help", "वडाको जवाफ (Answers from the ward)", NotificationManager.IMPORTANCE_HIGH) { enableVibration(true) }
        channel(WARNING, "चेतावनी (Warning)", NotificationManager.IMPORTANCE_HIGH) { // the sound itself is played by Siren
            setSound(null, null); enableVibration(false); lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC; setBypassDnd(true)
        }
        channel("danger", "खतरा, साइरन (Danger, siren)", NotificationManager.IMPORTANCE_HIGH) { // the siren itself is played by Siren
            setSound(null, null); enableVibration(false); lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC; setBypassDnd(true)
        }
    }

    fun time(iso: String): Long = runCatching {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.parse(iso.take(19))!!.time
    }.getOrDefault(Long.MAX_VALUE)

    fun show(c: Context, alert: JSONObject) {
        val id = alert.getString("id")
        if (time(alert.getString("expires_at")) < System.currentTimeMillis() || !Store(c).firstTime(id)) return
        val level = alert.optString("level", "info")
        val practice = alert.optBoolean("practice")
        val ne = Store(c).language == "ne"
        fun words(key: String) = alert.optString("${key}_${if (ne) "ne" else "en"}").ifBlank { alert.optString("${key}_ne") }
        val title = (if (practice) (if (ne) "अभ्यास: " else "Practice: ") else "") + words("title")
        val serious = level == "warning" || level == "danger"
        val open = MainActivity.openAlert(c, id, level == "danger")
        val note = NotificationCompat.Builder(c, when (level) { "info" -> INFO; "warning" -> WARNING; else -> level }).setSmallIcon(R.drawable.ic_notice).setColor(COLOR[level] ?: 0).setColorized(level == "danger")
            .setContentTitle(title).setContentText(words("body")).setStyle(NotificationCompat.BigTextStyle().bigText(words("body")))
            .setCategory(if (serious) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(if (serious) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_DEFAULT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setContentIntent(open).setAutoCancel(true).setOngoing(level == "danger")
        if (serious) {
            note.addAction(0, if (ne) "म सुरक्षित छु" else "I am safe", ReplyReceiver.intent(c, id, "safe"))
            note.addAction(0, if (ne) "मद्दत चाहियो" else "I need help", ReplyReceiver.intent(c, id, "need_help"))
        }
        if (level == "danger") { note.setFullScreenIntent(open, true); MainActivity.allowOverLock() }
        if (level == "danger") clearOlder(c)
        try {
            NotificationManagerCompat.from(c).notify(id.hashCode(), note.build())
        } catch (e: SecurityException) { Log.w("Suniyo", "Notifications are not allowed") } // the siren still sounds
        val voice = id.takeIf { serious && alert.optBoolean("has_voice") }
        if (level == "danger") Siren.start(c.applicationContext, if (practice) 20 else 120, R.raw.siren, longArrayOf(0, 800, 300), voice)
        if (level == "warning") Siren.start(c.applicationContext, 8, R.raw.warning, longArrayOf(0, 1400, 100), voice)
        tell(JSONObject().put("type", "alert").put("id", id).put("level", level))
    }

    /** Android bundles several notifications of one app, and a bundled one may not open over the lock screen.
     *  So the newest danger alert stands alone. The older ones stay in the app. */
    private fun clearOlder(c: Context) {
        val manager = NotificationManagerCompat.from(c)
        manager.activeNotifications.filter { it.id != LinkService.NOTE }.forEach { manager.cancel(it.tag, it.id) }
    }

    fun close(c: Context, id: String) {
        NotificationManagerCompat.from(c).cancel(id.hashCode())
        Siren.stop()
    }

    /** Answered on the alert screen: the sound ends, but the ward's voice may still finish. */
    fun answered(c: Context, id: String) {
        NotificationManagerCompat.from(c).cancel(id.hashCode())
        if (Siren.phase == "sound") Siren.next()
    }

    /** The ward did something for this family: help on the way, a message, the identity checked. */
    fun notice(c: Context, n: JSONObject) {
        val id = n.getString("id")
        if (!Store(c).firstTime(id)) return
        val ne = Store(c).language == "ne"
        fun words(key: String) = n.optString("${key}_${if (ne) "ne" else "en"}").ifBlank { n.optString("${key}_ne") }
        val open = PendingIntent.getActivity(c, id.hashCode(), Intent(c, MainActivity::class.java).putExtra("page", n.optString("page")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val note = NotificationCompat.Builder(c, "help").setSmallIcon(R.drawable.ic_notice).setColor(COLOR["info"]!!).setContentTitle(words("title")).setContentText(words("body"))
            .setStyle(NotificationCompat.BigTextStyle().bigText(words("body"))).setCategory(NotificationCompat.CATEGORY_STATUS).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL).setContentIntent(open).setAutoCancel(true)
        try { NotificationManagerCompat.from(c).notify(id.hashCode(), note.build()) } catch (e: SecurityException) { Log.w("Suniyo", "Notifications are not allowed") }
        tell(JSONObject().put("type", "notice"))
    }
}

/** The siren or the warning sound, then the ward's own voice. On the alarm channel at full volume, so it is heard
 *  when the phone is on silent. Gives the old volume back at the end. */
object Siren {
    private var player: MediaPlayer? = null
    private var restore: (() -> Unit)? = null
    private var context: Context? = null
    private var voice: String? = null                    // the alert whose recording comes after the sound
    private var turn = 0                                 // a recording that arrives late must not talk into a newer alert
    private val main = Handler(Looper.getMainLooper())
    private val end = Runnable { next() }
    /** "sound", "voice" or null. */
    @Volatile var phase: String? = null
        private set
    val playing get() = phase != null

    private fun forAlarm(type: Int) = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(type).build()
    @Suppress("DEPRECATION") private fun vibrator(c: Context) = c.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator

    @Synchronized fun start(c: Context, seconds: Long, sound: Int, pattern: LongArray, voiceOf: String? = null) {
        stop()
        context = c; voice = voiceOf; phase = "sound"
        if (voiceOf != null) thread { Server.voice(c, voiceOf) } // fetched now, so it can follow without a pause
        val audio = c.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val before = audio.getStreamVolume(AudioManager.STREAM_ALARM)
        runCatching { audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0) }
        restore = { runCatching { audio.setStreamVolume(AudioManager.STREAM_ALARM, before, 0) } }
        val alarm = forAlarm(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        player = runCatching {
            MediaPlayer().apply {
                setAudioAttributes(alarm)
                c.resources.openRawResourceFd(sound).use { setDataSource(it.fileDescriptor, it.startOffset, it.length) }
                isLooping = true; setWakeMode(c, 1); prepare(); start()
            }
        }.onFailure { Log.e("Suniyo", "Siren", it) }.getOrNull()
        // Full strength where the phone can choose one. Many phones cannot: there the long pulses make it strong.
        val strength = IntArray(pattern.size) { if (it % 2 == 1) 255 else 0 }
        // A phone can have the vibration of alarms switched off but not that of calls, or the other way round.
        // One it does not allow is ignored, and the one that is allowed goes on.
        for (kind in listOf(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build(), alarm))
            @Suppress("DEPRECATION") if (Build.VERSION.SDK_INT >= 26) vibrator(c).vibrate(VibrationEffect.createWaveform(pattern, strength, 0), kind) else vibrator(c).vibrate(pattern, 0, kind)
        main.postDelayed(end, seconds * 1000)
    }
    private fun silence() {
        main.removeCallbacks(end)
        player?.run { runCatching { stop() }; release() }
        player = null
        context?.let { vibrator(it).cancel() }
    }
    /** The sound is over, or the person stopped it: now the ward's voice, if there is one. */
    @Synchronized fun next() {
        val c = context; val id = voice
        if (phase != "sound" || c == null || id == null) return stop()
        silence(); phase = "voice"
        val mine = turn
        thread {
            val file = Server.voice(c, id)
            main.post { speak(file?.path, mine, c) }
        }
        main.postDelayed(end, 90_000) // without network the volume must still go back
    }
    @Synchronized private fun speak(path: String?, mine: Int, c: Context) {
        if (mine != turn) return
        player = path?.let { runCatching { MediaPlayer().apply { setAudioAttributes(forAlarm(AudioAttributes.CONTENT_TYPE_SPEECH)); setDataSource(it); setWakeMode(c, 1); prepare(); setOnCompletionListener { Siren.stop() }; start() } }.getOrNull() }
        if (player == null) stop()
    }
    /** Everything quiet, also the voice. */
    @Synchronized fun stop() {
        turn++
        silence()
        restore?.invoke(); restore = null
        voice = null; phase = null
    }
}

/** "I am safe" and "I need help" straight from the notification, without opening the app. */
class ReplyReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        val reply = intent.getStringExtra("reply") ?: return
        AlertCenter.close(c, id)
        val done = goAsync()
        val work = thread { answer(c.applicationContext, id, reply) }
        // Android closes an app whose button takes 10 seconds. Without network, let go early: the answer is already kept.
        thread { work.join(6_000); done.finish() }
    }
    companion object {
        /** Kept first, then sent. Without network it goes as soon as the connection is back. */
        fun answer(c: Context, id: String, reply: String): Boolean {
            Store(c).keepReply(id, reply)
            val sent = Server.sendReplies(c)
            AlertCenter.tell(JSONObject().put("type", "replied").put("id", id))
            return sent
        }
        fun intent(c: Context, id: String, reply: String): PendingIntent = PendingIntent.getBroadcast(c, "$id$reply".hashCode(),
            Intent(c, ReplyReceiver::class.java).putExtra("id", id).putExtra("reply", reply), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
