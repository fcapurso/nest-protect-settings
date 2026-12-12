import Foundation

// The cookie handling below follows the approach of ha-nest-protect
// (https://github.com/iMicknl/ha-nest-protect, MIT licence, see NOTICE).

/// Helpers for the Google cookie string the user pastes in.
public enum Cookies {
    /// One Set-Cookie header split into its name, value and whether it deletes the cookie.
    public static func parse(setCookie header: String, now: Date = Date()) -> (name: String, value: String, deletes: Bool)? {
        let parts = header.split(separator: ";", omittingEmptySubsequences: false).map(String.init)
        guard let pair = parts.first, let eq = pair.firstIndex(of: "=") else { return nil }
        let name = pair[..<eq].trimmingCharacters(in: .whitespaces)
        let value = pair[pair.index(after: eq)...].trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty else { return nil }

        var attributes: [String: String] = [:]
        for raw in parts.dropFirst() {
            let piece = raw.split(separator: "=", maxSplits: 1).map(String.init)
            guard let key = piece.first?.trimmingCharacters(in: .whitespaces).lowercased() else { continue }
            attributes[key] = piece.count > 1 ? piece[1].trimmingCharacters(in: .whitespaces) : ""
        }

        var deletes = false
        if let maxAge = attributes["max-age"], let seconds = Int(maxAge) {
            deletes = seconds <= 0
        } else if let expires = attributes["expires"], let date = httpDate(expires) {
            deletes = date <= now
        }
        return (name, value, deletes)
    }

    /// Splits a response's Set-Cookie headers into new values and deleted names.
    /// A name only counts as deleted when no header in the same response sets it,
    /// because Google often sends a fresh value and a deletion side by side.
    public static func collect(_ headers: [String], now: Date = Date()) -> (updated: [String: String], deleted: Set<String>) {
        var updated: [String: String] = [:]
        var deleted: Set<String> = []
        for header in headers {
            guard let cookie = parse(setCookie: header, now: now) else { continue }
            if cookie.deletes {
                deleted.insert(cookie.name)
            } else {
                updated[cookie.name] = cookie.value
            }
        }
        return (updated, deleted.subtracting(updated.keys))
    }

    /// Merges new values into a cookie header string, keeping the order of
    /// the original and dropping the names in `deleted`.
    public static func merge(_ original: String, updated: [String: String], deleted: Set<String> = []) -> String {
        if updated.isEmpty && deleted.isEmpty { return original }
        var order: [String] = []
        var values: [String: String] = [:]
        for raw in original.split(separator: ";") {
            let part = raw.trimmingCharacters(in: .whitespaces)
            guard let eq = part.firstIndex(of: "=") else { continue }
            let name = part[..<eq].trimmingCharacters(in: .whitespaces)
            if values[name] == nil { order.append(name) }
            values[name] = String(part[part.index(after: eq)...]).trimmingCharacters(in: .whitespaces)
        }
        for (name, value) in updated.sorted(by: { $0.key < $1.key }) {
            if values[name] == nil { order.append(name) }
            values[name] = value
        }
        return order
            .filter { !deleted.contains($0) }
            .map { "\($0)=\(values[$0] ?? "")" }
            .joined(separator: "; ")
    }

    static func httpDate(_ text: String) -> Date? {
        let formats = ["EEE, dd MMM yyyy HH:mm:ss zzz", "EEE, dd-MMM-yyyy HH:mm:ss zzz", "EEEE, dd-MMM-yy HH:mm:ss zzz"]
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "GMT")
        for format in formats {
            formatter.dateFormat = format
            if let date = formatter.date(from: text) { return date }
        }
        return nil
    }
}
