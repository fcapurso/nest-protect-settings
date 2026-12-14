package io.github.fcapurso.protect.android

import androidx.test.platform.app.InstrumentationRegistry
import io.github.fcapurso.protect.core.HttpReply
import io.github.fcapurso.protect.core.HttpRequest
import io.github.fcapurso.protect.core.HttpTransport
import io.github.fcapurso.protect.core.JsonValue
import io.github.fcapurso.protect.core.ProtectClient
import io.github.fcapurso.protect.core.ProtectError
import java.util.concurrent.CopyOnWriteArrayList

/** The shared made-up test files, packed into the test APK's assets from fixtures/core. */
object Fixtures {
    fun read(name: String): JsonValue {
        val assets = InstrumentationRegistry.getInstrumentation().context.assets
        return JsonValue.parse(assets.open("$name.json").use { it.readBytes().decodeToString() })
    }
}

/** Answers every call from the shared made-up records. Nothing here reaches Google or Nest. */
class FakeBackend : HttpTransport {
    val requests = CopyOnWriteArrayList<HttpRequest>()

    private val records = Fixtures.read("records")["answer"]!!.toJson()
    private val mergeBody = Fixtures.read("merge-body")
    private val nowMillis: Long = mergeBody["nowMillis"]!!.longValue!!

    override suspend fun send(request: HttpRequest): HttpReply {
        requests.add(request)
        val url = request.url
        return when {
            // A master credential first asks Google's Android endpoint for an access token.
            url.contains("android.clients.google.com/auth") ->
                if (request.bodyText.contains("ac2dm")) HttpReply(200, "Token=made-up-master\n", "text/plain")
                else HttpReply(200, "Auth=made-up-access\n", "text/plain")
            url.contains("iframerpc") -> HttpReply(200, mergeBody["answers"]!!["iframerpc"]!!.toJson())
            url.contains("issue_jwt") -> HttpReply(200, mergeBody["answers"]!!["issue_jwt"]!!.toJson())
            url.endsWith("/session") -> HttpReply(200, mergeBody["answers"]!!["session"]!!.toJson())
            url.contains("app_launch") -> HttpReply(200, records)
            url.endsWith("/v6/put") -> HttpReply(200, mergeBody["answers"]!!["put"]!!.toJson())
            else -> throw ProtectError.Network("no fake route for $url")
        }
    }

    fun client() = ProtectClient(transport = this, nowMillis = { nowMillis }, sessionPrefix = "android")

    fun puts(): List<HttpRequest> = requests.filter { it.url.endsWith("/v6/put") }
}
