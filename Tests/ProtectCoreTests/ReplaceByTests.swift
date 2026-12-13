import XCTest
@testable import ProtectCore

final class ReplaceByTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private func days(_ n: Double) -> Date { now.addingTimeInterval(n * 86_400) }

    func testStages() {
        XCTAssertEqual(ReplaceStage(replaceBy: days(400), now: now), .notYet)
        XCTAssertEqual(ReplaceStage(replaceBy: days(90), now: now), .within90Days)
        XCTAssertEqual(ReplaceStage(replaceBy: days(31), now: now), .within90Days)
        XCTAssertEqual(ReplaceStage(replaceBy: days(30), now: now), .within30Days)
        XCTAssertEqual(ReplaceStage(replaceBy: days(1), now: now), .within30Days)
        XCTAssertEqual(ReplaceStage(replaceBy: days(0), now: now), .due)
        XCTAssertEqual(ReplaceStage(replaceBy: days(-10), now: now), .due)
    }

    func testEachStageIsToldOnce() {
        let date = days(60)
        let stage = ReplaceStage(replaceBy: date, now: now)
        XCTAssertEqual(stage.notice(after: .notYet, replaceBy: date)?.title, "Replace your Protect soon")
        XCTAssertNil(stage.notice(after: .within90Days, replaceBy: date))
    }

    func testLaterStagesAreTold() {
        let date = days(-1)
        XCTAssertEqual(ReplaceStage.due.notice(after: .within30Days, replaceBy: date)?.title,
                       "Your Protect is due for replacement")
        XCTAssertEqual(ReplaceStage.within30Days.notice(after: .notYet, replaceBy: date)?.title,
                       "Replace your Protect this month")
    }

    func testNothingFarAwayOrGoingBack() {
        XCTAssertNil(ReplaceStage.notYet.notice(after: .notYet, replaceBy: days(400)))
        XCTAssertNil(ReplaceStage.notYet.notice(after: .due, replaceBy: days(400)))
    }
}
