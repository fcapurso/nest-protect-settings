package io.github.fcapurso.protect.android

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.fcapurso.protect.core.Brightness
import io.github.fcapurso.protect.core.SettingChange
import io.github.fcapurso.protect.core.SmokeAlarm
import io.github.fcapurso.protect.core.SpokenLanguage

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainScreen(state: UiState, model: ProtectViewModel) {
    val snackbar = remember { SnackbarHostState() }
    var menuOpen by remember { mutableStateOf(false) }
    val dates = remember { DateTexts() }

    // The snackbar shows the message until it times out or is dismissed, then the model drops it.
    LaunchedEffect(state.message) {
        val message = state.message ?: return@LaunchedEffect
        snackbar.showSnackbar(message)
        model.dismissMessage()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Protect") },
                actions = {
                    if (state.busy) {
                        CircularProgressIndicator(Modifier.padding(end = 12.dp).size(24.dp), strokeWidth = 2.dp)
                    } else {
                        TextButton(onClick = { model.launch { refresh() } }, modifier = Modifier.testTag("refresh")) { Text("Refresh") }
                    }
                    Box {
                        TextButton(onClick = { menuOpen = true }, modifier = Modifier.testTag("overflow")) { Text("More") }
                        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                            DropdownMenuItem(
                                text = { Text("Forget Google sign-in") },
                                onClick = {
                                    menuOpen = false
                                    model.forgetSignIn()
                                },
                            )
                        }
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        Column(
            Modifier.padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            val snapshot = state.snapshot
            if (snapshot != null && snapshot.alarms.size > 1) {
                AlarmPicker(state, model)
            }
            val alarm = state.alarm
            if (alarm != null) {
                val roomName = state.rooms.firstOrNull { it.id == alarm.roomId }?.name
                StatusCard(alarm, roomName, dates)
                SettingsCard(state, alarm, model, dates)
            } else {
                Text("No smoke alarm found in this account.")
            }
            if (state.sent.isNotEmpty()) SentCard(state, dates)
            CheckCard(state, model, dates)
        }
    }
}

@Composable
private fun AlarmPicker(state: UiState, model: ProtectViewModel) {
    val snapshot = state.snapshot ?: return
    val options = snapshot.alarms.map { alarm ->
        val room = snapshot.rooms(alarm.structureId).firstOrNull { it.id == alarm.roomId }?.name
        alarm.id to (room ?: alarm.model ?: "Alarm")
    }
    val current = state.alarm?.id
    ChoiceRow(
        title = "Alarm",
        value = options.firstOrNull { it.first == current }?.second,
        options = options.map { it.second },
        enabled = !state.busy,
        tag = "alarm-picker",
        onChoose = { index -> model.selectAlarm(options[index].first) },
    )
}

@Composable
private fun SectionTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(bottom = 4.dp))
}

@Composable
private fun StatusCard(alarm: SmokeAlarm, roomName: String?, dates: DateTexts) {
    Card(Modifier.fillMaxWidth().testTag("status-card")) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SectionTitle("Status (read only)")
            for (row in statusRows(alarm, roomName, dates)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(row.title, Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(row.value, Modifier.weight(1f), textAlign = TextAlign.End)
                }
            }
        }
    }
}

@Composable
private fun SettingsCard(state: UiState, alarm: SmokeAlarm, model: ProtectViewModel, dates: DateTexts) {
    var pending by remember { mutableStateOf<SettingChange?>(null) }
    val enabled = !state.busy

    Card(Modifier.fillMaxWidth().testTag("settings-card")) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SectionTitle("Settings")
            SwitchRow("Pathlight", alarm.pathlight, "Lights the way when you walk by in the dark.", enabled, "pathlight") {
                pending = SettingChange.Pathlight(it)
            }
            SwitchRow("Nightly Promise", alarm.nightlyPromise, "A short green glow when the lights go off, to show all is well.", enabled, "nightly-promise") {
                pending = SettingChange.NightlyPromise(it)
            }
            ChoiceRow(
                title = "Brightness",
                value = alarm.brightness?.label,
                options = Brightness.entries.map { it.label },
                enabled = enabled,
                tag = "brightness",
            ) { index ->
                val level = Brightness.entries[index]
                if (level != alarm.brightness) pending = SettingChange.SetBrightness(level)
            }
            SwitchRow("Steam Check", alarm.steamCheck, "Fewer false alarms from shower steam.", enabled, "steam-check") {
                pending = SettingChange.SteamCheck(it)
            }
            SwitchRow("Heads-Up", alarm.headsUp, "A spoken early warning before the full alarm.", enabled, "heads-up") {
                pending = SettingChange.HeadsUp(it)
            }
            ChoiceRow(
                title = "Spoken language",
                value = alarm.language?.label,
                options = SpokenLanguage.entries.map { it.label },
                enabled = enabled,
                tag = "language",
            ) { index ->
                val language = SpokenLanguage.entries[index]
                if (language != alarm.language) pending = SettingChange.SetLanguage(language)
            }
            val rooms = state.rooms
            if (rooms.isNotEmpty()) {
                ChoiceRow(
                    title = "Room",
                    value = rooms.firstOrNull { it.id == alarm.roomId }?.name,
                    options = rooms.map { it.name },
                    enabled = enabled,
                    tag = "room",
                ) { index ->
                    val room = rooms[index]
                    if (room.id != alarm.roomId) pending = SettingChange.Room(room.id)
                }
            }
            val readAt = state.snapshot?.fetchedAtMillis?.let { dates.time(it) } ?: "now"
            Text(
                "Values are what the server holds, read $readAt. The alarm picks up a change when it next checks in, which can take up to 24 hours.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }

    pending?.let { change ->
        AlertDialog(
            onDismissRequest = { pending = null },
            title = { Text("Send this change?") },
            text = { Text("This uses an unofficial API. The alarm itself keeps working whatever happens here.") },
            confirmButton = {
                TextButton(
                    onClick = {
                        pending = null
                        model.launch { apply(change) }
                    },
                    modifier = Modifier.testTag("send"),
                ) { Text("Send ${change.label}") }
            },
            dismissButton = {
                TextButton(onClick = { pending = null }, modifier = Modifier.testTag("cancel")) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun SwitchRow(title: String, value: Boolean?, help: String, enabled: Boolean, tag: String, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().testTag(tag).toggleable(
            value = value ?: false,
            enabled = enabled,
            role = Role.Switch,
            onValueChange = onChange,
        ).padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(title)
            Text(
                if (value == null) "Unknown on the server" else help,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Switch(checked = value ?: false, onCheckedChange = null, enabled = enabled)
    }
}

@Composable
private fun ChoiceRow(title: String, value: String?, options: List<String>, enabled: Boolean, tag: String, onChoose: (Int) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().testTag(tag).clickable(enabled = enabled, role = Role.DropdownList) { open = true }.padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(title)
            Text(value ?: "Unknown", color = MaterialTheme.colorScheme.primary)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEachIndexed { index, label ->
                DropdownMenuItem(text = { Text(label) }, onClick = {
                    open = false
                    onChoose(index)
                })
            }
        }
    }
}

@Composable
private fun SentCard(state: UiState, dates: DateTexts) {
    Card(Modifier.fillMaxWidth().testTag("sent-card")) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SectionTitle("Sent this session")
            for (change in state.sent) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(change.label, Modifier.weight(1f))
                    Text("server saved ${dates.time(change.storedAtMillis)}")
                }
            }
        }
    }
}

@Composable
private fun CheckCard(state: UiState, model: ProtectViewModel, dates: DateTexts) {
    Card(Modifier.fillMaxWidth().testTag("check-card")) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SectionTitle("Is the API still there?")
            for (step in state.checkSteps) {
                Column {
                    Text(
                        (if (step.passed) "Passed: " else "Failed: ") + step.name,
                        color = if (step.passed) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
                    )
                    Text("${step.detail} (${"%.1f".format(step.seconds)} s)", style = MaterialTheme.typography.bodySmall)
                }
            }
            Button(onClick = { model.launch { runCheck() } }, enabled = !state.busy, modifier = Modifier.testTag("check-api")) {
                Text("Check the API")
            }
            val ranAt = state.checkRanAtMillis
            Text(
                if (ranAt != null) "Checked ${dates.dateAndTime(ranAt)}. Reads only, changes nothing."
                else "Signs in and reads the records, step by step. Reads only, changes nothing.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
