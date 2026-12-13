import Foundation

/// How the alarm is, as three levels. `.alarm` when smoke, CO or heat is reported,
/// `.warning` when the battery is not healthy or a self test failed, `.ok` otherwise.
public enum AlarmHealth: Equatable, Sendable {
    case ok, warning, alarm

    public init(alarm: SmokeAlarm) {
        if !alarm.allClear {
            self = .alarm
        } else if alarm.batteryHealthy == false || alarm.selfTests.contains(where: { !$0.passed }) {
            self = .warning
        } else {
            self = .ok
        }
    }

    /// Why the alarm is not all clear, in plain words and a fixed order.
    public static func reasons(for alarm: SmokeAlarm) -> [String] {
        var reasons: [String] = []
        if (alarm.smokeStatus ?? 0) > 0 { reasons.append("Smoke reported") }
        if (alarm.coStatus ?? 0) > 0 { reasons.append("Carbon monoxide reported") }
        if (alarm.heatStatus ?? 0) > 0 { reasons.append("Heat reported") }
        if alarm.batteryHealthy == false { reasons.append("The battery needs replacing") }
        for test in alarm.selfTests where !test.passed {
            reasons.append("Self test failed: \(test.part)")
        }
        return reasons
    }
}

/// What one scheduled or manual read came to.
public enum ReadOutcome: Equatable, Sendable {
    case read(AlarmHealth, reasons: [String])
    case failed(String)
}

public struct Notice: Equatable, Sendable {
    public let title: String
    public let body: String

    public init(title: String, body: String) {
        self.title = title
        self.body = body
    }
}

/// Decides which reads deserve a notification. It keeps two streaks apart: a health
/// streak, ended only by an all clear read, and a failure streak, ended by any read.
/// A failed read does not end the health streak, so a failure between two warnings
/// does not repeat the warning.
public struct NoticeTracker: Sendable {
    private var notifiedHealth: AlarmHealth = .ok
    private var failures = 0

    public init() {}

    public mutating func record(_ outcome: ReadOutcome) -> Notice? {
        switch outcome {
        case .read(let health, let reasons):
            failures = 0
            switch health {
            case .ok:
                notifiedHealth = .ok
                return nil
            case .warning:
                guard notifiedHealth == .ok else { return nil }
                notifiedHealth = .warning
                return Notice(title: "Protect needs attention", body: reasons.joined(separator: ". "))
            case .alarm:
                guard notifiedHealth != .alarm else { return nil }
                notifiedHealth = .alarm
                return Notice(title: "Protect reported an alarm", body: reasons.joined(separator: ". "))
            }
        case .failed(let reason):
            failures += 1
            guard failures == 2 else { return nil }
            return Notice(title: "Protect could not read the alarm", body: reason)
        }
    }
}

/// How close the alarm is to its replace-by date. The raw values are stored, so they
/// never change.
public enum ReplaceStage: Int, Comparable, Sendable {
    case notYet = 0, within90Days = 1, within30Days = 2, due = 3

    public static func < (a: ReplaceStage, b: ReplaceStage) -> Bool { a.rawValue < b.rawValue }

    public init(replaceBy: Date, now: Date) {
        let days = replaceBy.timeIntervalSince(now) / 86_400
        if days <= 0 {
            self = .due
        } else if days <= 30 {
            self = .within30Days
        } else if days <= 90 {
            self = .within90Days
        } else {
            self = .notYet
        }
    }

    /// The notice for reaching this stage after `last`, or nil when there is nothing
    /// new to say. A stage is told once: going back, for a new alarm with a later date,
    /// says nothing.
    public func notice(after last: ReplaceStage, replaceBy: Date) -> Notice? {
        guard self > last else { return nil }
        let day = replaceBy.formatted(date: .long, time: .omitted)
        switch self {
        case .notYet:
            return nil
        case .within90Days:
            return Notice(title: "Replace your Protect soon", body: "Its replace-by date is \(day), less than three months away.")
        case .within30Days:
            return Notice(title: "Replace your Protect this month", body: "Its replace-by date is \(day), less than 30 days away.")
        case .due:
            return Notice(title: "Your Protect is due for replacement", body: "Its replace-by date was \(day). Replace it with a new alarm.")
        }
    }
}
