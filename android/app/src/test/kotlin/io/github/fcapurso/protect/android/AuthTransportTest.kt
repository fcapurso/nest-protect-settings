package io.github.fcapurso.protect.android

import io.github.fcapurso.protect.core.HttpReply
import io.github.fcapurso.protect.core.HttpRequest
import io.github.fcapurso.protect.core.HttpTransport
import io.github.fcapurso.protect.core.ProtectError
import kotlinx.coroutines.test.runTest
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class AuthTransportTest {
    private class Scripted(val outcome: () -> HttpReply) : HttpTransport {
        var calls = 0
        override suspend fun send(request: HttpRequest): HttpReply {
            calls++
            return outcome()
        }
    }

    private val request = HttpRequest("https://android.clients.google.com/auth", "POST")

    @Test fun theFirstTransportAnswersAndTheSecondIsNotUsed() = runTest {
        val first = Scripted { HttpReply(200, "Auth=a") }
        val second = Scripted { error("must not be called") }
        assertEquals(200, AuthTransport(first, second).send(request).status)
        assertEquals(1, first.calls)
        assertEquals(0, second.calls)
    }

    @Test fun aNetworkFailureIsSentOnceMoreWithTheSecondTransport() = runTest {
        val first = Scripted { throw ProtectError.Network("handshake refused") }
        val second = Scripted { HttpReply(200, "Auth=b") }
        assertEquals("Auth=b", AuthTransport(first, second).send(request).body.decodeToString())
        assertEquals(1, first.calls)
        assertEquals(1, second.calls)
    }

    @Test fun aSecondNetworkFailureIsNotRetriedAgain() = runTest {
        val first = Scripted { throw ProtectError.Network("one") }
        val second = Scripted { throw ProtectError.Network("two") }
        val error = assertFailsWith<ProtectError.Network> { AuthTransport(first, second).send(request) }
        assertEquals("two", error.detail)
        assertEquals(1, first.calls)
        assertEquals(1, second.calls)
    }

    @Test fun aRefusedSignInIsNotRetried() = runTest {
        val first = Scripted { throw ProtectError.SignInExpired("BadAuthentication") }
        val second = Scripted { HttpReply(200, "Auth=c") }
        assertFailsWith<ProtectError.SignInExpired> { AuthTransport(first, second).send(request) }
        assertEquals(1, first.calls)
        assertEquals(0, second.calls)
    }
}
