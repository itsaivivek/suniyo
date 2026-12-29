package np.suniyo.app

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
        channel("info", "जानकारी (Information)", NotificationManager.IMPORTANCE_LOW)
        channel("watch", "तयार रहनुहोस् (Get ready)", NotificationManager.IMPORTANCE_DEFAULT)
        channel("warning", "चेतावनी (Warning)", NotificationManager.IMPORTANCE_HIGH) {
            setSound(Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://${c.packageName}/raw/chime"), alarm)
            enableVibration(true); vibrationPattern = longArrayOf(0, 400, 200, 400, 200, 400); lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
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
        val note = NotificationCompat.Builder(c, level).setSmallIcon(R.drawable.ic_notice).setColor(COLOR[level] ?: 0).setColorized(level == "danger")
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
        if (level == "danger") Siren.start(c.applicationContext, if (practice) 20 else 120)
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
}

/** Plays on the alarm channel at full volume, so it is heard when the phone is on silent. Gives the old volume back. */
object Siren {
    private var player: MediaPlayer? = null
    private var restore: (() -> Unit)? = null
    private val main = Handler(Looper.getMainLooper())
    private val end = Runnable { stop() }

    @Synchronized fun start(c: Context, seconds: Long) {
        stop()
        val audio = c.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val before = audio.getStreamVolume(AudioManager.STREAM_ALARM)
        runCatching { audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0) }
        @Suppress("DEPRECATION") val vibrator = c.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        restore = { vibrator.cancel(); runCatching { audio.setStreamVolume(AudioManager.STREAM_ALARM, before, 0) } }
        val alarm = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        player = runCatching {
            MediaPlayer().apply {
                setAudioAttributes(alarm)
                c.resources.openRawResourceFd(R.raw.siren).use { setDataSource(it.fileDescriptor, it.startOffset, it.length) }
                isLooping = true; setWakeMode(c, 1); prepare(); start()
            }
        }.onFailure { Log.e("Suniyo", "Siren", it) }.getOrNull()
        val pattern = longArrayOf(0, 800, 300)
        @Suppress("DEPRECATION") if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0), alarm) else vibrator.vibrate(pattern, 0, alarm)
        main.postDelayed(end, seconds * 1000)
    }
    @Synchronized fun stop() {
        main.removeCallbacks(end)
        player?.run { runCatching { stop() }; release() }
        player = null
        restore?.invoke(); restore = null
    }
    val playing get() = player != null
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
