import Foundation

/// Brightness of the Pathlight and the Nightly Promise light. The official app
/// has one control and always writes the same number to both fields.
public enum Brightness: Int, CaseIterable, Sendable, Identifiable {
    case low = 1, medium = 2, high = 3
    public var id: Int { rawValue }
    public var label: String {
        switch self {
        case .low: return "Low"
        case .medium: return "Medium"
        case .high: return "High"
        }
    }
}

/// The spoken languages the official app offered for this device.
public enum SpokenLanguage: String, CaseIterable, Sendable, Identifiable {
    case englishUK = "en_GB"
    case englishUS = "en_US"
    case italian = "it_IT"
    case dutch = "nl_NL"
    public var id: String { rawValue }
    public var label: String {
        switch self {
        case .englishUK: return "English (UK)"
        case .englishUS: return "English (US)"
        case .italian: return "Italiano"
        case .dutch: return "Nederlands"
        }
    }
}

/// One change, exactly as the official app sends it. This is the only way to
/// build a write, so the app cannot send any field the official app did not.
public enum SettingChange: Equatable, Sendable {
    case pathlight(Bool)
    case nightlyPromise(Bool)
    case brightness(Brightness)
    case steamCheck(Bool)
    case headsUp(Bool)
    case language(SpokenLanguage)
    case room(whereID: String)

    /// The fields that go into the MERGE value.
    public var fields: [String: JSONValue] {
        switch self {
        case .pathlight(let on):
            return ["night_light_enable": .bool(on), "night_light_continuous": .bool(false)]
        case .nightlyPromise(let on):
            return ["ntp_green_led_enable": .bool(on)]
        case .brightness(let level):
            let value = JSONValue.number(Double(level.rawValue))
            return ["night_light_brightness": value, "ntp_green_led_brightness": value]
        case .steamCheck(let on):
            return ["steam_detection_enable": .bool(on)]
        case .headsUp(let on):
            return ["heads_up_enable": .bool(on)]
        case .language(let language):
            return ["device_locale": .string(language.rawValue)]
        case .room(let whereID):
            return ["where_id": .string(whereID), "spoken_where_id": .string(whereID)]
        }
    }

    public var label: String {
        switch self {
        case .pathlight(let on): return "Pathlight \(on ? "on" : "off")"
        case .nightlyPromise(let on): return "Nightly Promise \(on ? "on" : "off")"
        case .brightness(let level): return "Brightness \(level.label.lowercased())"
        case .steamCheck(let on): return "Steam Check \(on ? "on" : "off")"
        case .headsUp(let on): return "Heads-Up \(on ? "on" : "off")"
        case .language(let language): return "Language \(language.label)"
        case .room(let whereID): return "Room \(whereID)"
        }
    }
}

/// The only fields this app will ever write. Everything else, including
/// anything to do with firmware, alarms, hush or tests, is refused.
public let writableFields: Set<String> = [
    "night_light_enable", "night_light_continuous",
    "ntp_green_led_enable",
    "night_light_brightness", "ntp_green_led_brightness",
    "steam_detection_enable",
    "heads_up_enable",
    "device_locale",
    "where_id", "spoken_where_id",
]

/// Throws unless every field is on the allow list.
public func checkWritable(_ fields: [String: JSONValue]) throws {
    for key in fields.keys.sorted() where !writableFields.contains(key) {
        throw ProtectError.fieldNotAllowed(key)
    }
}
