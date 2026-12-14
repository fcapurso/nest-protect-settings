package io.github.fcapurso.protect.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLSocketFactory

/**
 * The transport for every host, on the JVM and on Android, built on `HttpURLConnection`.
 *
 * It installs no cookie handler and reads no cookie from a store: the client sends the
 * Google cookies by hand. Each Set-Cookie header is returned on its own, never joined.
 *
 * It never sets application protocols. `HttpsURLConnection` offers no ALPN, which is what
 * Google's Android sign-in endpoint needs (spike findings, 13 December 2026). Do not swap
 * it for a client that offers `h2`. If a platform ever offers ALPN here, use
 * [PlainTlsTransport] for that host.
 *
 * A process-wide `CookieHandler`, if some other code installed one, would still be used by
 * `HttpURLConnection`. The apps install none.
 *
 * [sslSocketFactory] is for tests that talk to a server with its own certificate.
 */
class UrlConnectionTransport(
    private val timeoutMillis: Int = 30_000,
    private val sslSocketFactory: SSLSocketFactory? = null,
) : HttpTransport {

    override suspend fun send(request: HttpRequest): HttpReply = withContext(Dispatchers.IO) {
        try {
            sendBlocking(request)
        } catch (e: ProtectError) {
            throw e
        } catch (e: IOException) {
            throw ProtectError.Network(e.message ?: e.javaClass.simpleName)
        } catch (e: RuntimeException) {
            throw ProtectError.Network(e.message ?: e.javaClass.simpleName)
        }
    }

    private fun sendBlocking(request: HttpRequest): HttpReply {
        val connection = URL(request.url).openConnection() as HttpURLConnection
        try {
            if (connection is HttpsURLConnection && sslSocketFactory != null) {
                connection.sslSocketFactory = sslSocketFactory
            }
            connection.requestMethod = request.method
            connection.connectTimeout = timeoutMillis
            connection.readTimeout = timeoutMillis
            connection.useCaches = false
            for ((name, value) in request.headers) connection.setRequestProperty(name, value)
            if (request.header("Accept-Encoding") == null) connection.setRequestProperty("Accept-Encoding", "identity")
            val body = request.body
            if (body != null) {
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(body.size)
                connection.outputStream.use { it.write(body) }
            }

            val status = connection.responseCode
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            val bytes = stream?.use { it.readBytes() } ?: ByteArray(0)
            // By index, in the order on the wire. `headerFields` can list repeated headers
            // in reverse on some JDKs, and a later Set-Cookie for a name must win.
            val setCookies = ArrayList<String>()
            var index = 1
            while (true) {
                val key = connection.getHeaderFieldKey(index)
                val value = connection.getHeaderField(index)
                if (key == null && value == null) break
                if (key != null && value != null && key.equals("Set-Cookie", ignoreCase = true)) setCookies.add(value)
                index++
            }
            return HttpReply(
                status = status,
                body = bytes,
                contentType = (connection.contentType ?: "").lowercase(),
                setCookies = setCookies,
            )
        } finally {
            connection.disconnect()
        }
    }
}
