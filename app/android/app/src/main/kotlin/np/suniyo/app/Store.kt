package np.suniyo.app

import android.app.Application
import android.content.Context
import androidx.core.content.edit
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import org.json.JSONArray
import org.json.JSONObject

/** Everything the app must remember, also when only the background part is running. */
class Store(context: Context) {
    private val prefs = context.getSharedPreferences("suniyo", Context.MODE_PRIVATE)
    private fun text(key: String) = prefs.getString(key, null)
    private fun put(key: String, value: String?) = prefs.edit(commit = true) { if (value == null) remove(key) else putString(key, value) }

    var server: String? get() = text("server"); set(v) = put("server", v)
    var builtIn: String? get() = text("built_in"); set(v) = put("built_in", v)    // address inside the installed version of the app
    var token: String? get() = text("token"); set(v) = put("token", v)
    var language: String get() = text("language") ?: "ne"; set(v) = put("language", v)
    var theme: String get() = text("theme") ?: "system"; set(v) = put("theme", v)  // system, light, dark
    var intro: String? get() = text("intro"); set(v) = put("intro", v)              // the first pages were shown
    var home: String? get() = text("home"); set(v) = put("home", v)               // last answer of the server, for when there is no network
    var waitingHelp: String? get() = text("waiting_help"); set(v) = put("waiting_help", v)
    var firebase: String? get() = text("firebase"); set(v) = put("firebase", v)

    var update: String? get() = text("update"); set(v) = put("update", v)         // the newest app the server offers
    var updateAsked: Long get() = text("update_asked")?.toLongOrNull() ?: 0; set(v) = put("update_asked", "$v")
    var updateTold: Long get() = text("update_told")?.toLongOrNull() ?: 0; set(v) = put("update_told", "$v")     // notified about this version
    var updateLater: Long get() = text("update_later")?.toLongOrNull() ?: 0; set(v) = put("update_later", "$v")  // "Later" was pressed for this version

    /** True only the first time, so an alert that comes twice (own connection and Firebase) rings once. */
    fun firstTime(alertId: String): Boolean = synchronized(LOCK) {
        val seen = text("seen_alerts")?.split(",").orEmpty()
        if (alertId in seen) return false
        put("seen_alerts", (seen + alertId).takeLast(100).joinToString(","))
        true
    }

    /** Answers that could not be sent yet: {alert id: "safe" | "need_help" | "seen" | "got"}. */
    fun waitingReplies(): JSONObject = synchronized(LOCK) { JSONObject(text("replies") ?: "{}") }
    fun keepReply(alertId: String, reply: String) = synchronized(LOCK) {
        val all = waitingReplies()
        // An answer says more than "seen", and "seen" more than "got".
        val rank = listOf("got", "seen", "safe", "need_help")
        if (rank.indexOf(reply).coerceAtMost(2) >= rank.indexOf(all.optString(alertId)).coerceAtMost(2)) put("replies", all.put(alertId, reply).toString())
    }
    fun replySent(alertId: String, reply: String) = synchronized(LOCK) {
        val all = waitingReplies()
        if (all.optString(alertId) == reply) { all.remove(alertId); put("replies", all.toString()) }
    }

    fun signOut() = prefs.edit(commit = true) { listOf("token", "home", "waiting_help", "replies", "seen_alerts").forEach { remove(it) } }
    private companion object { val LOCK = Any() }
}

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        AlertCenter.makeChannels(this)
        startFirebase(this) // must be ready before a push message can wake the app
    }
    companion object {
        /** Firebase details come from the ward's server, so the same app works with and without it. */
        fun startFirebase(context: Context): Boolean {
            if (FirebaseApp.getApps(context).isNotEmpty()) return true
            val f = Store(context).firebase?.let(::JSONObject) ?: return false
            return runCatching {
                FirebaseApp.initializeApp(context, FirebaseOptions.Builder().setProjectId(f.getString("project_id")).setApplicationId(f.getString("app_id"))
                    .setApiKey(f.getString("api_key")).setGcmSenderId(f.getString("sender_id")).build())
            }.isSuccess
        }
    }
}

fun JSONArray.objects(): List<JSONObject> = List(length()) { getJSONObject(it) }
