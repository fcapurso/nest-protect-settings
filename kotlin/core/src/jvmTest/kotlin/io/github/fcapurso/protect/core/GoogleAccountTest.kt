package io.github.fcapurso.protect.core

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class GoogleAccountTest {
    private val master = MasterToken("someone@example.com", "master-FAKE", "0123456789abcdef")

    @Test
    fun exchangeSendsTheOneTimeTokenAndKeepsTheMasterToken() = runTest {
        val auth = FakeTransport()
        auth.on("android.clients.google.com/auth", "Token=master-FAKE\nEmail=someone@example.com\n", contentType = "text/plain")
        val result = GoogleAccount.exchange("someone@example.com", "oauth2_4/madeup", "0123456789abcdef", auth)
        assertEquals(master, result)

        val request = auth.requests.first()
        assertEquals("POST", request.method)
        assertEquals("GoogleAuth/1.4", request.header("User-Agent"))
        assertEquals("identity", request.header("Accept-Encoding"))
        assertEquals("application/x-www-form-urlencoded", request.header("Content-Type"))
        assertTrue(request.bodyText.contains("Token=oauth2_4%2Fmadeup"), request.bodyText)
        assertTrue(request.bodyText.contains("ACCESS_TOKEN=1"), request.bodyText)
        assertTrue(request.bodyText.contains("Email=someone%40example.com"), request.bodyText)
    }

    @Test
    fun accessTokenAsksForTheNestServiceOnly() = runTest {
        val auth = FakeTransport()
        auth.on("android.clients.google.com/auth", "Auth=ya29.FAKE\nExpiry=1765600000\n", contentType = "text/plain")
        assertEquals("ya29.FAKE", GoogleAccount.accessToken(master, auth))
        val body = auth.requests.first().bodyText
        assertTrue(body.contains("service=oauth2%3Ahttps%3A%2F%2Fwww.googleapis.com%2Fauth%2Fnest-account"), body)
        assertTrue(body.contains("EncryptedPasswd=master-FAKE"), body)
    }

    @Test
    fun badAuthenticationMeansSignInAgain() = runTest {
        val auth = FakeTransport()
        auth.on("android.clients.google.com/auth", "Error=BadAuthentication\n", status = 403, contentType = "text/plain")
        val error = assertFailsWith<ProtectError> { GoogleAccount.accessToken(master, auth) }
        assertEquals(ProtectError.SignInExpired("BadAuthentication"), error)
    }

    @Test
    fun otherFailuresAreNamedByTheirStatus() {
        assertEquals(ProtectError.Throttled, GoogleAccount.failure(emptyMap(), 429, "x"))
        assertEquals(ProtectError.SignInExpired("403 while x"), GoogleAccount.failure(emptyMap(), 403, "x"))
        assertEquals(ProtectError.Service(500, "x"), GoogleAccount.failure(emptyMap(), 500, "x"))
        assertEquals(
            ProtectError.Unexpected("Google answered Odd while x"),
            GoogleAccount.failure(mapOf("Error" to "Odd"), 200, "x"),
        )
    }

    @Test
    fun masterTokenSignInUsesTheAuthTransportThenTheService() = runTest {
        val auth = FakeTransport()
        auth.on("android.clients.google.com/auth", "Auth=google-token\n", contentType = "text/plain")
        val service = Sample.signedInTransport()
        val client = ProtectClient(service, authTransport = auth)
        val session = client.signIn(Credential.Master(master))
        assertEquals("user-1", session.userId)
        assertEquals(1, auth.requests.size)
        assertFalse(service.requests.any { it.url.contains("android.clients.google.com") })
        assertEquals("Bearer google-token", service.request("issue_jwt").header("Authorization"))
    }

    @Test
    fun theExchangeGoesThroughTheAuthTransport() = runTest {
        val auth = FakeTransport()
        auth.on("android.clients.google.com/auth", "Token=master-FAKE\n", contentType = "text/plain")
        val service = FakeTransport()
        val token = ProtectClient(service, authTransport = auth).exchange("someone@example.com", "oauth2_4/madeup")
        assertEquals("master-FAKE", token.token)
        assertEquals(0, service.requests.size)
        assertEquals(1, auth.requests.size)
    }

    @Test
    fun credentialSurvivesStorageRoundTrip() {
        for (credential in listOf<Credential>(Credential.Master(master), Credential.Cookies(Sample.signIn))) {
            val text = Json.encodeToString(Credential.serializer(), credential)
            assertEquals(credential, Json.decodeFromString(Credential.serializer(), text))
        }
    }

    @Test
    fun androidIdIsSixteenHexCharacters() {
        val id = MasterToken.newAndroidId()
        assertEquals(16, id.length)
        assertTrue(id.all { it in '0'..'9' || it in 'a'..'f' })
        assertNotNull(id)
    }

    @Test
    fun formsAreEncodedAsUtf8PercentEscapes() {
        val body = GoogleAccount.encode(listOf("a" to "x y/é~._-")).decodeToString()
        assertEquals("a=x%20y%2F%C3%A9~._-", body)
    }

    @Test
    fun labelsNameTheKindOfSignIn() {
        assertEquals("Google account someone@example.com", Credential.Master(master).label)
        assertEquals("Pasted browser sign-in", Credential.Cookies(Sample.signIn).label)
    }
}
