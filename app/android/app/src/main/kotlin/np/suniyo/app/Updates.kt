package np.suniyo.app

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.pm.PackageInfoCompat
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/** Is there a newer app on the ward's server? Tells the person, and on their press downloads it and hands it to Android.
 *  Android asks before anything is installed, and takes an update only when it is signed with the same key. Never on the main thread. */
object Updates {
    private const val NOTE = 2
    private const val EVERY = 30 * 60_000L

    fun installed(c: Context) = PackageInfoCompat.getLongVersionCode(c.packageManager.getPackageInfo(c.packageName, 0))

    /** Asks the server, at most twice an hour. Without network the last answer stays. */
    @Synchronized fun refresh(c: Context) {
        val store = Store(c)
        if (System.currentTimeMillis() - store.updateAsked in 0 until EVERY) return
        val answer = Server.version(c) ?: return
        store.updateAsked = System.currentTimeMillis()
        store.update = answer.optJSONObject("latest")?.toString()
    }

    /** From the background: one quiet notification for each version. A flood alert always comes first. */
    @Synchronized fun check(c: Context) {
        refresh(c)
        val store = Store(c)
        val manager = NotificationManagerCompat.from(c)
        val latest = store.update?.let(::JSONObject)
        val code = latest?.optLong("code") ?: 0
        if (latest == null || code <= installed(c)) return manager.cancel(NOTE)
        if (store.updateTold >= code || !manager.areNotificationsEnabled()) return
        if (Siren.playing || manager.activeNotifications.any { it.id != LinkService.NOTE }) return // an alert is showing: tell it later
        val ne = store.language == "ne"
        val open = PendingIntent.getActivity(c, 1, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val note = NotificationCompat.Builder(c, "update").setSmallIcon(R.drawable.ic_notice).setSilent(true).setAutoCancel(true).setContentIntent(open)
            .setPriority(NotificationCompat.PRIORITY_LOW).setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setContentTitle(if (ne) "सुनियोको नयाँ संस्करण आयो" else "A new version of Suniyo is ready")
            .setContentText(if (ne) "${latest.optString("version")}: अपडेट गर्न एप खोल्नुहोस्" else "${latest.optString("version")}: open the app to update")
        try {
            manager.notify(NOTE, note.build())
            store.updateTold = code
        } catch (e: SecurityException) { Log.w("Suniyo", "Notifications are not allowed") }
    }

    /** The app follows this: {state: "download" with done 0..1, "allow", "install", "failed"}. */
    private fun say(state: String, done: Double? = null) { AlertCenter.tell(JSONObject().put("type", "update").put("state", state).put("done", done)) }

    private val busy = AtomicBoolean()
    fun install(c: Context) {
        if (!busy.compareAndSet(false, true)) return
        val file = File(c.cacheDir, "update.apk")
        try {
            if (Build.VERSION.SDK_INT >= 26 && !c.packageManager.canRequestPackageInstalls()) return say("allow")
            val latest = JSONObject(Store(c).update ?: return say("failed"))
            val size = latest.getLong("size")
            if (file.length() != size) fetch(c, file, size)
            val installer = c.packageManager.packageInstaller
            val id = installer.createSession(PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply { setAppPackageName(c.packageName); setSize(size) })
            installer.openSession(id).use { session ->
                session.openWrite("suniyo", 0, size).use { out -> file.inputStream().use { it.copyTo(out) }; session.fsync(out) }
                val answer = PendingIntent.getBroadcast(c, id, Intent(c, InstallReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                session.commit(answer.intentSender)
            }
            say("install")
        } catch (e: Exception) { Log.w("Suniyo", "Update", e); file.delete(); say("failed") } finally { busy.set(false) }
    }
    private fun fetch(c: Context, file: File, size: Long) {
        say("download", 0.0)
        val request = Request.Builder().url("${Store(c).server}/get/suniyo.apk").build()
        Server.http.newCall(request).execute().use { r ->
            check(r.isSuccessful) { "answered ${r.code}" }
            file.outputStream().use { out ->
                val part = ByteArray(64 * 1024); var done = 0L; var told = 0L
                val from = r.body.byteStream()
                while (true) {
                    val n = from.read(part); if (n < 0) break
                    out.write(part, 0, n); done += n
                    if (done - told > size / 50) { told = done; say("download", done.toDouble() / size) }
                }
            }
        }
        check(file.length() == size) { "not complete" }
    }
    fun failed() = say("failed")
}

/** Android answers here: first "ask the person", later whether it worked. After a success this app is already replaced. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> @Suppress("DEPRECATION") intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                ?.let { runCatching { c.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
            PackageInstaller.STATUS_SUCCESS -> Unit
            else -> { Log.w("Suniyo", "Install: ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}"); Updates.failed() }
        }
    }
}
