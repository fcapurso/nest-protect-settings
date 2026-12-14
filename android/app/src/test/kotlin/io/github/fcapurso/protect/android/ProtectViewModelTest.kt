package io.github.fcapurso.protect.android

import io.github.fcapurso.protect.core.Credential
import io.github.fcapurso.protect.core.JsonValue
import io.github.fcapurso.protect.core.MasterToken
import io.github.fcapurso.protect.core.SettingChange
import io.github.fcapurso.protect.core.SignIn
import kotlinx.coroutines.test.runTest
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ProtectViewModelTest {
    private val backend = FakeBackend()
    private val cookies = Credential.Cookies(
        SignIn.of("https://accounts.google.com/o/oauth2/iframerpc?action=issueToken", "SID=old; HSID=h"),
    )
    private val master = Credential.Master(MasterToken("someone@example.test", "made-up-master", "0123456789abcdef"))

    private fun model(store: CredentialStore = InMemoryCredentialStore()) =
        ProtectViewModel(backend.client(), store, nowMillis = { backend.nowMillis })

    @Test fun withoutAStoredSignInTheAppAsksForOne() {
        assertEquals(Phase.NeedsSignIn, model().state.value.phase)
    }

    @Test fun withAStoredSignInTheAppStartsLoadingThenReads() = runTest {
        val model = model(InMemoryCredentialStore(master))
        assertEquals(Phase.Loading, model.state.value.phase)
        model.start()
        val state = model.state.value
        assertEquals(Phase.Ready, state.phase)
        assertEquals("topaz.FAKESERIAL", state.alarm?.id)
        assertEquals(listOf("Hallway", "Kitchen"), state.rooms.map { it.name })
        assertEquals(false, state.busy)
    }

    @Test fun googleSignInKeepsTheMasterTokenOnlyAfterAReadWorked() = runTest {
        val store = InMemoryCredentialStore()
        val model = model(store)
        model.finishGoogleSignIn("  someone@example.test ", "one-time-token")
        assertEquals(Phase.Ready, model.state.value.phase)
        val saved = assertIs<Credential.Master>(store.load())
        assertEquals("someone@example.test", saved.masterToken.email)
        assertEquals("master-token", saved.masterToken.token)
        assertNull(model.state.value.message)
    }

    @Test fun aFailedFirstReadKeepsNothingAndAsksAgain() = runTest {
        backend.failRecords = true
        val store = InMemoryCredentialStore()
        val model = model(store)
        model.finishGoogleSignIn("someone@example.test", "one-time-token")
        assertEquals(Phase.NeedsSignIn, model.state.value.phase)
        assertNull(store.load())
        assertTrue(model.state.value.message!!.contains("500"), model.state.value.message)
    }

    @Test fun aFailedNewSignInPutsThePreviousOneBack() = runTest {
        val store = InMemoryCredentialStore(cookies)
        val model = model(store)
        backend.failRecords = true
        model.finishGoogleSignIn("someone@example.test", "one-time-token")
        assertEquals(cookies, store.load())
        assertTrue(model.hasSignIn)
        assertIs<Phase.Failed>(model.state.value.phase)
    }

    @Test fun aBadPastedSignInIsRefusedBeforeAnyCall() = runTest {
        val model = model()
        model.saveSignIn("https://example.com/x", "SID=a")
        assertEquals("The issue_token URL should start with https://accounts.google.com", model.state.value.message)
        assertTrue(backend.requests.isEmpty())
    }

    @Test fun aPastedSignInWorks() = runTest {
        val store = InMemoryCredentialStore()
        val model = model(store)
        model.saveSignIn(cookies.signIn.issueTokenUrl + "\n", " SID=old; HSID=h ")
        assertEquals(Phase.Ready, model.state.value.phase)
        assertEquals(cookies, store.load())
    }

    @Test fun rotatedCookiesAreSavedAfterAWorkingSignIn() = runTest {
        backend.iframeCookies = listOf("SID=new; Domain=.google.com; Path=/")
        val store = InMemoryCredentialStore(cookies)
        val model = model(store)
        model.refresh()
        val saved = assertIs<Credential.Cookies>(store.load())
        assertEquals("SID=new; HSID=h", saved.signIn.cookies)
    }

    @Test fun aFailedReadShowsTheReason() = runTest {
        val model = model(InMemoryCredentialStore(master))
        backend.failRecords = true
        model.refresh()
        val phase = assertIs<Phase.Failed>(model.state.value.phase)
        assertEquals("The service answered 500 while reading the records.", phase.reason)
        assertEquals(false, model.state.value.busy)
    }

    @Test fun applyReadsThenSendsExactlyTheChangeThenReadsAgain() = runTest {
        val model = model(InMemoryCredentialStore(master))
        model.start()
        val before = backend.requests.size
        model.apply(SettingChange.Pathlight(false))

        val after = backend.requests.drop(before).map { it.url.substringAfterLast('/') }
        val putAt = after.indexOf("put")
        assertTrue(after.take(putAt).contains("app_launch"), "a read comes before the write: $after")
        assertTrue(after.drop(putAt + 1).contains("app_launch"), "a read follows the write: $after")

        val puts = backend.puts()
        assertEquals(1, puts.size)
        val body = JsonValue.parse(puts.single().bodyText)
        assertEquals("android-user-1-${backend.nowMillis}", body["session"]?.stringValue)
        val objects = body["objects"]!!.arrayValue!!
        assertEquals(1, objects.size)
        assertEquals("topaz.FAKESERIAL", objects[0]["object_key"]?.stringValue)
        assertEquals("MERGE", objects[0]["op"]?.stringValue)
        assertEquals(JsonValue.Object(SettingChange.Pathlight(false).fields), objects[0]["value"])
        assertEquals(-12L, objects[0]["base_object_revision"]?.longValue)

        val state = model.state.value
        assertEquals(listOf("Pathlight off"), state.sent.map { it.label })
        assertEquals(
            "Saved: Pathlight off. The alarm picks it up when it next checks in, which can take up to 24 hours.",
            state.message,
        )
        assertEquals(false, state.busy)
    }

    @Test fun theSharedChangesKeepTheirFieldsAndLabels() = runTest {
        val cases = Fixtures.read("setting-changes").arrayValue!!
        assertTrue(cases.isNotEmpty())
        for (case in cases) {
            val change = changeOf(case["change"]!!)
            assertEquals(case["label"]?.stringValue, change.label)
            assertEquals(case["fields"], JsonValue.Object(change.fields), change.label)
        }
    }

    @Test fun aFailedWriteSaysSoAndRecordsNothing() = runTest {
        val model = model(InMemoryCredentialStore(master))
        model.start()
        backend.failRecords = true
        model.apply(SettingChange.Pathlight(false))
        assertTrue(model.state.value.sent.isEmpty())
        assertTrue(backend.puts().isEmpty())
        assertTrue(model.state.value.message!!.contains("500"))
    }

    @Test fun forgettingEmptiesTheStoreAndAsksForASignIn() = runTest {
        val store = InMemoryCredentialStore(master)
        val model = model(store)
        model.start()
        model.forgetSignIn()
        assertNull(store.load())
        assertEquals(Phase.NeedsSignIn, model.state.value.phase)
        assertNull(model.state.value.snapshot)
        assertEquals(false, model.hasSignIn)
    }

    @Test fun theApiCheckRunsEachStepAndStamps() = runTest {
        val model = model(InMemoryCredentialStore(master))
        model.runCheck()
        val state = model.state.value
        assertEquals(listOf("Google sign-in", "Service session", "Read records"), state.checkSteps.map { it.name })
        assertTrue(state.checkSteps.all { it.passed })
        assertEquals(backend.nowMillis, state.checkRanAtMillis)
    }

    private fun changeOf(json: JsonValue): SettingChange {
        val value = json["value"]!!
        return when (json["kind"]?.stringValue) {
            "pathlight" -> SettingChange.Pathlight(value.boolValue!!)
            "nightlyPromise" -> SettingChange.NightlyPromise(value.boolValue!!)
            "brightness" -> SettingChange.SetBrightness(io.github.fcapurso.protect.core.Brightness.fromRaw(value.intValue!!)!!)
            "steamCheck" -> SettingChange.SteamCheck(value.boolValue!!)
            "headsUp" -> SettingChange.HeadsUp(value.boolValue!!)
            "language" -> SettingChange.SetLanguage(io.github.fcapurso.protect.core.SpokenLanguage.fromRaw(value.stringValue!!)!!)
            "room" -> SettingChange.Room(value.stringValue!!)
            else -> error("unknown kind in the shared file")
        }
    }
}
