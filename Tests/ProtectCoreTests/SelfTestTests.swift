import XCTest
@testable import ProtectCore

final class SelfTestTests: XCTestCase {
    private func alarm(_ fields: [String: Bool]) -> SmokeAlarm {
        var value: [String: JSONValue] = [:]
        for (part, passed) in fields { value["component_\(part)_test_passed"] = .bool(passed) }
        return SmokeAlarm(record: Bucket(key: "topaz.FAKE", revision: 1, timestamp: 0, value: value))
    }

    func testHeatAndUltrasonicAreIgnored() {
        let tests = alarm(["smoke": true, "co": true, "heat": false, "us": false]).selfTests
        XCTAssertEqual(tests.map(\.part), ["co", "smoke"])
        XCTAssertTrue(tests.allSatisfy(\.passed))
    }

    func testAKnownPartThatFailsIsReported() {
        let tests = alarm(["smoke": true, "speaker": false]).selfTests
        XCTAssertEqual(tests.filter { !$0.passed }.map(\.part), ["speaker"])
    }

    func testAllEightKnownPartsAreRead() {
        var fields: [String: Bool] = [:]
        for part in SmokeAlarm.selfTestParts { fields[part] = true }
        fields["als"] = true
        fields["temp"] = true
        XCTAssertEqual(alarm(fields).selfTests.count, 8)
    }
}
