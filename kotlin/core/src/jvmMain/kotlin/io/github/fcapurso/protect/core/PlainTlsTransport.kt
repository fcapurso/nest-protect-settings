package io.github.fcapurso.protect.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetSocketAddress
import java.net.URI
import java.util.zip.GZIPInputStream
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * The fallback for Google's Android sign-in endpoint: one HTTP/1.1 request over a raw
 * `SSLSocket`, `Connection: close`, no redirects, no cookie handling. It sets no
 * application protocols, so the handshake carries no ALPN extension, and it checks the
 * server's name against its certificate.
 *
 * It speaks `https` only. [sslSocketFactory] is for tests that talk to a server with
 * its own certificate.
 */
class PlainTlsTransport(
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
        val uri = URI(request.url)
        if (uri.scheme != "https") throw ProtectError.Network("only https is supported, not ${uri.scheme}")
        val host = uri.host ?: throw ProtectError.Network("no host in ${request.url}")
        val port = if (uri.port > 0) uri.port else 443
        val path = (uri.rawPath?.ifEmpty { "/" } ?: "/") + (uri.rawQuery?.let { "?$it" } ?: "")

        val factory = sslSocketFactory ?: (SSLSocketFactory.getDefault() as SSLSocketFactory)
        val plain = java.net.Socket()
        plain.connect(InetSocketAddress(host, port), timeoutMillis)
        val socket = factory.createSocket(plain, host, port, true) as SSLSocket
        socket.use {
            it.soTimeout = timeoutMillis
            val params = it.sslParameters
            // Checks the certificate against the host name. The default socket does not.
            params.endpointIdentificationAlgorithm = "HTTPS"
            it.sslParameters = params
            it.startHandshake()

            val head = StringBuilder()
            head.append("${request.method} $path HTTP/1.1\r\n")
            head.append("Host: ").append(if (uri.port > 0 && uri.port != 443) "$host:$port" else host).append("\r\n")
            head.append("Connection: close\r\n")
            val skipped = setOf("host", "connection", "content-length")
            for ((name, value) in request.headers) {
                if (name.lowercase() in skipped) continue
                head.append(name).append(": ").append(value).append("\r\n")
            }
            if (request.header("Accept-Encoding") == null) head.append("Accept-Encoding: identity\r\n")
            val body = request.body
            if (body != null) head.append("Content-Length: ${body.size}\r\n")
            head.append("\r\n")

            val out = it.outputStream
            out.write(head.toString().encodeToByteArray())
            if (body != null) out.write(body)
            out.flush()

            return readReply(it.inputStream.buffered(), request.method)
        }
    }

    private fun readLine(input: InputStream): String? {
        val line = ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b < 0) return if (line.size() == 0) null else line.toString(Charsets.ISO_8859_1)
            if (b == '\n'.code) break
            line.write(b)
        }
        return line.toString(Charsets.ISO_8859_1).trimEnd('\r')
    }

    private fun readReply(input: InputStream, method: String): HttpReply {
        val statusLine = readLine(input) ?: throw ProtectError.Network("the connection closed before an answer")
        val status = statusLine.split(' ').getOrNull(1)?.toIntOrNull()
            ?: throw ProtectError.Unexpected("no HTTP status line")
        val headers = ArrayList<Pair<String, String>>()
        while (true) {
            val line = readLine(input) ?: break
            if (line.isEmpty()) break
            val colon = line.indexOf(':')
            if (colon > 0) headers.add(line.substring(0, colon).trim() to line.substring(colon + 1).trim())
        }
        fun header(name: String) = headers.firstOrNull { it.first.equals(name, ignoreCase = true) }?.second

        val bodyAllowed = method != "HEAD" && status != 204 && status != 304 && status !in 100..199
        var body = ByteArray(0)
        if (bodyAllowed) {
            val chunked = header("Transfer-Encoding")?.lowercase()?.contains("chunked") == true
            val length = header("Content-Length")?.toLongOrNull()
            body = when {
                chunked -> readChunked(input)
                length != null -> readExactly(input, length)
                else -> input.readBytes()
            }
            if (header("Content-Encoding")?.lowercase() == "gzip") {
                body = GZIPInputStream(body.inputStream()).use { it.readBytes() }
            }
        }
        return HttpReply(
            status = status,
            body = body,
            contentType = (header("Content-Type") ?: "").lowercase(),
            setCookies = headers.filter { it.first.equals("Set-Cookie", ignoreCase = true) }.map { it.second },
        )
    }

    private fun readExactly(input: InputStream, length: Long): ByteArray {
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        var left = length
        while (left > 0) {
            val n = input.read(buffer, 0, minOf(buffer.size.toLong(), left).toInt())
            if (n < 0) throw ProtectError.Network("the connection closed in the middle of the answer")
            out.write(buffer, 0, n)
            left -= n
        }
        return out.toByteArray()
    }

    private fun readChunked(input: InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        while (true) {
            val sizeLine = readLine(input) ?: throw ProtectError.Network("the connection closed in the middle of the answer")
            val size = sizeLine.substringBefore(';').trim().toLongOrNull(16)
                ?: throw ProtectError.Unexpected("bad chunk size")
            if (size == 0L) {
                // Trailers, up to the blank line.
                while (true) {
                    val trailer = readLine(input)
                    if (trailer == null || trailer.isEmpty()) break
                }
                return out.toByteArray()
            }
            out.write(readExactly(input, size))
            readLine(input)
        }
    }
}
