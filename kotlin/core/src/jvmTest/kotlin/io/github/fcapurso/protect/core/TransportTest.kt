package io.github.fcapurso.protect.core

import kotlinx.coroutines.test.runTest
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.nio.file.Files
import java.security.KeyStore
import java.util.concurrent.CopyOnWriteArrayList
import java.util.function.BiFunction
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLServerSocket
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManagerFactory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/** A local TLS server with a throwaway certificate made by the JDK's keytool. Nothing leaves the machine. */
private class TlsServer(dnsName: String) : AutoCloseable {
    val requests = CopyOnWriteArrayList<String>()
    /** Protocols a client offered through ALPN. Stays empty when no client offered any. */
    val alpnOffers = CopyOnWriteArrayList<List<String>>()
    val negotiated = CopyOnWriteArrayList<String?>()
    @Volatile var response: ByteArray = ByteArray(0)

    private val keyStore: KeyStore
    private val server: SSLServerSocket
    val port: Int
    val clientFactory: javax.net.ssl.SSLSocketFactory

    init {
        val dir = Files.createTempDirectory("protect-tls").toFile()
        val file = File(dir, "keys.p12")
        val keytool = File(System.getProperty("java.home"), "bin/keytool").absolutePath
        val process = ProcessBuilder(
            keytool, "-genkeypair", "-alias", "t", "-keyalg", "RSA", "-keysize", "2048", "-validity", "2",
            "-dname", "CN=$dnsName", "-ext", "san=dns:$dnsName", "-storetype", "PKCS12",
            "-keystore", file.absolutePath, "-storepass", "changeit",
        ).redirectErrorStream(true).start()
        val output = process.inputStream.readBytes().decodeToString()
        check(process.waitFor() == 0) { "keytool failed: $output" }
        keyStore = KeyStore.getInstance("PKCS12").apply { file.inputStream().use { load(it, "changeit".toCharArray()) } }
        dir.deleteRecursively()

        val keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
            .apply { init(keyStore, "changeit".toCharArray()) }
        val trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()).apply { init(keyStore) }
        val serverContext = SSLContext.getInstance("TLS").apply { init(keys.keyManagers, null, null) }
        val clientContext = SSLContext.getInstance("TLS").apply { init(null, trust.trustManagers, null) }
        clientFactory = clientContext.socketFactory
        server = serverContext.serverSocketFactory.createServerSocket(0, 10, InetAddress.getLoopbackAddress()) as SSLServerSocket
        port = server.localPort
        Thread { acceptLoop() }.apply { isDaemon = true }.start()
    }

    private fun acceptLoop() {
        while (!server.isClosed) {
            val socket = try { server.accept() as SSLSocket } catch (e: Exception) { return }
            Thread { handle(socket) }.apply { isDaemon = true }.start()
        }
    }

    private fun handle(socket: SSLSocket) {
        try {
            socket.use {
                // Called only when the client's hello carries the ALPN extension.
                it.handshakeApplicationProtocolSelector = BiFunction { _, offered ->
                    alpnOffers.add(offered.toList())
                    ""
                }
                it.soTimeout = 10_000
                it.startHandshake()
                negotiated.add(it.applicationProtocol)
                val input = it.inputStream
                val head = ByteArrayOutputStream()
                while (!head.toString(Charsets.ISO_8859_1).endsWith("\r\n\r\n")) {
                    val b = input.read()
                    if (b < 0) return
                    head.write(b)
                }
                val text = head.toString(Charsets.ISO_8859_1)
                val length = Regex("(?i)content-length: *(\\d+)").find(text)?.groupValues?.get(1)?.toInt() ?: 0
                val body = readN(input, length)
                requests.add(text + body.decodeToString())
                it.outputStream.write(response)
                it.outputStream.flush()
            }
        } catch (e: Exception) {
            // A client that refuses the certificate ends the handshake here. The test sees the client's error.
        }
    }

    private fun readN(input: InputStream, n: Int): ByteArray {
        val out = ByteArray(n)
        var done = 0
        while (done < n) {
            val k = input.read(out, done, n - done)
            if (k < 0) break
            done += k
        }
        return out
    }

    override fun close() = server.close()
}

private fun raw(vararg lines: String, body: String = ""): ByteArray =
    (lines.joinToString("\r\n") + "\r\n\r\n" + body).encodeToByteArray()

class TransportTest {
    private val okReply = raw(
        "HTTP/1.1 200 OK",
        "Content-Type: Text/Plain; charset=utf-8",
        "Set-Cookie: SID=new; Path=/; HttpOnly",
        "Set-Cookie: HSID=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/",
        "Content-Length: 5",
        "Connection: close",
        body = "hello",
    )

    private fun request(url: String) = HttpRequest(
        url = url,
        method = "POST",
        headers = mapOf("User-Agent" to "GoogleAuth/1.4", "Content-Type" to "application/x-www-form-urlencoded", "Cookie" to "A=1"),
        body = "Token=oauth2_4%2Fmadeup".encodeToByteArray(),
    )

    private fun transports(server: TlsServer): List<Pair<String, HttpTransport>> = listOf(
        "UrlConnectionTransport" to UrlConnectionTransport(timeoutMillis = 10_000, sslSocketFactory = server.clientFactory),
        "PlainTlsTransport" to PlainTlsTransport(timeoutMillis = 10_000, sslSocketFactory = server.clientFactory),
    )

    @Test
    fun aRequestArrivesWhole_andEachSetCookieComesBackOnItsOwn() = runTest {
        TlsServer("localhost").use { server ->
            server.response = okReply
            for ((name, transport) in transports(server)) {
                server.requests.clear()
                val reply = transport.send(request("https://localhost:${server.port}/auth?x=1"))
                assertEquals(200, reply.status, name)
                assertEquals("hello", reply.body.decodeToString(), name)
                assertEquals("text/plain; charset=utf-8", reply.contentType, name)
                assertEquals(
                    listOf("SID=new; Path=/; HttpOnly", "HSID=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/"),
                    reply.setCookies, name,
                )
                val sent = server.requests.single()
                assertTrue(sent.startsWith("POST /auth?x=1 HTTP/1.1\r\n"), "$name: $sent")
                assertTrue(sent.contains("User-Agent: GoogleAuth/1.4", ignoreCase = true), "$name: $sent")
                assertTrue(sent.contains("Cookie: A=1", ignoreCase = true), "$name: $sent")
                assertTrue(sent.endsWith("\r\n\r\nToken=oauth2_4%2Fmadeup"), "$name: $sent")
            }
        }
    }

    @Test
    fun neitherTransportOffersAlpn() = runTest {
        TlsServer("localhost").use { server ->
            server.response = okReply
            for ((name, transport) in transports(server)) {
                transport.send(request("https://localhost:${server.port}/auth"))
                assertEquals(emptyList(), server.alpnOffers.toList(), "$name offered ALPN: ${server.alpnOffers}")
            }
            assertEquals(2, server.negotiated.size)
            assertTrue(server.negotiated.all { it.isNullOrEmpty() }, "${server.negotiated}")
        }
    }

    @Test
    fun theServerDoesSeeAlpnWhenAClientOffersIt() = runTest {
        // A control for the test above: the probe must be able to see an offer.
        TlsServer("localhost").use { server ->
            server.response = okReply
            val socket = server.clientFactory.createSocket("localhost", server.port) as SSLSocket
            socket.use {
                val params = it.sslParameters
                params.applicationProtocols = arrayOf("h2", "http/1.1")
                it.sslParameters = params
                it.startHandshake()
            }
            Thread.sleep(200)
            assertEquals(listOf(listOf("h2", "http/1.1")), server.alpnOffers.toList())
        }
    }

    @Test
    fun anErrorStatusStillGivesItsBody() = runTest {
        TlsServer("localhost").use { server ->
            server.response = raw("HTTP/1.1 403 Forbidden", "Content-Type: text/plain", "Content-Length: 24", body = "Error=BadAuthentication\n")
            for ((name, transport) in transports(server)) {
                val reply = transport.send(request("https://localhost:${server.port}/auth"))
                assertEquals(403, reply.status, name)
                assertEquals("Error=BadAuthentication\n", reply.body.decodeToString(), name)
            }
        }
    }

    @Test
    fun aChunkedAnswerIsJoined() = runTest {
        TlsServer("localhost").use { server ->
            server.response = raw(
                "HTTP/1.1 200 OK", "Content-Type: application/json", "Transfer-Encoding: chunked",
                body = "5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n",
            )
            for ((name, transport) in transports(server)) {
                val reply = transport.send(request("https://localhost:${server.port}/x"))
                assertEquals("hello world", reply.body.decodeToString(), name)
            }
        }
    }

    @Test
    fun anAnswerWithNoLengthEndsWhenTheServerCloses() = runTest {
        TlsServer("localhost").use { server ->
            server.response = raw("HTTP/1.1 200 OK", "Content-Type: text/plain", "Connection: close", body = "until close")
            for ((name, transport) in transports(server)) {
                assertEquals("until close", transport.send(request("https://localhost:${server.port}/x")).body.decodeToString(), name)
            }
        }
    }

    @Test
    fun aCertificateForAnotherNameIsRefused() = runTest {
        TlsServer("other.example").use { server ->
            server.response = okReply
            for ((name, transport) in transports(server)) {
                assertFailsWith<ProtectError.Network>(name) { transport.send(request("https://localhost:${server.port}/x")) }
            }
            assertTrue(server.requests.isEmpty(), "a request reached the server after a refused certificate")
        }
    }

    @Test
    fun aRefusedConnectionIsANetworkError() = runTest {
        val port = ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort }
        for (transport in listOf(UrlConnectionTransport(timeoutMillis = 2_000), PlainTlsTransport(timeoutMillis = 2_000))) {
            assertFailsWith<ProtectError.Network>(transport::class.simpleName) { transport.send(HttpRequest("https://localhost:$port/x")) }
        }
    }

    @Test
    fun plainTlsSpeaksHttpsOnly() = runTest {
        assertFailsWith<ProtectError.Network> { PlainTlsTransport().send(HttpRequest("http://localhost:1/x")) }
    }
}
