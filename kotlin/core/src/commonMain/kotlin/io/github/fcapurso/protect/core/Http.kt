package io.github.fcapurso.protect.core

/** One HTTP call. Header names are compared without regard to case by [header]. */
class HttpRequest(
    val url: String,
    val method: String = "GET",
    val headers: Map<String, String> = emptyMap(),
    val body: ByteArray? = null,
) {
    fun header(name: String): String? = headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value

    val bodyText: String get() = body?.decodeToString() ?: ""

    override fun toString() = "$method $url"
}

/** What the client needs back from one HTTP call. */
class HttpReply(
    val status: Int,
    val body: ByteArray,
    val contentType: String = "application/json",
    /** Each Set-Cookie header on its own, unjoined. */
    val setCookies: List<String> = emptyList(),
) {
    constructor(status: Int, body: String, contentType: String = "application/json", setCookies: List<String> = emptyList()) :
        this(status, body.encodeToByteArray(), contentType, setCookies)
}

/**
 * Sends a request. Tests pass a fake. An implementation must keep no cookie store
 * of its own, because the client sends the Google cookies by hand and must see
 * every rotation, and it must return each Set-Cookie header separately.
 * Failures of the call itself are thrown as [ProtectError.Network].
 */
interface HttpTransport {
    suspend fun send(request: HttpRequest): HttpReply
}
