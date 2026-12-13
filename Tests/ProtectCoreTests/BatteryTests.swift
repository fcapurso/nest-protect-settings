import XCTest
@testable import ProtectCore

final class BatteryTests: XCTestCase {
    private func alarm(level: Int?, healthState: Int? = 0) -> SmokeAlarm {
        var value: [String: JSONValue] = [:]
        if let level { value["battery_level"] = .number(Double(level)) }
        if let healthState { value["battery_health_state"] = .number(Double(healthState)) }
        return SmokeAlarm(record: Bucket(key: "topaz.FAKE", revision: 1, timestamp: 0, value: value))
    }

    func testPercentFollowsTheCurve() {
        XCTAssertEqual(alarm(level: 6000).batteryPercent, 100)
        XCTAssertEqual(alarm(level: 5000).batteryPercent, 53)
        XCTAssertEqual(alarm(level: 4900).batteryPercent, 44)
        XCTAssertEqual(alarm(level: 4749).batteryPercent, 39)
        XCTAssertEqual(alarm(level: 4600).batteryPercent, 23)
        XCTAssertEqual(alarm(level: 4300).batteryPercent, 4)
        XCTAssertEqual(alarm(level: 3500).batteryPercent, 0)
    }

    func testNoPercentOutsideTheCurve() {
        XCTAssertNil(alarm(level: 3000).batteryPercent)
        XCTAssertNil(alarm(level: 6001).batteryPercent)
        XCTAssertNil(alarm(level: nil).batteryPercent)
    }

    func testSummaryInWords() {
        XCTAssertEqual(alarm(level: 4749).batterySummary, "Good, about 40% left")
        XCTAssertEqual(alarm(level: 5000).batterySummary, "Good, about 50% left")
        XCTAssertEqual(alarm(level: 4300, healthState: 1).batterySummary, "Replace soon, under 10% left")
        XCTAssertEqual(alarm(level: nil).batterySummary, "Good")
        XCTAssertEqual(alarm(level: nil, healthState: nil).batterySummary, "Unknown")
    }
}
