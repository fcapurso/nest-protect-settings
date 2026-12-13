import AppKit
import ServiceManagement

/// Starting Protect at login through `SMAppService.mainApp`. The system keeps the
/// setting and Filippo can also change it in System Settings, so `refresh()` always asks
/// the system rather than keeping a copy.
@MainActor
final class LoginItem: ObservableObject {
    /// Set once the app has turned the login item on by itself, so an off stays off.
    static let turnedOnOnceKey = "openAtLoginTurnedOnOnce"

    @Published private(set) var isOn = false
    @Published private(set) var needsApproval = false
    @Published private(set) var problem: String?

    /// `SMAppService.mainApp` needs a real `.app` bundle. Under `swift run` there is none.
    var isAvailable: Bool { Bundle.main.bundleURL.pathExtension == "app" }

    init() { refresh() }

    func refresh() {
        guard isAvailable else { return }
        let status = SMAppService.mainApp.status
        isOn = status == .enabled
        needsApproval = status == .requiresApproval
    }

    /// Turns the login item on the first time the app runs, and never again after that.
    func turnOnFirstTime() {
        guard isAvailable else { return }
        let defaults = UserDefaults.standard
        guard !defaults.bool(forKey: Self.turnedOnOnceKey) else { return refresh() }
        defaults.set(true, forKey: Self.turnedOnOnceKey)
        set(true)
    }

    func set(_ on: Bool) {
        guard isAvailable else { return }
        do {
            if on {
                try SMAppService.mainApp.register()
            } else {
                try SMAppService.mainApp.unregister()
            }
            problem = nil
        } catch {
            problem = "Could not change Open at Login: \(error.localizedDescription)"
        }
        refresh()
    }

    func openLoginItemsSettings() {
        SMAppService.openSystemSettingsLoginItems()
    }

    /// True when macOS started the app as a login item. Valid only while
    /// `applicationDidFinishLaunching` runs, when the open event is still current.
    static func startedAtLogin() -> Bool {
        guard let event = NSAppleEventManager.shared().currentAppleEvent,
              event.eventID == AEEventID(kAEOpenApplication) else { return false }
        return event.paramDescriptor(forKeyword: AEKeyword(keyAEPropData))?.enumCodeValue
            == OSType(keyAELaunchedAsLogInItem)
    }
}
