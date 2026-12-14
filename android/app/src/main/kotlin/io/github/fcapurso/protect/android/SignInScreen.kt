package io.github.fcapurso.protect.android

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.systemBarsPadding

/** The same words as the Mac's sign-in view. */
@Composable
fun SignInScreen(state: UiState, model: ProtectViewModel, onGoogle: (String) -> Unit) {
    var email by rememberSaveable { mutableStateOf("") }
    var showPaste by rememberSaveable { mutableStateOf(false) }
    var issueTokenUrl by rememberSaveable { mutableStateOf("") }
    var cookies by rememberSaveable { mutableStateOf("") }

    Column(
        Modifier.systemBarsPadding().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Sign in", style = MaterialTheme.typography.headlineMedium)
        Text(
            "Settings for Nest Protect, not affiliated with Google.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text("Sign in with the Google account your smoke alarm is in. You do this once. The app then stays signed in until you change your Google password.")
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Google email address") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            modifier = Modifier.fillMaxWidth().testTag("email"),
        )
        Button(
            onClick = { onGoogle(email.trim()) },
            enabled = !state.busy && email.contains("@"),
            modifier = Modifier.fillMaxWidth().testTag("sign-in-google"),
        ) { Text("Sign in with Google") }
        state.message?.let {
            Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("sign-in-message"))
        }
        Text(
            "Google's own page opens in a window. If it asks who will use this device, choose that you will, then agree. The page may then keep spinning, which is expected: the app closes it.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        TextButton(onClick = { showPaste = !showPaste }) {
            Text("Other way: paste values from a browser")
        }
        if (showPaste) {
            Text(
                "Use this only if Google sign-in above fails. See the README for where to find these two values.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedTextField(
                value = issueTokenUrl,
                onValueChange = { issueTokenUrl = it },
                label = { Text("issue_token URL") },
                minLines = 2,
                maxLines = 4,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = cookies,
                onValueChange = { cookies = it },
                label = { Text("cookies") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = { model.launch { saveSignIn(issueTokenUrl, cookies) } },
                enabled = !state.busy && issueTokenUrl.isNotEmpty() && cookies.isNotEmpty(),
            ) { Text("Sign in with pasted values") }
        }
    }
}
