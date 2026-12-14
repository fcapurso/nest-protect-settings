package io.github.fcapurso.protect.android

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.fcapurso.protect.core.CheckStep
import io.github.fcapurso.protect.core.Credential
import io.github.fcapurso.protect.core.ProtectClient
import io.github.fcapurso.protect.core.ProtectError
import io.github.fcapurso.protect.core.Session
import io.github.fcapurso.protect.core.SettingChange
import io.github.fcapurso.protect.core.SignIn
import io.github.fcapurso.protect.core.Room
import io.github.fcapurso.protect.core.SmokeAlarm
import io.github.fcapurso.protect.core.Snapshot
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** A change this app sent, kept so the screen can say what is still on its way. */
data class SentChange(val label: String, val sentAtMillis: Long, val storedAtMillis: Long)

sealed class Phase {
    data object NeedsSignIn : Phase()
    data object Loading : Phase()
    data object Ready : Phase()
    data class Failed(val reason: String) : Phase()
}

data class UiState(
    val phase: Phase = Phase.NeedsSignIn,
    val snapshot: Snapshot? = null,
    val selectedKey: String? = null,
    val sent: List<SentChange> = emptyList(),
    val checkSteps: List<CheckStep> = emptyList(),
    val checkRanAtMillis: Long? = null,
    val busy: Boolean = false,
    val message: String? = null,
) {
    /** The selected alarm, or the first one when none is selected. */
    val alarm: SmokeAlarm?
        get() {
            val snapshot = snapshot ?: return null
            return selectedKey?.let { snapshot.alarm(it) } ?: snapshot.alarms.firstOrNull()
        }

    val rooms: List<Room> get() = snapshot?.rooms(alarm?.structureId) ?: emptyList()
}

/**
 * The state of the app and what it does, ported from the Mac app's AppModel without the
 * schedule, the notifications and the login item. The actions are suspend functions so a
 * test can run them to the end. The screens start them through [launch].
 */
class ProtectViewModel(
    private val client: ProtectClient,
    private val store: CredentialStore,
    private val nowMillis: () -> Long = { System.currentTimeMillis() },
) : ViewModel() {
    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    private var credential: Credential? = store.load()

    /** True once the current credential worked, so only a working one is stored. */
    private var credentialConfirmed = credential != null

    init {
        _state.update { it.copy(phase = if (credential == null) Phase.NeedsSignIn else Phase.Loading) }
    }

    val hasSignIn: Boolean get() = credential != null

    /** Runs an action in the view model's own scope, so a turn of the screen does not cancel it. */
    fun launch(action: suspend ProtectViewModel.() -> Unit) {
        viewModelScope.launch { action() }
    }

    /** Reads the alarm once at start, when a sign-in is stored. */
    suspend fun start() {
        if (hasSignIn && state.value.snapshot == null) refresh()
    }

    fun selectAlarm(key: String) = _state.update { it.copy(selectedKey = key) }

    fun dismissMessage() = _state.update { it.copy(message = null) }

    // Sign in

    /** Called with the one-time token Google's page left. */
    suspend fun finishGoogleSignIn(email: String, oauthToken: String) {
        _state.update { it.copy(busy = true) }
        try {
            val master = client.exchange(email.trim(), oauthToken)
            _state.update { it.copy(busy = false) }
            tryCredential(Credential.Master(master))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(busy = false, message = describe(e)) }
        }
    }

    suspend fun saveSignIn(issueTokenUrl: String, cookies: String) {
        val candidate = SignIn.of(issueTokenUrl, cookies)
        val problem = candidate.problem
        if (problem != null) {
            _state.update { it.copy(message = problem) }
            return
        }
        tryCredential(Credential.Cookies(candidate))
    }

    /** Uses a new credential, and keeps it only if reading the alarm works with it. */
    private suspend fun tryCredential(candidate: Credential) {
        val previous = credential
        credential = candidate
        credentialConfirmed = false
        refresh()
        val phase = state.value.phase
        val working = credential
        if (phase is Phase.Ready && working != null) {
            credentialConfirmed = true
            store.save(working)
            _state.update { it.copy(message = null) }
        } else {
            credential = previous
            credentialConfirmed = previous != null
            _state.update {
                it.copy(
                    message = (phase as? Phase.Failed)?.reason ?: it.message,
                    phase = if (previous == null) Phase.NeedsSignIn else it.phase,
                )
            }
        }
    }

    fun forgetSignIn() {
        store.delete()
        credential = null
        credentialConfirmed = false
        _state.update { it.copy(snapshot = null, phase = Phase.NeedsSignIn, sent = emptyList(), checkSteps = emptyList()) }
    }

    // Read and write

    suspend fun refresh() {
        val current = credential
        if (current == null) {
            _state.update { it.copy(phase = Phase.NeedsSignIn) }
            return
        }
        _state.update { it.copy(busy = true, phase = if (it.snapshot == null) Phase.Loading else it.phase) }
        try {
            val session = openSession(current)
            val loaded = client.load(session)
            _state.update { it.copy(snapshot = loaded.snapshot, phase = Phase.Ready) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(phase = Phase.Failed(describe(e))) }
        } finally {
            _state.update { it.copy(busy = false) }
        }
    }

    /** Sends one change, built on a read taken just before. */
    suspend fun apply(change: SettingChange) {
        val current = credential ?: return
        val key = state.value.alarm?.id ?: return
        _state.update { it.copy(busy = true) }
        try {
            val session: Session = openSession(current)
            val fresh = client.load(session)
            val target = fresh.snapshot.alarm(key) ?: throw ProtectError.DeviceNotFound
            val result = client.apply(change, target, fresh.session)
            val sentAt = nowMillis()
            val after = client.load(fresh.session)
            _state.update {
                it.copy(
                    sent = listOf(SentChange(change.label, sentAt, result.storedAtMillis)) + it.sent,
                    snapshot = after.snapshot,
                    message = "Saved: ${change.label}. The alarm picks it up when it next checks in, " +
                        "which can take up to 24 hours.",
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(message = describe(e)) }
        } finally {
            _state.update { it.copy(busy = false) }
        }
    }

    suspend fun runCheck() {
        val current = credential ?: return
        _state.update { it.copy(busy = true) }
        try {
            val steps = client.check(current)
            _state.update { it.copy(checkSteps = steps, checkRanAtMillis = nowMillis()) }
            saveRotatedCookies()
        } finally {
            _state.update { it.copy(busy = false) }
        }
    }

    /** A fresh session for every action: the app runs now and then, so a stale token is the greater cost. */
    private suspend fun openSession(credential: Credential): Session {
        val opened = client.signIn(credential)
        saveRotatedCookies()
        return opened
    }

    /** Google rotates some cookies on each pasted sign-in. Saving them keeps the next one working. */
    private fun saveRotatedCookies() {
        val current = credential as? Credential.Cookies ?: return
        val rotated = client.rotatedCookies ?: return
        if (rotated == current.signIn.cookies) return
        val updated = Credential.Cookies(current.signIn.copy(cookies = rotated))
        credential = updated
        if (credentialConfirmed) store.save(updated)
    }

    private fun describe(e: Exception): String = e.message ?: e.toString()
}
