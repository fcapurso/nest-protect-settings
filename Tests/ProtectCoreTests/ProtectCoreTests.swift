import Foundation
import XCTest
@testable import ProtectCore

final class SettingsTests: XCTestCase {
    func testEveryChangeWritesOnlyAllowedFields() throws {
        let changes: [SettingChange] = [
            .pathlight(true), .nightlyPromise(false), .brightness(.high), .steamCheck(true),
            .headsUp(false), .language(.englishUS), .room(whereID: "room-1"),
        ]
        for change in changes {
            XCTAssertNoThrow(try checkWritable(change.fields), change.label)
        }
    }

    func testFieldsMatchWhatTheOfficialAppSends() {
        XCTAssertEqual(SettingChange.pathlight(true).fields,
                       ["night_light_enable": .bool(true), "night_light_continuous": .bool(false)])
        XCTAssertEqual(SettingChange.brightness(.low).fields,
                       ["night_light_brightness": .number(1), "ntp_green_led_brightness": .number(1)])
        XCTAssertEqual(SettingChange.language(.englishUS).fields, ["device_locale": .string("en_US")])
        XCTAssertEqual(SettingChange.room(whereID: "r").fields,
                       ["where_id": .string("r"), "spoken_where_id": .string("r")])
    }

    func testRiskyFieldsAreRefused() {
        for field in ["software_version", "hushed_state", "smoke_status", "gesture_hush_enable", "auto_away"] {
            XCTAssertThrowsError(try checkWritable([field: .bool(true)])) { error in
                XCTAssertEqual(error as? ProtectError, .fieldNotAllowed(field))
            }
        }
    }
}

final class CookieTests: XCTestCase {
    func testMergeKeepsOrderUpdatesAndDeletes() {
        let merged = Cookies.merge("A=1; B=2; C=3", updated: ["B": "20", "D": "4"], deleted: ["C"])
        XCTAssertEqual(merged, "A=1; B=20; D=4")
    }

    func testFreshValueWinsOverDeletionInSameResponse() {
        let (updated, deleted) = Cookies.collect(["SID=; Max-Age=0; Domain=accounts.google.com", "SID=fresh; Domain=.google.com"])
        XCTAssertEqual(updated, ["SID": "fresh"])
        XCTAssertTrue(deleted.isEmpty)
    }

    func testExpiresInThePastDeletes() {
        let cookie = Cookies.parse(setCookie: "X=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Priority=HIGH")
        XCTAssertEqual(cookie?.deletes, true)
    }
}

final class ClientTests: XCTestCase {
    func testSignInReadAndRotateCookies() async throws {
        let fake = Sample.signedInTransport()
        let client = ProtectClient(transport: fake)
        var session = try await client.signIn(Sample.signIn)
        XCTAssertEqual(session, Session(userID: "user-1", accessToken: "nest-token", transportURL: "https://transport.example"))
        XCTAssertEqual(client.rotatedCookies, "SID=new; SSID=s")

        let snapshot = try await client.load(&session)
        XCTAssertEqual(session.transportURL, "https://transport2.example")
        let alarm = try XCTUnwrap(snapshot.alarms.first)
        XCTAssertEqual(alarm.language, .dutch)
        XCTAssertEqual(alarm.brightness, .medium)
        XCTAssertEqual(alarm.batteryHealthy, true)
        XCTAssertTrue(alarm.allClear)
        XCTAssertEqual(snapshot.rooms(structureID: alarm.structureID).map(\.name), ["Hallway", "Kitchen"])

        let jwtRequest = try XCTUnwrap(fake.requests.first { $0.url?.absoluteString.contains("issue_jwt") == true })
        XCTAssertEqual(jwtRequest.value(forHTTPHeaderField: "Authorization"), "Bearer google-token")
    }

    func testWriteSendsOneMergeOnTheReadRevision() async throws {
        let fake = Sample.signedInTransport()
        let client = ProtectClient(transport: fake)
        var session = try await client.signIn(Sample.signIn)
        let loaded = try await client.load(&session)
        let alarm = try XCTUnwrap(loaded.alarms.first)

        let result = try await client.apply(.language(.englishUS), to: alarm, session: session)
        XCTAssertEqual(result.revision, -11)

        let body = try fake.body(of: "/v6/put")
        let object = try XCTUnwrap(body["objects"]?.arrayValue?.first)
        XCTAssertEqual(object["object_key"], .string("topaz.FAKESERIAL"))
        XCTAssertEqual(object["base_object_revision"], .number(-12))
        XCTAssertEqual(object["op"], .string("MERGE"))
        XCTAssertEqual(object["value"], .object(["device_locale": .string("en_US")]))
        let put = try XCTUnwrap(fake.requests.last)
        XCTAssertEqual(put.url?.absoluteString, "https://transport2.example/v6/put")
        XCTAssertEqual(put.value(forHTTPHeaderField: "Authorization"), "Basic nest-token")
    }

    func testGoogleErrorMeansSignInExpired() async {
        let fake = FakeTransport()
        fake.on("iframerpc", json: #"{"error":"USER_LOGGED_OUT","detail":"No active session found."}"#)
        do {
            _ = try await ProtectClient(transport: fake).signIn(Sample.signIn)
            XCTFail("expected an error")
        } catch {
            XCTAssertEqual(error as? ProtectError, .signInExpired("USER_LOGGED_OUT - No active session found."))
        }
    }

    func testHTMLFromGoogleMeansThrottled() async {
        let fake = FakeTransport()
        fake.on("iframerpc", json: "<html>unusual traffic</html>", contentType: "text/html")
        do {
            _ = try await ProtectClient(transport: fake).signIn(Sample.signIn)
            XCTFail("expected an error")
        } catch {
            XCTAssertEqual(error as? ProtectError, .throttled)
        }
    }

    func testCheckReportsEachStep() async {
        let steps = await ProtectClient(transport: Sample.signedInTransport()).check(Sample.signIn)
        XCTAssertEqual(steps.map(\.name), ["Google sign-in", "Service session", "Read records"])
        XCTAssertTrue(steps.allSatisfy(\.passed))
        XCTAssertEqual(steps.last?.detail, "1 smoke alarm found")
    }

    func testCheckStopsAtFirstFailure() async {
        let fake = Sample.signedInTransport()
        fake.routes.removeAll { $0.match == "issue_jwt" }
        fake.on("issue_jwt", status: 404, json: "{}")
        let steps = await ProtectClient(transport: fake).check(Sample.signIn)
        XCTAssertEqual(steps.map(\.passed), [true, false])
    }

    func testSignInProblemSpotsWrongPaste() {
        XCTAssertNil(Sample.signIn.problem)
        XCTAssertNotNil(SignIn(issueTokenURL: "https://example.com/x", cookies: "a=b").problem)
        XCTAssertNotNil(SignIn(issueTokenURL: Sample.signIn.issueTokenURL, cookies: "").problem)
    }
}
