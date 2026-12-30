package np.suniyo.app

import android.content.Context
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

/** Small calls to the ward's server from the background part. Never on the main thread. */
object Server {
    val http: OkHttpClient = OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS)
        .pingInterval(70, TimeUnit.SECONDS).build()
    private val short = http.newBuilder().callTimeout(12, TimeUnit.SECONDS).build() // a dead network must not hold an answer back

    fun request(store: Store, path: String): Request.Builder? {
        val server = store.server ?: return null
        val token = store.token ?: return null
        return runCatching { Request.Builder().url("$server/api/app$path").header("Authorization", "Bearer $token") }.getOrNull()
    }

    /** True when the server took it, or will never take it (so trying again makes no sense). */
    private fun post(store: Store, path: String, body: JSONObject): Boolean {
        val request = request(store, path)?.post(body.toString().toRequestBody("application/json".toMediaType()))?.build() ?: return false
        return runCatching { short.newCall(request).execute().use { it.isSuccessful || it.code in listOf(400, 404) } }.getOrDefault(false)
    }

    /** Sends an answer, and every older one that is still waiting. */
    fun sendReplies(context: Context): Boolean {
        val store = Store(context)
        var all = true
        val waiting = store.waitingReplies()
        for (id in waiting.keys()) {
            val reply = waiting.getString(id)
            val done = when (reply) {
                "got", "seen" -> post(store, "/alerts/$id/$reply", JSONObject())
                else -> post(store, "/alerts/$id/reply", JSONObject().put("reply", reply))
            }
            if (done) store.replySent(id, reply) else all = false
        }
        return all
    }
    /** {"latest": {...} or null}, or null when the server did not answer. An older server does not know this question. */
    fun version(context: Context): JSONObject? {
        val request = request(Store(context), "/version")?.build() ?: return null
        return runCatching { short.newCall(request).execute().use { if (it.isSuccessful) JSONObject(it.body.string()) else null } }.getOrNull()
    }
    fun pushToken(context: Context, token: String) = post(Store(context), "/push-token", JSONObject().put("token", token))

    /** The officer's recording, kept so it also plays without network the second time. */
    fun voice(context: Context, alertId: String): File? {
        if (!Regex("[0-9a-f-]{36}").matches(alertId)) return null
        val file = File(context.cacheDir, "voice-$alertId.wav")
        if (file.length() > 0) return file
        val request = request(Store(context), "/alerts/$alertId/voice")?.build() ?: return null
        return runCatching {
            http.newCall(request).execute().use { r -> if (!r.isSuccessful) null else file.also { f -> f.outputStream().use { out -> r.body.byteStream().copyTo(out) } } }
        }.getOrNull()
    }
}
