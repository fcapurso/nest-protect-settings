import Foundation

/// One record ("bucket") as the service returns it.
public struct Bucket: Equatable, Sendable {
    public var key: String
    public var revision: Int
    /// Milliseconds since 1970, when the server last stored this record.
    public var timestamp: Int
    public var value: [String: JSONValue]

    public init(key: String, revision: Int, timestamp: Int, value: [String: JSONValue]) {
        self.key = key
        self.revision = revision
        self.timestamp = timestamp
        self.value = value
    }

    init?(json: JSONValue) {
        guard let key = json["object_key"]?.stringValue,
              let revision = json["object_revision"]?.intValue else { return nil }
        self.key = key
        self.revision = revision
        self.timestamp = json["object_timestamp"]?.intValue ?? 0
        self.value = json["value"]?.objectValue ?? [:]
    }

    public var type: String { String(key.split(separator: ".").first ?? "") }
    public var id: String {
        guard let dot = key.firstIndex(of: ".") else { return "" }
        return String(key[key.index(after: dot)...])
    }
    public var storedAt: Date { Date(timeIntervalSince1970: Double(timestamp) / 1000) }
}

/// A room the device can be placed in.
public struct Room: Equatable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
}

/// What the app shows for one smoke alarm, read from its topaz record.
public struct SmokeAlarm: Equatable, Sendable, Identifiable {
    public var record: Bucket
    public var id: String { record.key }

    public init(record: Bucket) { self.record = record }

    private func bool(_ key: String) -> Bool? { record.value[key]?.boolValue }
    private func int(_ key: String) -> Int? { record.value[key]?.intValue }
    private func string(_ key: String) -> String? { record.value[key]?.stringValue }
    private func date(_ key: String) -> Date? {
        guard let secs = record.value[key]?.doubleValue, secs > 0 else { return nil }
        return Date(timeIntervalSince1970: secs)
    }

    // Settings, as the server holds them now.
    public var pathlight: Bool? { bool("night_light_enable") }
    public var nightlyPromise: Bool? { bool("ntp_green_led_enable") }
    public var brightness: Brightness? { int("night_light_brightness").flatMap(Brightness.init(rawValue:)) }
    public var nightlyPromiseBrightness: Brightness? { int("ntp_green_led_brightness").flatMap(Brightness.init(rawValue:)) }
    public var steamCheck: Bool? { bool("steam_detection_enable") }
    public var headsUp: Bool? { bool("heads_up_enable") }
    public var languageCode: String? { string("device_locale") }
    public var language: SpokenLanguage? { languageCode.flatMap(SpokenLanguage.init(rawValue:)) }
    public var roomID: String? { string("where_id") }
    public var spokenRoomID: String? { string("spoken_where_id") }

    // Status, read only.
    public var smokeStatus: Int? { int("smoke_status") }
    public var coStatus: Int? { int("co_status") }
    public var heatStatus: Int? { int("heat_status") }
    public var batteryHealthy: Bool? { int("battery_health_state").map { $0 == 0 } }
    /// Battery voltage in millivolts, as `battery_level` reports it.
    public var batteryLevel: Int? { int("battery_level") }

    /// A rough share of battery left, from 0 to 100, estimated from the voltage with a
    /// curve fitted to the discharge of an L91 lithium AA cell, as ha-nest-protect does.
    /// Nil outside 3000 to 6000 mV, where the curve says nothing.
    public var batteryPercent: Int? {
        guard let mV = batteryLevel, mV > 3000, mV <= 6000 else { return nil }
        let v = Double(mV)
        let (slope, intercept): (Double, Double)
        switch mV {
        case 4951...: (slope, intercept) = (0.001816609, -8.548096886)
        case 4801...: (slope, intercept) = (0.000291667, -0.991176471)
        case 4501...: (slope, intercept) = (0.001077342, -4.730392157)
        default: (slope, intercept) = (0.000434641, -1.825490196)
        }
        return max(0, min(100, Int(((slope * v + intercept) * 100).rounded())))
    }

    /// The battery in words: the health the alarm reports, then the estimate rounded to
    /// the nearest 10%, such as "Good, about 40% left" or "Replace soon, under 10% left".
    public var batterySummary: String {
        let health = batteryHealthy.map { $0 ? "Good" : "Replace soon" } ?? "Unknown"
        guard let percent = batteryPercent else { return health }
        if percent < 10 { return "\(health), under 10% left" }
        let rounded = Int((Double(percent) / 10).rounded()) * 10
        return "\(health), about \(rounded)% left"
    }
    public var linePower: Bool? { bool("line_power_present") }
    public var removedFromBase: Bool? { bool("removed_from_base") }
    public var model: String? { string("model") }
    public var softwareVersion: String? { string("software_version") }
    public var installedLanguage: String? { string("installed_locale") }
    public var replaceBy: Date? { date("replace_by_date_utc_secs") }
    public var lastManualTest: Date? { date("latest_manual_test_end_utc_secs") }
    public var lastAudioTest: Date? { date("last_audio_self_test_end_utc_secs") }
    public var structureID: String? { string("structure_id") }

    /// The parts whose `component_<part>_test_passed` field is a real self test result.
    /// Others are left out: `heat` reads false on healthy alarms, and `us` is the
    /// first-generation ultrasonic sensor, which the second generation does not have.
    public static let selfTestParts: Set<String> = [
        "smoke", "co", "speaker", "buzzer", "led", "pir", "hum", "wifi",
    ]

    /// Self test results of the parts in `selfTestParts`, sorted by part.
    public var selfTests: [(part: String, passed: Bool)] {
        record.value.compactMap { key, value -> (String, Bool)? in
            guard key.hasPrefix("component_"), key.hasSuffix("_test_passed"),
                  let passed = value.boolValue else { return nil }
            let part = String(key.dropFirst("component_".count).dropLast("_test_passed".count))
            guard Self.selfTestParts.contains(part) else { return nil }
            return (part, passed)
        }
        .sorted { $0.0 < $1.0 }
        .map { (part: $0.0, passed: $0.1) }
    }

    /// The status fields that read as "all clear" when zero.
    public var allClear: Bool {
        [smokeStatus, coStatus, heatStatus].allSatisfy { ($0 ?? 0) == 0 }
    }
}

/// Everything read in one go.
public struct Snapshot: Equatable, Sendable {
    public var buckets: [Bucket]
    public var fetchedAt: Date

    public init(buckets: [Bucket], fetchedAt: Date) {
        self.buckets = buckets
        self.fetchedAt = fetchedAt
    }

    public var alarms: [SmokeAlarm] {
        buckets.filter { $0.type == "topaz" }.map(SmokeAlarm.init(record:)).sorted { $0.id < $1.id }
    }

    public func alarm(key: String) -> SmokeAlarm? {
        alarms.first { $0.id == key }
    }

    /// Room names from the where.<structure> record.
    public func rooms(structureID: String?) -> [Room] {
        let records = buckets.filter { bucket in
            bucket.type == "where" && (structureID == nil || bucket.id == structureID)
        }
        return records
            .flatMap { $0.value["wheres"]?.arrayValue ?? [] }
            .compactMap { entry in
                guard let id = entry["where_id"]?.stringValue else { return nil }
                return Room(id: id, name: entry["name"]?.stringValue ?? id)
            }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }
}

/// The server's answer to a write.
public struct WriteResult: Equatable, Sendable {
    public var key: String
    public var revision: Int
    public var storedAt: Date
}
