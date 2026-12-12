import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import ProtectCore

/// Answers by matching the request URL. Every answer and serial here is made up.
final class FakeTransport: HTTPTransport, @unchecked Sendable {
    var routes: [(match: String, reply: HTTPReply)] = []
    private(set) var requests: [URLRequest] = []

    func on(_ match: String, status: Int = 200, json: String, setCookies: [String] = [], contentType: String = "application/json") {
        routes.append((match, HTTPReply(status: status, body: Data(json.utf8), contentType: contentType, setCookies: setCookies)))
    }

    func send(_ request: URLRequest) async throws -> HTTPReply {
        requests.append(request)
        let url = request.url?.absoluteString ?? ""
        guard let route = routes.first(where: { url.contains($0.match) }) else {
            throw ProtectError.network("no fake route for \(url)")
        }
        return route.reply
    }

    func body(of match: String) throws -> JSONValue {
        let request = try XCTUnwrapRequest(requests.first { $0.url?.absoluteString.contains(match) == true })
        return try JSONDecoder().decode(JSONValue.self, from: request.httpBody ?? Data())
    }
}

struct MissingRequest: Error {}

func XCTUnwrapRequest(_ request: URLRequest?) throws -> URLRequest {
    guard let request else { throw MissingRequest() }
    return request
}

enum Sample {
    static let signIn = SignIn(
        issueTokenURL: "https://accounts.google.com/o/oauth2/iframerpc?action=issueToken&client_id=fake",
        cookies: "SID=old; HSID=h; SSID=s"
    )

    static let topaz = """
    {"object_key":"topaz.FAKESERIAL","object_revision":-12,"object_timestamp":1765560000000,
     "value":{"night_light_enable":true,"ntp_green_led_enable":false,"night_light_brightness":2,
     "ntp_green_led_brightness":2,"steam_detection_enable":true,"heads_up_enable":true,
     "device_locale":"nl_NL","where_id":"room-1","spoken_where_id":"room-1","structure_id":"home-1",
     "smoke_status":0,"co_status":0,"heat_status":0,"battery_health_state":0,"battery_level":4749,
     "software_version":"3.4rc6","model":"Topaz-2.33","replace_by_date_utc_secs":1900000000,
     "component_smoke_test_passed":true,"component_co_test_passed":true}}
    """

    static let where_ = """
    {"object_key":"where.home-1","object_revision":3,"object_timestamp":1765560000000,
     "value":{"wheres":[{"where_id":"room-2","name":"Kitchen"},{"where_id":"room-1","name":"Hallway"}]}}
    """

    static func signedInTransport() -> FakeTransport {
        let fake = FakeTransport()
        fake.on("iframerpc", json: #"{"access_token":"google-token","expires_in":3599}"#,
                setCookies: ["SID=new; Domain=.google.com; Path=/", "HSID=; Max-Age=0"])
        fake.on("issue_jwt", json: #"{"jwt":"service-jwt"}"#)
        fake.on("/session", json: #"{"userid":"user-1","access_token":"nest-token","urls":{"transport_url":"https://transport.example"}}"#)
        fake.on("app_launch", json: "{\"updated_buckets\":[\(topaz),\(where_)],\"service_urls\":{\"urls\":{\"transport_url\":\"https://transport2.example\"}}}")
        fake.on("/v6/put", json: #"{"objects":[{"object_key":"topaz.FAKESERIAL","object_revision":-11,"object_timestamp":1765563600000}]}"#)
        return fake
    }
}
