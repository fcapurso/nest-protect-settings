import Foundation
import XCTest
@testable import ProtectCore

/// Reads the test files in fixtures/core, which the Kotlin core's tests read too.
/// A change to what either core sends or reads fails the other core's tests until both agree.
final class SharedFixtureTests: XCTestCase {
    private func fixture(_ name: String, file: StaticString = #filePath) throws -> JSONValue {
        let root = URL(fileURLWithPath: "\(file)")
            .deletingLastPathComponent() // ProtectCoreTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // the repository
        let url = root.appendingPathComponent("fixtures/core/\(name).json")
        return try JSONDecoder().decode(JSONValue.self, from: Data(contentsOf: url))
    }

    private func text(_ value: JSONValue) throws -> String {
        String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
    }

    private func change(_ json: JSONValue) throws -> SettingChange {
        let value = try XCTUnwrap(json["value"])
        switch try XCTUnwrap(json["kind"]?.stringValue) {
        case "pathlight": return .pathlight(try XCTUnwrap(value.boolValue))
        case "nightlyPromise": return .nightlyPromise(try XCTUnwrap(value.boolValue))
        case "brightness": return .brightness(try XCTUnwrap(Brightness(rawValue: try XCTUnwrap(value.intValue))))
        case "steamCheck": return .steamCheck(try XCTUnwrap(value.boolValue))
        case "headsUp": return .headsUp(try XCTUnwrap(value.boolValue))
        case "language": return .language(try XCTUnwrap(SpokenLanguage(rawValue: try XCTUnwrap(value.stringValue))))
        case "room": return .room(whereID: try XCTUnwrap(value.stringValue))
        default: throw XCTSkip("unknown kind")
        }
    }

    func testEverySettingChangeWritesTheSharedFieldsAndLabel() throws {
        let entries = try XCTUnwrap(fixture("setting-changes").arrayValue)
        XCTAssertEqual(entries.count, 16)
        for entry in entries {
            let built = try change(try XCTUnwrap(entry["change"]))
            XCTAssertEqual(JSONValue.object(built.fields), entry["fields"], built.label)
            XCTAssertEqual(built.label, entry["label"]?.stringValue)
            XCTAssertNoThrow(try checkWritable(built.fields), built.label)
        }
    }

    func testEverySharedRefusedFieldIsRefused() throws {
        let fields = try XCTUnwrap(fixture("refused-fields").arrayValue).compactMap(\.stringValue)
        XCTAssertGreaterThanOrEqual(fields.count, 6)
        for field in fields {
            XCTAssertThrowsError(try checkWritable([field: .bool(true)]), field) { error in
                XCTAssertEqual(error as? ProtectError, .fieldNotAllowed(field))
            }
        }
    }

    func testCookieCases() throws {
        let cases = try fixture("cookies")
        let now = Date(timeIntervalSince1970: try XCTUnwrap(cases["now"]?.doubleValue))

        for item in try XCTUnwrap(cases["merge"]?.arrayValue) {
            let updated = try XCTUnwrap(item["updated"]?.objectValue).compactMapValues(\.stringValue)
            let deleted = Set(try XCTUnwrap(item["deleted"]?.arrayValue).compactMap(\.stringValue))
            let merged = Cookies.merge(try XCTUnwrap(item["original"]?.stringValue), updated: updated, deleted: deleted)
            XCTAssertEqual(merged, item["expected"]?.stringValue)
        }

        for item in try XCTUnwrap(cases["collect"]?.arrayValue) {
            let headers = try XCTUnwrap(item["headers"]?.arrayValue).compactMap(\.stringValue)
            let result = Cookies.collect(headers, now: now)
            XCTAssertEqual(result.updated, try XCTUnwrap(item["updated"]?.objectValue).compactMapValues(\.stringValue), "\(headers)")
            XCTAssertEqual(result.deleted, Set(try XCTUnwrap(item["deleted"]?.arrayValue).compactMap(\.stringValue)), "\(headers)")
        }

        for item in try XCTUnwrap(cases["parse"]?.arrayValue) {
            let header = try XCTUnwrap(item["header"]?.stringValue)
            let cookie = try XCTUnwrap(Cookies.parse(setCookie: header, now: now), header)
            XCTAssertEqual(cookie.name, item["name"]?.stringValue, header)
            XCTAssertEqual(cookie.value, item["value"]?.stringValue, header)
            XCTAssertEqual(cookie.deletes, item["deletes"]?.boolValue, header)
        }

        for header in try XCTUnwrap(cases["parseRefused"]?.arrayValue).compactMap(\.stringValue) {
            XCTAssertNil(Cookies.parse(setCookie: header, now: now), header)
        }
    }

    private func pairs(_ form: [(String, String)]) -> [[String]] { form.map { [$0.0, $0.1] } }

    private func pairs(_ json: JSONValue?) throws -> [[String]] {
        try XCTUnwrap(json?.arrayValue).map { try XCTUnwrap($0.arrayValue).compactMap(\.stringValue) }
    }

    func testSignInFormsAreSentInTheSharedOrder() throws {
        let forms = try fixture("exchange-form")
        let exchange = try XCTUnwrap(forms["exchange"])
        XCTAssertEqual(
            pairs(GoogleAccount.exchangeForm(
                email: try XCTUnwrap(exchange["email"]?.stringValue),
                oauthToken: try XCTUnwrap(exchange["oauthToken"]?.stringValue),
                androidID: try XCTUnwrap(exchange["androidId"]?.stringValue))),
            try pairs(exchange["form"]))

        let access = try XCTUnwrap(forms["accessToken"])
        let master = MasterToken(
            email: try XCTUnwrap(access["email"]?.stringValue),
            token: try XCTUnwrap(access["token"]?.stringValue),
            androidID: try XCTUnwrap(access["androidId"]?.stringValue))
        XCTAssertEqual(pairs(GoogleAccount.accessTokenForm(master)), try pairs(access["form"]))
    }

    private func makeClient(_ fake: FakeTransport, nowMillis: Double = 1_765_563_600_000) -> ProtectClient {
        ProtectClient(transport: fake, now: { Date(timeIntervalSince1970: nowMillis / 1000) })
    }

    func testTheSharedRecordsReadAsExpected() async throws {
        let records = try fixture("records")
        let expected = try XCTUnwrap(records["expected"])
        let fake = FakeTransport()
        fake.on("app_launch", json: try text(try XCTUnwrap(records["answer"])))
        var session = Session(userID: "user-1", accessToken: "nest-token", transportURL: "https://transport.example")
        let snapshot = try await makeClient(fake).load(&session)

        XCTAssertEqual(snapshot.alarms.count, expected["alarmCount"]?.intValue)
        let alarm = try XCTUnwrap(snapshot.alarms.first)
        XCTAssertEqual(alarm.id, expected["alarmId"]?.stringValue)
        XCTAssertEqual(alarm.record.revision, expected["revision"]?.intValue)
        XCTAssertEqual(alarm.languageCode, expected["language"]?.stringValue)
        XCTAssertEqual(alarm.brightness?.rawValue, expected["brightness"]?.intValue)
        XCTAssertEqual(alarm.pathlight, expected["pathlight"]?.boolValue)
        XCTAssertEqual(alarm.nightlyPromise, expected["nightlyPromise"]?.boolValue)
        XCTAssertEqual(alarm.steamCheck, expected["steamCheck"]?.boolValue)
        XCTAssertEqual(alarm.headsUp, expected["headsUp"]?.boolValue)
        XCTAssertEqual(alarm.roomID, expected["roomId"]?.stringValue)
        XCTAssertEqual(alarm.structureID, expected["structureId"]?.stringValue)
        XCTAssertEqual(alarm.batteryHealthy, expected["batteryHealthy"]?.boolValue)
        XCTAssertEqual(alarm.batteryLevel, expected["batteryLevel"]?.intValue)
        XCTAssertEqual(alarm.allClear, expected["allClear"]?.boolValue)
        XCTAssertEqual(alarm.model, expected["model"]?.stringValue)
        XCTAssertEqual(alarm.softwareVersion, expected["softwareVersion"]?.stringValue)
        XCTAssertEqual(alarm.replaceBy?.timeIntervalSince1970, expected["replaceBySeconds"]?.doubleValue)
        XCTAssertEqual(alarm.selfTests.map { [$0.part, $0.passed ? "true" : "false"] },
                       try XCTUnwrap(expected["selfTests"]?.arrayValue).map {
                           [$0["part"]?.stringValue ?? "", $0["passed"]?.boolValue == true ? "true" : "false"]
                       })
        XCTAssertEqual(snapshot.rooms(structureID: alarm.structureID).map { [$0.id, $0.name] },
                       try XCTUnwrap(expected["rooms"]?.arrayValue).map {
                           [$0["id"]?.stringValue ?? "", $0["name"]?.stringValue ?? ""]
                       })
        XCTAssertEqual(session.transportURL, expected["transportUrl"]?.stringValue)
    }

    func testTheSharedWriteSendsTheSharedMergeBody() async throws {
        let shared = try fixture("merge-body")
        let answers = try XCTUnwrap(shared["answers"])
        let fake = FakeTransport()
        fake.on("iframerpc", json: try text(try XCTUnwrap(answers["iframerpc"])))
        fake.on("issue_jwt", json: try text(try XCTUnwrap(answers["issue_jwt"])))
        fake.on("/session", json: try text(try XCTUnwrap(answers["session"])))
        fake.on("app_launch", json: try text(try XCTUnwrap(fixture("records")["answer"])))
        fake.on("/v6/put", json: try text(try XCTUnwrap(answers["put"])))

        let client = makeClient(fake, nowMillis: try XCTUnwrap(shared["nowMillis"]?.doubleValue))
        var session = try await client.signIn(Sample.signIn)
        let loaded = try await client.load(&session)
        let alarm = try XCTUnwrap(loaded.alarms.first)
        let result = try await client.apply(try change(try XCTUnwrap(shared["change"])), to: alarm, session: session)

        let expected = try XCTUnwrap(shared["request"])
        let put = try XCTUnwrap(fake.requests.last)
        XCTAssertEqual(put.url?.absoluteString, expected["url"]?.stringValue)
        XCTAssertEqual(put.httpMethod, "POST")
        for (name, value) in try XCTUnwrap(expected["headers"]?.objectValue) {
            XCTAssertEqual(put.value(forHTTPHeaderField: name), value.stringValue, name)
        }
        XCTAssertEqual(try fake.body(of: "/v6/put"), expected["body"])

        let wanted = try XCTUnwrap(shared["result"])
        XCTAssertEqual(result.key, wanted["key"]?.stringValue)
        XCTAssertEqual(result.revision, wanted["revision"]?.intValue)
        XCTAssertEqual(result.storedAt.timeIntervalSince1970 * 1000, wanted["storedAtMillis"]?.doubleValue)
    }
}
