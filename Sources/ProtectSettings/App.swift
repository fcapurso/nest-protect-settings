import AppKit
import SwiftUI

@main
struct ProtectSettingsApp: App {
    @StateObject private var model = AppModel()

    init() {
        // Started from Terminal with `swift run`, the app would otherwise stay in the background.
        NSApplication.shared.setActivationPolicy(.regular)
        NSApplication.shared.activate(ignoringOtherApps: true)
    }

    var body: some Scene {
        Window("Protect", id: "main") {
            ContentView()
                .tint(Theme.accent)
                .environmentObject(model)
                .frame(minWidth: 560, minHeight: 640)
        }
        .windowResizability(.contentMinSize)
        .commands {
            CommandGroup(replacing: .appInfo) {
                Button("About Protect") {
                    NSApplication.shared.orderFrontStandardAboutPanel(options: [
                        .applicationName: "Protect",
                        .credits: NSAttributedString(string: "Settings for Nest Protect, not affiliated with Google."),
                    ])
                }
            }
            CommandGroup(after: .appInfo) {
                Button("Forget Google sign-in") { model.forgetSignIn() }
                    .disabled(!model.hasSignIn)
            }
            CommandGroup(replacing: .newItem) {}
        }
        MenuBarExtra {
            MenuBarContent().environmentObject(model)
        } label: {
            MenuBarLabel().environmentObject(model)
        }
        .menuBarExtraStyle(.menu)
    }
}
