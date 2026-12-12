import Foundation
import XCTest
@testable import ProtectCore

final class GoogleAccountTests: XCTestCase {
    private let master = MasterToken(email: "someone@example.com", token: "aas_et/FAKE", androidID: "0123456789abcdef")

    func testExchangeSendsTheOneTimeTokenAndKeepsTheMasterToken() async throws {
        let auth = FakeTransport()
        auth.on("android.clients.google.com/auth", json: "Token=aas_et/FAKE\nEmail=someone@example.com\n", contentType: "text/plain")
        let result = try await GoogleAccount.exchange(email: "someone@example.com", oauthToken: "oauth2_4/ONE", androidID: "0123456789abcdef", transport: auth)
        XCTAssertEqual(result, master)

        let request = try XCTUnwrap(auth.requests.first)
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.value(forHTTPHeaderField: "User-Agent"), "GoogleAuth/1.4")
        let body = String(decoding: request.httpBody ?? Data(), as: UTF8.self)
        XCTAssertTrue(body.contains("Token=oauth2_4%2FONE"), body)
        XCTAssertTrue(body.contains("ACCESS_TOKEN=1"), body)
        XCTAssertTrue(body.contains("Email=someone%40example.com"), body)
    }

    func testAccessTokenAsksForTheNestServiceOnly() async throws {
        let auth = FakeTransport()
        auth.on("android.clients.google.com/auth", json: "Auth=ya29.FAKE\nExpiry=1765600000\n", contentType: "text/plain")
        let token = try await GoogleAccount.accessToken(master, transport: auth)
        XCTAssertEqual(token, "ya29.FAKE")
        let body = String(decoding: auth.requests.first?.httpBody ?? Data(), as: UTF8.self)
        XCTAssertTrue(body.contains("service=oauth2%3Ahttps%3A%2F%2Fwww.googleapis.com%2Fauth%2Fnest-account"), body)
        XCTAssertTrue(body.contains("EncryptedPasswd=aas_et%2FFAKE"), body)
    }

    func testBadAuthenticationMeansSignInAgain() async {
        let auth = FakeTransport()
        auth.on("android.clients.google.com/auth", status: 403, json: "Error=BadAuthentication\n", contentType: "text/plain")
        do {
            _ = try await GoogleAccount.accessToken(master, transport: auth)
            XCTFail("expected an error")
        } catch {
            XCTAssertEqual(error as? ProtectError, .signInExpired("BadAuthentication"))
        }
    }

    func testMasterTokenSignInUsesTheAuthTransportThenTheService() async throws {
        let auth = FakeTransport()
        auth.on("android.clients.google.com/auth", json: "Auth=google-token\n", contentType: "text/plain")
        let service = Sample.signedInTransport()
        let client = ProtectClient(transport: service, authTransport: auth)
        let session = try await client.signIn(.masterToken(master))
        XCTAssertEqual(session.userID, "user-1")
        XCTAssertEqual(auth.requests.count, 1)
        XCTAssertFalse(service.requests.contains { $0.url?.host == "android.clients.google.com" })
        let jwt = try XCTUnwrap(service.requests.first { $0.url?.absoluteString.contains("issue_jwt") == true })
        XCTAssertEqual(jwt.value(forHTTPHeaderField: "Authorization"), "Bearer google-token")
    }

    func testCredentialSurvivesTheKeychainRoundTrip() throws {
        for credential in [Credential.masterToken(master), .cookies(Sample.signIn)] {
            let data = try JSONEncoder().encode(credential)
            XCTAssertEqual(try JSONDecoder().decode(Credential.self, from: data), credential)
        }
    }

    func testAndroidIDIsSixteenHexCharacters() {
        let id = MasterToken.newAndroidID()
        XCTAssertEqual(id.count, 16)
        XCTAssertTrue(id.allSatisfy(\.isHexDigit))
    }
}
