import ProtectCore
import SwiftUI

struct ContentView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        Group {
            switch model.phase {
            case .needsSignIn:
                SignInView()
            case .loading:
                ProgressView("Signing in and reading the alarm…")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            case .failed(let reason):
                FailedView(reason: reason)
            case .ready:
                MainView()
            }
        }
        // The toolbar is present in every phase, so the title bar keeps one height. When it
        // appeared only once the alarm was read, the title bar grew from 28 to 52 points and
        // a line stayed where the shorter title bar had ended (macOS 26).
        .toolbar {
            ToolbarItem {
                if model.busy {
                    ProgressView()
                        .progressViewStyle(.circular)
                        .controlSize(.small)
                } else {
                    Button { Task { await model.refresh() } } label: {
                        Label("Refresh", systemImage: "arrow.clockwise")
                    }
                    .disabled(model.phase == .needsSignIn)
                }
            }
        }
    }
}

struct FailedView: View {
    @EnvironmentObject var model: AppModel
    let reason: String
    @State private var showSignIn = false

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "exclamationmark.triangle").font(.largeTitle).foregroundStyle(.orange)
            Text(reason).multilineTextAlignment(.center).textSelection(.enabled)
            HStack {
                Button("Try again") { Task { await model.refresh() } }
                Button("Paste a new sign-in") { showSignIn = true }
            }
            if showSignIn { SignInView() }
        }
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct MainView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        Form {
            if let snapshot = model.snapshot, snapshot.alarms.count > 1 {
                Picker("Alarm", selection: $model.selectedKey) {
                    ForEach(snapshot.alarms) { alarm in
                        Text(roomName(alarm) ?? alarm.model ?? "Alarm").tag(Optional(alarm.id))
                    }
                }
            }
            if let alarm = model.alarm {
                Section {
                    VStack(spacing: 6) {
                        AlarmDrawing(state: RingState(alarm: alarm), size: 160)
                        if let name = roomName(alarm) {
                            Text(name).foregroundStyle(Theme.secondaryText)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                }
                StatusSection(alarm: alarm, roomName: roomName(alarm))
                SettingsSection(alarm: alarm)
            } else {
                Text("No smoke alarm found in this account.")
            }
            SentSection()
            CheckSection()
        }
        .formStyle(.grouped)
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .safeAreaInset(edge: .bottom) {
            if let message = model.message {
                HStack {
                    Text(message).textSelection(.enabled)
                    Spacer()
                    Button("Dismiss") { model.message = nil }
                }
                .padding(10)
                .background(.thinMaterial)
            }
        }
    }

    private func roomName(_ alarm: SmokeAlarm) -> String? {
        model.rooms.first { $0.id == alarm.roomID }?.name
    }
}

struct StatusSection: View {
    let alarm: SmokeAlarm
    let roomName: String?

    var body: some View {
        Section("Status (read only)") {
            row("Alarms", "bell", value: alarm.allClear ? "All clear" : "Smoke, CO or heat reported")
            row("Room", "house", value: roomName ?? "Unknown")
            row("Battery", "battery.75", value: batteryText)
            if let replaceBy = alarm.replaceBy {
                row("Replace by", "calendar", value: replaceBy.formatted(date: .abbreviated, time: .omitted))
            }
            if let test = alarm.lastManualTest {
                row("Last manual test", "hand.tap", value: test.formatted(date: .abbreviated, time: .shortened))
            }
            row("Model", "smoke", value: alarm.model ?? "Unknown")
            row("Firmware", "cpu", value: alarm.softwareVersion ?? "Unknown")
            let failed = alarm.selfTests.filter { !$0.passed }.map(\.part)
            row("Self tests", "checkmark.shield", value: alarm.selfTests.isEmpty ? "Unknown"
                           : failed.isEmpty ? "All \(alarm.selfTests.count) passed"
                           : "Failed: \(failed.joined(separator: ", "))")
            row("Server record saved", "clock.arrow.circlepath", value: alarm.record.storedAt.formatted(date: .abbreviated, time: .standard))
        }
    }

    private func row(_ title: String, _ symbol: String, value: String) -> some View {
        LabeledContent {
            Text(value)
        } label: {
            Label(title, systemImage: symbol)
        }
    }

    private var batteryText: String {
        let health = alarm.batteryHealthy.map { $0 ? "OK" : "Replace soon" } ?? "Unknown"
        if let level = alarm.batteryLevel { return "\(health) (level \(level))" }
        return health
    }
}

struct SettingsSection: View {
    @EnvironmentObject var model: AppModel
    let alarm: SmokeAlarm
    @State private var pending: SettingChange?

    var body: some View {
        Section {
            toggle("Pathlight", "figure.walk.motion", value: alarm.pathlight, help: "Lights the way when you walk by in the dark.") { .pathlight($0) }
            toggle("Nightly Promise", "moon.stars", value: alarm.nightlyPromise, help: "A short green glow when the lights go off, to show all is well.") { .nightlyPromise($0) }
            picker("Brightness", "sun.max", value: alarm.brightness, options: Brightness.allCases, label: \.label) { .brightness($0) }
            toggle("Steam Check", "drop", value: alarm.steamCheck, help: "Fewer false alarms from shower steam.") { .steamCheck($0) }
            toggle("Heads-Up", "speaker.wave.2", value: alarm.headsUp, help: "A spoken early warning before the full alarm.") { .headsUp($0) }
            picker("Spoken language", "globe", value: alarm.language, options: SpokenLanguage.allCases, label: \.label) { .language($0) }
            if !model.rooms.isEmpty {
                picker("Room", "house", value: model.rooms.first(where: { $0.id == alarm.roomID }), options: model.rooms, label: \.name) {
                    .room(whereID: $0.id)
                }
            }
        } header: {
            Text("Settings")
        } footer: {
            Text("Values are what the server holds, read \(model.snapshot?.fetchedAt.formatted(date: .omitted, time: .standard) ?? "now"). The alarm picks up a change when it next checks in, which can take up to 24 hours.")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .disabled(model.busy)
        .confirmationDialog("Send this change?", isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } }), presenting: pending) { change in
            Button("Send \(change.label)") { Task { await model.apply(change) } }
        } message: { _ in
            Text("This uses an unofficial API. The alarm itself keeps working whatever happens here.")
        }
    }

    private func toggle(_ title: String, _ symbol: String, value: Bool?, help: String, change: @escaping (Bool) -> SettingChange) -> some View {
        Toggle(isOn: Binding(get: { value ?? false }, set: { pending = change($0) })) {
            Label(title, systemImage: symbol)
            Text(value == nil ? "Unknown on the server" : help)
        }
    }

    private func picker<T: Hashable>(_ title: String, _ symbol: String, value: T?, options: [T], label: KeyPath<T, String>, change: @escaping (T) -> SettingChange) -> some View {
        Picker(selection: Binding<T?>(get: { value }, set: { if let new = $0, new != value { pending = change(new) } })) {
            if value == nil { Text("Unknown").tag(T?.none) }
            ForEach(options, id: \.self) { option in
                Text(option[keyPath: label]).tag(Optional(option))
            }
        } label: {
            Label(title, systemImage: symbol)
        }
    }
}

struct SentSection: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        if !model.sent.isEmpty {
            Section("Sent this session") {
                ForEach(model.sent) { change in
                    LabeledContent(change.label, value: "server saved \(change.storedAt.formatted(date: .omitted, time: .standard))")
                }
            }
        }
    }
}

struct CheckSection: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        Section {
            ForEach(model.checkSteps) { step in
                LabeledContent {
                    Text("\(step.detail) (\(step.seconds, format: .number.precision(.fractionLength(1))) s)")
                        .textSelection(.enabled)
                } label: {
                    Label(step.name, systemImage: step.passed ? "checkmark.circle.fill" : "xmark.octagon.fill")
                        .foregroundStyle(step.passed ? Theme.ok : Theme.alarm)
                }
            }
            Button("Check the API") { Task { await model.runCheck() } }
                .disabled(model.busy)
        } header: {
            Text("Is the API still there?")
        } footer: {
            if let ranAt = model.checkRanAt {
                Text("Checked \(ranAt.formatted(date: .abbreviated, time: .standard)). Reads only, changes nothing.")
                    .font(.footnote).foregroundStyle(.secondary)
            } else {
                Text("Signs in and reads the records, step by step. Reads only, changes nothing.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
    }
}
