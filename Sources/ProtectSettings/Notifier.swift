import Foundation
import ProtectCore
import UserNotifications

/// Shows notices as macOS notifications. Asks for permission on the first notice, never at launch.
@MainActor
final class Notifier {
    private var asked = false

    func deliver(_ notice: Notice) {
        // Started with `swift run` there is no bundle, and the notification centre would crash.
        guard Bundle.main.bundleIdentifier != nil else { return }
        let center = UNUserNotificationCenter.current()
        Task {
            if !asked {
                asked = true
                _ = try? await center.requestAuthorization(options: [.alert])
            }
            let settings = await center.notificationSettings()
            guard settings.authorizationStatus == .authorized else { return }
            let content = UNMutableNotificationContent()
            content.title = notice.title
            content.body = notice.body
            content.sound = nil
            try? await center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
        }
    }
}
