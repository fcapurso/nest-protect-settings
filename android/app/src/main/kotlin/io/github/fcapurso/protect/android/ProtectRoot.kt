package io.github.fcapurso.protect.android

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

/** The one screen host. Which screen shows follows the model's phase. */
@Composable
fun ProtectRoot(model: ProtectViewModel) {
    val state by model.state.collectAsState()
    var googleEmail by rememberSaveable { mutableStateOf<String?>(null) }
    var signInAgain by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(Unit) { model.start() }
    // A new phase starts the screens afresh, so "Sign in again" does not outlive a read.
    LaunchedEffect(state.phase) { if (state.phase is Phase.Ready) signInAgain = false }

    Surface(Modifier.fillMaxSize()) {
        val email = googleEmail
        when {
            email != null -> GoogleSignInScreen(
                email = email,
                onClose = { googleEmail = null },
                onToken = { token ->
                    googleEmail = null
                    model.launch { finishGoogleSignIn(email, token) }
                },
            )
            state.phase is Phase.NeedsSignIn || (state.phase is Phase.Failed && signInAgain) ->
                SignInScreen(state = state, model = model, onGoogle = { googleEmail = it })
            state.phase is Phase.Loading -> LoadingScreen()
            state.phase is Phase.Failed -> FailedScreen(
                reason = (state.phase as Phase.Failed).reason,
                onTryAgain = { model.launch { refresh() } },
                onSignInAgain = { signInAgain = true },
            )
            else -> MainScreen(state = state, model = model)
        }
    }
}

@Composable
private fun LoadingScreen() {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        CircularProgressIndicator()
        Text("Signing in and reading the alarm…")
    }
}

@Composable
private fun FailedScreen(reason: String, onTryAgain: () -> Unit, onSignInAgain: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(reason, textAlign = TextAlign.Center)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Button(onClick = onTryAgain) { Text("Try again") }
            OutlinedButton(onClick = onSignInAgain) { Text("Sign in again") }
        }
    }
}
