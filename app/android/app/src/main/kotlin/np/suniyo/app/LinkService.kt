package np.suniyo.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import kotlin.concurrent.thread
import kotlin.math.min

/** Keeps one connection to the ward's server open, also when the app is closed. Alerts arrive here within a second. */
class LinkService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private val again = Runnable { connect() }
    private var socket: WebSocket? = null
    private var tries = 0
    private var ended = false

    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) { main.post { tries = 0; if (!online) reconnect(300) } }
        override fun onLost(network: Network) { main.post { setOnline(false) } }
    }

    override fun onBind(intent: Intent?): IBinder? = null
    private fun showNote() {
        val ne = Store(this).language == "ne"
        val note = NotificationCompat.Builder(this, "link").setSmallIcon(R.drawable.ic_notice).setOngoing(true).setSilent(true).setShowWhen(false)
            .setContentTitle(if (ne) "वडाको सूचना सुन्दैछ" else "Listening for ward alerts").setPriority(NotificationCompat.PRIORITY_MIN)
            .setContentIntent(PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)).build()
        ServiceCompat.startForeground(this, NOTE, note, if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0)
    }
    override fun onCreate() {
        super.onCreate()
        showNote()
        (getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager).registerDefaultNetworkCallback(network)
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        WakeReceiver.schedule(this)
        showNote() // again, because the language can have changed
        if (!online) reconnect(0)
        thread { runCatching { Updates.check(applicationContext) } } // here after every start, and every 15 minutes
        return START_STICKY
    }
    override fun onDestroy() {
        ended = true
        main.removeCallbacks(again)
        runCatching { (getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager).unregisterNetworkCallback(network) }
        socket?.cancel()
        setOnline(false)
        super.onDestroy()
    }

    private fun reconnect(inMs: Long) { main.removeCallbacks(again); main.postDelayed(again, inMs) }
    private fun setOnline(now: Boolean) {
        if (online == now) return
        online = now
        AlertCenter.tell(JSONObject().put("type", "online").put("online", now))
    }

    private fun connect() {
        if (ended || online) return
        socket?.cancel()
        val request = Server.request(Store(this), "/live")?.build() ?: return stopSelf()
        val opened = Server.http.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                main.post { if (webSocket === socket) { tries = 0; setOnline(true) } }
                thread { Server.sendReplies(applicationContext) }
            }
            override fun onMessage(webSocket: WebSocket, text: String) = onNews(webSocket, text)
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(1000, null); lost(webSocket, null) }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { lost(webSocket, response?.code) }
        })
        socket = opened
    }
    private fun lost(from: WebSocket, code: Int?) = main.post {
        if (ended || from !== socket) return@post
        socket = null
        setOnline(false)
        if (code == 401) { // registered again on another phone, or removed
            Store(this).signOut()
            AlertCenter.tell(JSONObject().put("type", "signed_out"))
            stopSelf()
        } else reconnect(min(60_000L, 1000L shl min(tries++, 6)))
    }

    private fun onNews(ws: WebSocket, text: String) {
        val awake = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "suniyo:alert")
        awake.acquire(20_000)
        val news = runCatching { JSONObject(text) }.getOrNull() ?: return
        when (news.optString("type")) {
            "alert" -> {
                val alert = news.getJSONObject("alert")
                AlertCenter.show(applicationContext, alert)
                ws.send(JSONObject().put("type", "got").put("id", alert.getString("id")).toString()) // tells the ward it reached this phone
            }
            "notice" -> {
                val notice = news.getJSONObject("notice")
                AlertCenter.notice(applicationContext, notice)
                ws.send(JSONObject().put("type", "got_notice").put("id", notice.getString("id")).toString())
            }
            "hello" -> ws.send(JSONObject().put("type", "here").toString())
            "alert_cancelled" -> { AlertCenter.close(applicationContext, news.getString("id")); AlertCenter.tell(news) }
            else -> AlertCenter.tell(news)
        }
    }

    companion object {
        const val NOTE = 1
        @Volatile var online = false
            private set
        fun start(c: Context) {
            if (Store(c).token == null) return
            try { ContextCompat.startForegroundService(c, Intent(c, LinkService::class.java)) }
            catch (e: IllegalStateException) { Log.w("Suniyo", "Android did not allow the connection now") } // the next wake-up tries again
        }
        fun stop(c: Context) { c.stopService(Intent(c, LinkService::class.java)); WakeReceiver.cancel(c) }
    }
}

/** After a restart, an update, and every 15 minutes: make sure the connection is there. */
class WakeReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) { schedule(c); LinkService.start(c) }
    companion object {
        private fun intent(c: Context) = PendingIntent.getBroadcast(c, 2, Intent(c, WakeReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        fun schedule(c: Context) {
            if (Store(c).token == null) return
            (c.getSystemService(Context.ALARM_SERVICE) as AlarmManager).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 15 * 60_000, intent(c))
        }
        fun cancel(c: Context) = (c.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(intent(c))
    }
}

/** The second way in, when the ward has connected Firebase: it can wake a phone that sleeps deeply. */
class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) { Server.pushToken(this, token) }
    override fun onMessageReceived(message: RemoteMessage) {
        message.data["notice"]?.let { runCatching { AlertCenter.notice(applicationContext, JSONObject(it)) }; LinkService.start(applicationContext); return }
        val alert = message.data["alert"]?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return
        AlertCenter.show(applicationContext, alert)
        ReplyReceiver.answer(applicationContext, alert.getString("id"), "got")
        LinkService.start(applicationContext)
    }
}
