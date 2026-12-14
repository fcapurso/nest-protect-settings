package io.github.fcapurso.protect.android

import io.github.fcapurso.protect.core.HttpReply
import io.github.fcapurso.protect.core.HttpRequest
import io.github.fcapurso.protect.core.HttpTransport
import io.github.fcapurso.protect.core.PlainTlsTransport
import io.github.fcapurso.protect.core.ProtectError
import io.github.fcapurso.protect.core.UrlConnectionTransport

/**
 * The transport for Google's Android sign-in endpoint, which refuses connections that
 * offer ALPN. [primary] is `HttpURLConnection`, which offers none. Only when it fails
 * with [ProtectError.Network], which is what a handshake Google refused looks like, the
 * request is sent once more with [fallback], a raw TLS socket that offers none either.
 * Any other error, a refused sign-in included, is Google's answer and is not retried.
 */
class AuthTransport(
    private val primary: HttpTransport = UrlConnectionTransport(),
    private val fallback: HttpTransport = PlainTlsTransport(),
) : HttpTransport {
    override suspend fun send(request: HttpRequest): HttpReply =
        try {
            primary.send(request)
        } catch (e: ProtectError.Network) {
            fallback.send(request)
        }
}
