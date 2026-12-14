import AppKit
import SwiftUI

@main
struct ProtectSettingsApp: App {
    @StateObject private var model = AppModel()
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate

    init() {
        // Started from Terminal with `swift run`, the app would otherwise stay in the background.
        NSApplication.shared.setActivationPolicy(.regular)
    }

    var body: some Scene {
        Window("Protect", id: "main") {
            ContentView()
                .tint(Theme.accent)
                .environmentObject(model)
                .frame(minWidth: 560, minHeight: 640)
        }
        .windowResizability(.contentMinSize)
        .windowToolbarStyle(.unified)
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
            MenuBarContent().environmentObject(model).environmentObject(delegate.loginItem)
        } label: {
            MenuBarLabel().environmentObject(model)
        }
        .menuBarExtraStyle(.menu)
    }
}

/// Hides the window when macOS starts Protect at login, and turns the login item on the
/// first time the app runs.
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let loginItem = LoginItem()

    func applicationDidFinishLaunching(_ notification: Notification) {
        let atLogin = LoginItem.startedAtLogin()
        loginItem.turnOnFirstTime()
        if atLogin {
            // SwiftUI may open the window after this returns, so close it on the next turn.
            DispatchQueue.main.async {
                for window in NSApplication.shared.windows where window.canBecomeMain {
                    window.close()
                }
            }
        } else {
            NSApplication.shared.activate(ignoringOtherApps: true)
        }
    }
}
