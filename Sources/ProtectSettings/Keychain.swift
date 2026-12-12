import Foundation
import ProtectCore
import Security

/// Keeps the sign-in in the login Keychain, never on disk in plain text.
enum Keychain {
    private static let service = "nest-protect-settings"
    private static let account = "google-sign-in"

    static func load() -> Credential? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        if let credential = try? JSONDecoder().decode(Credential.self, from: data) {
            return credential
        }
        // Version 0.1.0 kept a pasted sign-in on its own.
        return (try? JSONDecoder().decode(SignIn.self, from: data)).map(Credential.cookies)
    }

    @discardableResult
    static func save(_ credential: Credential) -> Bool {
        guard let data = try? JSONEncoder().encode(credential) else { return false }
        let match: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        let update: [String: Any] = [kSecValueData as String: data]
        if SecItemUpdate(match as CFDictionary, update as CFDictionary) == errSecSuccess {
            return true
        }
        var add = match
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        add[kSecAttrLabel as String] = "Settings for Nest Protect: Google sign-in"
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    static func delete() {
        let match: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(match as CFDictionary)
    }
}
