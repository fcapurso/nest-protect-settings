package io.github.fcapurso.protect.android

import io.github.fcapurso.protect.core.HttpReply
import io.github.fcapurso.protect.core.HttpRequest
import io.github.fcapurso.protect.core.HttpTransport
import io.github.fcapurso.protect.core.JsonValue
import io.github.fcapurso.protect.core.ProtectClient
import io.github.fcapurso.protect.core.ProtectError
import java.io.File

/** The shared made-up test files, found from the Gradle project directory (android/app). */
object Fixtures {
    private val folder = File("../../fixtures/core")

    fun read(name: String): JsonValue {
        val file = File(folder, "$name.json")
        check(file.isFile) { "missing shared test file ${file.absolutePath}" }
        return JsonValue.parse(file.readText())
    }
}

/**
 * Answers every call from the shared made-up records. Nothing here reaches Google or Nest.
 * [failRecords] makes the records call fail, as a service that answers 500.
 */
class FakeBackend : HttpTransport {
    val requests = ArrayList<HttpRequest>()
    var failRecords = false
    var iframeCookies: List<String> = emptyList()

    private val records = Fixtures.read("records")["answer"]!!.toJson()
    private val mergeBody = Fixtures.read("merge-body")
    val nowMillis: Long = mergeBody["nowMillis"]!!.longValue!!

    override suspend fun send(request: HttpRequest): HttpReply {
        requests.add(request)
        val url = request.url
        return when {
            url.contains("android.clients.google.com/auth") ->
                if (request.bodyText.contains("ac2dm")) HttpReply(200, "Token=master-token\n", "text/plain")
                else HttpReply(200, "Auth=google-token\n", "text/plain")
            url.contains("iframerpc") ->
                HttpReply(200, mergeBody["answers"]!!["iframerpc"]!!.toJson(), setCookies = iframeCookies)
            url.contains("issue_jwt") -> HttpReply(200, mergeBody["answers"]!!["issue_jwt"]!!.toJson())
            url.endsWith("/session") -> HttpReply(200, mergeBody["answers"]!!["session"]!!.toJson())
            url.contains("app_launch") -> if (failRecords) HttpReply(500, "{}") else HttpReply(200, records)
            url.endsWith("/v6/put") -> HttpReply(200, mergeBody["answers"]!!["put"]!!.toJson())
            else -> throw ProtectError.Network("no fake route for $url")
        }
    }

    fun client() = ProtectClient(transport = this, nowMillis = { nowMillis }, sessionPrefix = "android")

    fun puts(): List<HttpRequest> = requests.filter { it.url.endsWith("/v6/put") }
}
