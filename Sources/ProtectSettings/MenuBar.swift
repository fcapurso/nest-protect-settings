import AppKit
import ProtectCore
import SwiftUI

/// The menu bar icon. A label ignores colour, so amber and red are drawn into a
/// non-template image, while all clear and unknown stay template images like every other icon.
struct MenuBarLabel: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        Image(nsImage: Self.icon(for: model.health))
    }

    static func icon(for health: AlarmHealth?) -> NSImage {
        switch health {
        case .none: template("questionmark.circle", "Protect: not read yet")
        case .ok: template("checkmark.shield", "Protect: all clear")
        case .warning: coloured("exclamationmark.triangle.fill", .systemOrange, "Protect: needs attention")
        case .alarm: coloured("flame.fill", .systemRed, "Protect: alarm")
        }
    }

    private static func template(_ symbol: String, _ description: String) -> NSImage {
        let image = NSImage(systemSymbolName: symbol, accessibilityDescription: description) ?? NSImage()
        image.isTemplate = true
        return image
    }

    private static func coloured(_ symbol: String, _ colour: NSColor, _ description: String) -> NSImage {
        let base = NSImage(systemSymbolName: symbol, accessibilityDescription: description) ?? NSImage()
        let image = base.withSymbolConfiguration(NSImage.SymbolConfiguration(paletteColors: [colour])) ?? base
        image.isTemplate = false
        return image
    }
}

struct MenuBarContent: View {
    @EnvironmentObject var model: AppModel
    @EnvironmentObject var loginItem: LoginItem
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        Text(caption)
        if case .failed(let reason) = model.phase, model.hasSignIn {
            Text("Could not read: \(reason)")
        }
        if let alarm = model.alarm {
            Text("Battery: \(batteryText(alarm))")
        }
        Text(lastReadText)
        Divider()
        Button("Check now") { Task { await model.refresh() } }
            .disabled(model.busy || !model.hasSignIn)
        Button("Open Protect…") {
            openWindow(id: "main")
            NSApplication.shared.activate(ignoringOtherApps: true)
        }
        if loginItem.isAvailable {
            Divider()
            Toggle("Open at Login", isOn: Binding(
                get: { loginItem.isOn },
                set: { loginItem.set($0) }
            ))
            if loginItem.needsApproval {
                Button("Allow Protect in Login Items…") { loginItem.openLoginItemsSettings() }
            }
            if let problem = loginItem.problem {
                Text(problem)
            }
        }
        Divider()
        Button("Quit Protect") { NSApplication.shared.terminate(nil) }
    }

    private var caption: String {
        if !model.hasSignIn { return "Sign in to read the alarm" }
        guard let health = model.health else { return "Not read yet" }
        return RingState(health: health).caption
    }

    private var lastReadText: String {
        guard let lastRead = model.lastRead else { return "Last read: never" }
        return "Last read: " + lastRead.formatted(.relative(presentation: .named))
    }

    private func batteryText(_ alarm: SmokeAlarm) -> String {
        let health = alarm.batteryHealthy.map { $0 ? "OK" : "Replace soon" } ?? "Unknown"
        if let level = alarm.batteryLevel { return "\(health) (level \(level))" }
        return health
    }
}
