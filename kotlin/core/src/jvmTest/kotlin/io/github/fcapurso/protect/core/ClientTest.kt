package io.github.fcapurso.protect.core

import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ClientTest {
    @Test
    fun signInReadAndRotateCookies() = runTest {
        val fake = Sample.signedInTransport()
        val client = ProtectClient(fake)
        val session = client.signIn(Sample.signIn)
        assertEquals(Session("user-1", "nest-token", "https://transport.example"), session)
        assertEquals("SID=new; SSID=s", client.rotatedCookies)

        val loaded = client.load(session)
        assertEquals("https://transport2.example", loaded.session.transportUrl)
        val alarm = assertNotNull(loaded.snapshot.alarms.firstOrNull())
        assertEquals(SpokenLanguage.Dutch, alarm.language)
        assertEquals(Brightness.Medium, alarm.brightness)
        assertEquals(true, alarm.batteryHealthy)
        assertTrue(alarm.allClear)
        assertEquals(listOf("Hallway", "Kitchen"), loaded.snapshot.rooms(alarm.structureId).map { it.name })

        val jwt = fake.request("issue_jwt")
        assertEquals("Bearer google-token", jwt.header("Authorization"))
        val google = fake.request("iframerpc")
        assertEquals("SID=old; HSID=h; SSID=s", google.header("Cookie"))
        assertEquals("XmlHttpRequest", google.header("X-Requested-With"))
    }

    @Test
    fun writeSendsOneMergeOnTheReadRevision() = runTest {
        val fake = Sample.signedInTransport()
        val client = ProtectClient(fake, nowMillis = { 1_765_563_600_000 })
        val session = client.signIn(Sample.signIn)
        val loaded = client.load(session)
        val alarm = loaded.snapshot.alarms.first()

        val result = client.apply(SettingChange.SetLanguage(SpokenLanguage.EnglishUS), alarm, loaded.session)
        assertEquals(-11L, result.revision)
        assertEquals(1_765_563_600_000L, result.storedAtMillis)

        val body = fake.body("/v6/put")
        val objects = assertNotNull(body["objects"]?.arrayValue)
        assertEquals(1, objects.size)
        val item = objects.first()
        assertEquals(JsonValue.Str("topaz.FAKESERIAL"), item["object_key"])
        assertEquals(JsonValue.Number(-12.0), item["base_object_revision"])
        assertEquals(JsonValue.Str("MERGE"), item["op"])
        assertEquals(JsonValue.obj("device_locale" to JsonValue.Str("en_US")), item["value"])
        assertEquals(JsonValue.Str("macos-user-1-1765563600000"), body["session"])
        val put = fake.requests.last()
        assertEquals("https://transport2.example/v6/put", put.url)
        assertEquals("Basic nest-token", put.header("Authorization"))
    }

    @Test
    fun theRevisionGoesOutAsAnIntegerNotADecimal() = runTest {
        val fake = Sample.signedInTransport()
        val client = ProtectClient(fake)
        val session = client.signIn(Sample.signIn)
        val loaded = client.load(session)
        client.apply(SettingChange.Pathlight(true), loaded.snapshot.alarms.first(), loaded.session)
        assertTrue(fake.request("/v6/put").bodyText.contains("\"base_object_revision\":-12"), fake.request("/v6/put").bodyText)
    }

    @Test
    fun aWriteToARecordThatIsNotAnAlarmIsRefused() = runTest {
        val client = ProtectClient(Sample.signedInTransport())
        val session = client.signIn(Sample.signIn)
        val loaded = client.load(session)
        val room = SmokeAlarm(loaded.snapshot.buckets.first { it.type == "where" })
        val error = assertFailsWith<ProtectError.FieldNotAllowed> {
            client.apply(SettingChange.Pathlight(true), room, loaded.session)
        }
        assertEquals("where.home-1", error.field)
    }

    @Test
    fun googleErrorMeansSignInExpired() = runTest {
        val fake = FakeTransport()
        fake.on("iframerpc", """{"error":"USER_LOGGED_OUT","detail":"No active session found."}""")
        val error = assertFailsWith<ProtectError> { ProtectClient(fake).signIn(Sample.signIn) }
        assertEquals(ProtectError.SignInExpired("USER_LOGGED_OUT - No active session found."), error)
    }

    @Test
    fun htmlFromGoogleMeansThrottled() = runTest {
        val fake = FakeTransport()
        fake.on("iframerpc", "<html>unusual traffic</html>", contentType = "text/html")
        val error = assertFailsWith<ProtectError> { ProtectClient(fake).signIn(Sample.signIn) }
        assertEquals(ProtectError.Throttled, error)
    }

    @Test
    fun statusCodesMapToTheSameErrors() = runTest {
        for ((status, expected) in listOf(
            429 to ProtectError.Throttled,
            503 to ProtectError.Service(503, "getting a Google access token"),
            408 to ProtectError.Service(408, "getting a Google access token"),
        )) {
            val fake = FakeTransport()
            fake.on("iframerpc", "{}", status = status)
            assertEquals(expected, assertFailsWith<ProtectError> { ProtectClient(fake).signIn(Sample.signIn) })
        }
        val fake = Sample.signedInTransport()
        fake.routes.removeAll { it.match == "issue_jwt" }
        fake.on("issue_jwt", "{}", status = 401)
        assertEquals(
            ProtectError.SignInExpired("401 while getting a service token"),
            assertFailsWith<ProtectError> { ProtectClient(fake).signIn(Sample.signIn) },
        )
    }

    @Test
    fun aDeletedCookieOnlyCountsOnceTheCallSucceeded() = runTest {
        val failing = FakeTransport()
        failing.on("iframerpc", """{"error":"x"}""", setCookies = listOf("HSID=; Max-Age=0", "SID=new"))
        val failingClient = ProtectClient(failing)
        assertFailsWith<ProtectError> { failingClient.signIn(Sample.signIn) }
        assertEquals("SID=new; HSID=h; SSID=s", failingClient.rotatedCookies)

        val ok = Sample.signedInTransport()
        val okClient = ProtectClient(ok)
        okClient.signIn(Sample.signIn)
        assertEquals("SID=new; SSID=s", okClient.rotatedCookies)
    }

    @Test
    fun checkReportsEachStep() = runTest {
        val steps = ProtectClient(Sample.signedInTransport()).check(Sample.signIn)
        assertEquals(listOf("Google sign-in", "Service session", "Read records"), steps.map { it.name })
        assertTrue(steps.all { it.passed })
        assertEquals("1 smoke alarm found", steps.last().detail)
    }

    @Test
    fun checkStopsAtFirstFailure() = runTest {
        val fake = Sample.signedInTransport()
        fake.routes.removeAll { it.match == "issue_jwt" }
        fake.on("issue_jwt", "{}", status = 404)
        val steps = ProtectClient(fake).check(Sample.signIn)
        assertEquals(listOf(true, false), steps.map { it.passed })
        assertEquals("The service answered 404 while getting a service token.", steps.last().detail)
    }

    @Test
    fun signInProblemSpotsWrongPaste() {
        assertNull(Sample.signIn.problem)
        assertNotNull(SignIn.of("https://example.com/x", "a=b").problem)
        assertNotNull(SignIn.of(Sample.signIn.issueTokenUrl, "").problem)
        assertNotNull(SignIn.of("https://accounts.google.com/other", "a=b").problem)
        assertNotNull(SignIn.of("not a url", "a=b").problem)
    }

    @Test
    fun theSessionAnswerMustHaveEveryPart() = runTest {
        val fake = Sample.signedInTransport()
        fake.routes.removeAll { it.match == "/session" }
        fake.on("/session", """{"userid":"user-1","access_token":"nest-token"}""")
        val error = assertFailsWith<ProtectError.Unexpected> { ProtectClient(fake).signIn(Sample.signIn) }
        assertEquals("the session answer lacks userid, access_token or transport_url", error.detail)
    }
}
