package io.github.fcapurso.protect.android

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import io.github.fcapurso.protect.core.Credential
import io.github.fcapurso.protect.core.JsonValue
import io.github.fcapurso.protect.core.MasterToken
import io.github.fcapurso.protect.core.SettingChange
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ProtectScreensTest {
    @get:Rule val rule = createComposeRule()

    private val madeUp = Credential.Master(MasterToken("someone@example.test", "made-up-master-token", "0123456789abcdef"))

    private fun show(backend: FakeBackend, store: CredentialStore): ProtectViewModel {
        val model = ProtectViewModel(backend.client(), store)
        rule.setContent { ProtectTheme { ProtectRoot(model) } }
        return model
    }

    @Test fun readSendOneChangeAndForget() {
        val backend = FakeBackend()
        val store = InMemoryCredentialStore(madeUp)
        show(backend, store)

        // 1. The status card and the settings come from the made-up records.
        rule.waitUntil(15_000) { rule.onAllNodesWithTag("status-card").fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithText("All clear").assertExists()
        rule.onNodeWithText("Topaz-2.33").assertExists()
        rule.onNodeWithText("3.4rc6").assertExists()
        rule.onNodeWithText("All 2 passed").assertExists()
        rule.onNodeWithTag("pathlight").assertIsOn()
        rule.onNodeWithTag("nightly-promise").assertIsOff()
        rule.onNodeWithTag("steam-check").assertIsOn()
        rule.onNodeWithTag("heads-up").assertIsOn()
        rule.onNodeWithTag("brightness").assertExists()
        rule.onNodeWithText("Nederlands").assertExists()

        // 2. Turning Pathlight off asks first and sends nothing.
        rule.onNodeWithTag("pathlight").performClick()
        rule.onNodeWithText("Send this change?").assertExists()
        rule.onNodeWithText("This uses an unofficial API. The alarm itself keeps working whatever happens here.").assertExists()
        rule.onNodeWithText("Send Pathlight off").assertExists()
        assertTrue(backend.puts().isEmpty())

        // 3. Cancel sends nothing.
        rule.onNodeWithTag("cancel").performClick()
        rule.onAllNodesWithText("Send this change?").assertCountEquals(0)
        assertTrue(backend.puts().isEmpty())

        // 4. Send sends exactly one write, with the shared expected fields, after a read.
        rule.onNodeWithTag("pathlight").performClick()
        rule.onNodeWithTag("send").performClick()
        rule.waitUntil(15_000) { rule.onAllNodesWithTag("sent-card").fetchSemanticsNodes().isNotEmpty() }
        val puts = backend.puts()
        assertEquals(1, puts.size)
        val expected = Fixtures.read("setting-changes").arrayValue!!.first {
            it["change"]!!["kind"]?.stringValue == "pathlight" && it["change"]!!["value"]?.boolValue == false
        }["fields"]
        val body = JsonValue.parse(puts.single().bodyText)
        val sent = body["objects"]!!.arrayValue!!
        assertEquals(1, sent.size)
        assertEquals("topaz.FAKESERIAL", sent[0]["object_key"]?.stringValue)
        assertEquals("MERGE", sent[0]["op"]?.stringValue)
        assertEquals(expected, sent[0]["value"])
        assertEquals(JsonValue.Object(SettingChange.Pathlight(false).fields), sent[0]["value"])
        val urls = backend.requests.map { it.url }
        val readBefore = urls.take(urls.indexOfFirst { it.endsWith("/v6/put") }).count { it.contains("app_launch") }
        assertTrue("a read comes right before the write, after the first one", readBefore >= 2)

        // 5. Forgetting the sign-in shows the sign-in screen and empties the store.
        rule.onNodeWithTag("overflow").performClick()
        rule.onNodeWithText("Forget Google sign-in").performClick()
        rule.onNodeWithText("Sign in with Google").assertExists()
        assertNull(store.load())
    }

    @Test fun theGoogleButtonWaitsForAnAtSign() {
        show(FakeBackend(), InMemoryCredentialStore())
        rule.onNodeWithTag("sign-in-google").assertIsNotEnabled()
        rule.onNodeWithTag("email").performTextInput("someone")
        rule.onNodeWithTag("sign-in-google").assertIsNotEnabled()
        rule.onNodeWithTag("email").performTextInput("@example.test")
        rule.onNodeWithTag("sign-in-google").assertIsEnabled()
    }
}
