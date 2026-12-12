import XCTest
@testable import ProtectCore

final class WatchTests: XCTestCase {
    private func alarm(_ fields: [String: JSONValue] = [:]) -> SmokeAlarm {
        var value: [String: JSONValue] = [
            "smoke_status": .number(0), "co_status": .number(0), "heat_status": .number(0),
            "battery_health_state": .number(0),
            "component_smoke_test_passed": .bool(true), "component_co_test_passed": .bool(true),
        ]
        for (key, field) in fields { value[key] = field }
        return SmokeAlarm(record: Bucket(key: "topaz.FAKESERIAL", revision: 1, timestamp: 0, value: value))
    }

    func testHealthOk() {
        XCTAssertEqual(AlarmHealth(alarm: alarm()), .ok)
    }

    func testBatteryIsWarning() {
        XCTAssertEqual(AlarmHealth(alarm: alarm(["battery_health_state": .number(1)])), .warning)
    }

    func testFailedSelfTestIsWarning() {
        XCTAssertEqual(AlarmHealth(alarm: alarm(["component_co_test_passed": .bool(false)])), .warning)
    }

    func testSmokeCoHeatAreAlarm() {
        for key in ["smoke_status", "co_status", "heat_status"] {
            XCTAssertEqual(AlarmHealth(alarm: alarm([key: .number(1)])), .alarm, key)
        }
    }

    func testAlarmWinsOverWarning() {
        let both = alarm(["smoke_status": .number(2), "battery_health_state": .number(1)])
        XCTAssertEqual(AlarmHealth(alarm: both), .alarm)
    }

    func testReasonsAndOrder() {
        let everything = alarm([
            "heat_status": .number(1), "smoke_status": .number(1), "co_status": .number(1),
            "battery_health_state": .number(1),
            "component_co_test_passed": .bool(false), "component_smoke_test_passed": .bool(false),
        ])
        XCTAssertEqual(AlarmHealth.reasons(for: everything), [
            "Smoke reported", "Carbon monoxide reported", "Heat reported",
            "The battery needs replacing", "Self test failed: co", "Self test failed: smoke",
        ])
        XCTAssertEqual(AlarmHealth.reasons(for: alarm()), [])
    }

    private let warning = ReadOutcome.read(.warning, reasons: ["The battery needs replacing", "Self test failed: co"])
    private let alarmRead = ReadOutcome.read(.alarm, reasons: ["Smoke reported"])
    private let okRead = ReadOutcome.read(.ok, reasons: [])
    private let failure = ReadOutcome.failed("No answer")

    func testWarningNotifiesOnce() {
        var tracker = NoticeTracker()
        let notice = tracker.record(warning)
        XCTAssertEqual(notice?.title, "Protect needs attention")
        XCTAssertEqual(notice?.body, "The battery needs replacing. Self test failed: co")
        XCTAssertNil(tracker.record(warning))
    }

    func testOkThenWarningNotifiesAgain() {
        var tracker = NoticeTracker()
        _ = tracker.record(warning)
        XCTAssertNil(tracker.record(okRead))
        XCTAssertNotNil(tracker.record(warning))
    }

    func testWarningToAlarmNotifies() {
        var tracker = NoticeTracker()
        _ = tracker.record(warning)
        let notice = tracker.record(alarmRead)
        XCTAssertEqual(notice?.title, "Protect reported an alarm")
        XCTAssertEqual(notice?.body, "Smoke reported")
        XCTAssertNil(tracker.record(alarmRead))
    }

    func testAlarmToWarningIsSilent() {
        var tracker = NoticeTracker()
        _ = tracker.record(alarmRead)
        XCTAssertNil(tracker.record(warning))
    }

    func testOneFailureIsSilentTwoNotifyOnce() {
        var tracker = NoticeTracker()
        XCTAssertNil(tracker.record(failure))
        let notice = tracker.record(.failed("Still no answer"))
        XCTAssertEqual(notice?.title, "Protect could not read the alarm")
        XCTAssertEqual(notice?.body, "Still no answer")
        XCTAssertNil(tracker.record(failure))
    }

    func testReadThenTwoFailuresNotifiesAgain() {
        var tracker = NoticeTracker()
        _ = tracker.record(failure)
        _ = tracker.record(failure)
        XCTAssertNil(tracker.record(okRead))
        XCTAssertNil(tracker.record(failure))
        XCTAssertNotNil(tracker.record(failure))
    }

    func testFailureBetweenWarningsDoesNotRepeatTheWarning() {
        var tracker = NoticeTracker()
        _ = tracker.record(warning)
        _ = tracker.record(failure)
        XCTAssertNil(tracker.record(warning))
    }
}
