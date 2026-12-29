package np.suniyo.app

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.pm.PackageInfoCompat
import org.json.JSONObject

/** Is there a newer app on the ward's server? Only tells the person. Android asks before anything is installed,
 *  and takes an update only when it is signed with the same key. Never on the main thread. */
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
}
