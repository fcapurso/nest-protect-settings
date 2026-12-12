import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// The sign-in and session steps follow ha-nest-protect
// (https://github.com/iMicknl/ha-nest-protect, MIT licence, see NOTICE).
// No Google client ids, secrets or app signatures live in this code: the
// issue_token URL the user pastes in carries everything Google needs.

/// What the user pastes in once. Stored in the Keychain by the app.
public struct SignIn: Codable, Equatable, Sendable {
    public var issueTokenURL: String
    public var cookies: String

    public init(issueTokenURL: String, cookies: String) {
        self.issueTokenURL = issueTokenURL.trimmingCharacters(in: .whitespacesAndNewlines)
        self.cookies = cookies.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// A quick check of the pasted values, before any network call.
    public var problem: String? {
        guard let url = URL(string: issueTokenURL), url.scheme == "https",
              url.host == "accounts.google.com" else {
            return "The issue_token URL should start with https://accounts.google.com"
        }
        if !issueTokenURL.contains("iframerpc") {
            return "The issue_token URL should be the iframerpc call"
        }
        if cookies.isEmpty || !cookies.contains("=") {
            return "The cookies should be a list of name=value pairs"
        }
        return nil
    }
}

/// An open session with the service.
public struct Session: Equatable, Sendable {
    public var userID: String
    public var accessToken: String
    public var transportURL: String
}

/// One step of the "is the API still there" check.
public struct CheckStep: Equatable, Sendable, Identifiable {
    public var id: String { name }
    public var name: String
    public var passed: Bool
    public var detail: String
    public var seconds: Double
}

public final class ProtectClient: @unchecked Sendable {
    public static let serviceHost = "https://home.nest.com"
    static let jwtURL = "https://nestauthproxyservice-pa.googleapis.com/v1/issue_jwt"
    static let userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
    static let bucketTypes = ["buckets", "structure", "topaz", "where", "safety", "user"]

    private let transport: HTTPTransport
    /// For Google's Android sign-in endpoint, which needs a connection without ALPN.
    private let authTransport: HTTPTransport
    private let now: @Sendable () -> Date

    /// The cookie string after Google rotated some of its values.
    /// The app saves it back to the Keychain so the next sign-in still works.
    public private(set) var rotatedCookies: String?

    public init(transport: HTTPTransport = URLSessionTransport(), authTransport: HTTPTransport? = nil,
                now: @escaping @Sendable () -> Date = { Date() }) {
        self.transport = transport
        self.authTransport = authTransport ?? transport
        self.now = now
    }

    /// A Google access token from either kind of sign-in.
    public func googleAccessToken(_ credential: Credential) async throws -> String {
        switch credential {
        case .masterToken(let master):
            return try await GoogleAccount.accessToken(master, transport: authTransport)
        case .cookies(let signIn):
            return try await googleAccessToken(signIn)
        }
    }

    /// Both sign-in steps in one, from either kind of sign-in.
    public func signIn(_ credential: Credential) async throws -> Session {
        let token = try await googleAccessToken(credential)
        return try await openSession(googleAccessToken: token)
    }

    /// Swaps the one-time token from the sign-in page for a lasting master token.
    public func exchange(email: String, oauthToken: String) async throws -> MasterToken {
        try await GoogleAccount.exchange(email: email, oauthToken: oauthToken, transport: authTransport)
    }

    // MARK: Sign in

    /// Turns the pasted sign-in into a Google access token.
    public func googleAccessToken(_ signIn: SignIn) async throws -> String {
        guard let url = URL(string: signIn.issueTokenURL) else {
            throw ProtectError.signInExpired("issue_token URL is not a URL")
        }
        var request = URLRequest(url: url)
        request.setValue("cors", forHTTPHeaderField: "Sec-Fetch-Mode")
        request.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue("XmlHttpRequest", forHTTPHeaderField: "X-Requested-With")
        request.setValue("https://accounts.google.com/o/oauth2/iframe", forHTTPHeaderField: "Referer")
        request.setValue(signIn.cookies, forHTTPHeaderField: "Cookie")

        let reply = try await transport.send(request)

        // Rotated values apply at once, even if this call then fails.
        // Deletions only count once the call succeeded.
        let (updated, deleted) = Cookies.collect(reply.setCookies, now: now())
        var cookies = signIn.cookies
        if !updated.isEmpty {
            cookies = Cookies.merge(cookies, updated: updated)
            rotatedCookies = cookies
        }

        if reply.status == 429 { throw ProtectError.throttled }
        if reply.status >= 500 || reply.status == 408 {
            throw ProtectError.service(status: reply.status, step: "getting a Google access token")
        }
        guard reply.contentType.contains("json"), let json = try? decode(reply.body) else {
            // Google shows an HTML page when it rate limits.
            throw ProtectError.throttled
        }
        if let error = json["error"]?.stringValue {
            let detail = json["detail"]?.stringValue
            throw ProtectError.signInExpired(detail.map { "\(error) - \($0)" } ?? error)
        }
        guard let token = json["access_token"]?.stringValue else {
            throw ProtectError.unexpected("no access_token from Google")
        }
        if !deleted.isEmpty {
            rotatedCookies = Cookies.merge(cookies, updated: [:], deleted: deleted)
        }
        return token
    }

    /// Opens a session with the service, from a Google access token.
    public func openSession(googleAccessToken token: String) async throws -> Session {
        var jwtRequest = URLRequest(url: URL(string: Self.jwtURL)!)
        jwtRequest.httpMethod = "POST"
        jwtRequest.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        jwtRequest.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        jwtRequest.setValue(Self.serviceHost, forHTTPHeaderField: "Referer")
        jwtRequest.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        jwtRequest.httpBody = formEncode([
            ("embed_google_oauth_access_token", "true"),
            ("expire_after", "3600s"),
            ("google_oauth_access_token", token),
            ("policy_id", "authproxy-oauth-policy"),
        ])
        let jwtReply = try await transport.send(jwtRequest)
        try checkStatus(jwtReply, step: "getting a service token")
        guard let jwt = try decode(jwtReply.body)["jwt"]?.stringValue else {
            throw ProtectError.unexpected("no jwt in the service token answer")
        }

        var sessionRequest = URLRequest(url: URL(string: Self.serviceHost + "/session")!)
        sessionRequest.setValue("Basic \(jwt)", forHTTPHeaderField: "Authorization")
        sessionRequest.setValue("G_ENABLED_IDPS=google; eu_cookie_accepted=1; cztoken=\(jwt)", forHTTPHeaderField: "Cookie")
        let sessionReply = try await transport.send(sessionRequest)
        try checkStatus(sessionReply, step: "opening a session")
        let json = try decode(sessionReply.body)
        if json["error"] != nil {
            throw ProtectError.unexpected("the session answer holds an error")
        }
        guard let userID = json["userid"]?.stringValue,
              let accessToken = json["access_token"]?.stringValue,
              let transport = json["urls"]?["transport_url"]?.stringValue else {
            throw ProtectError.unexpected("the session answer lacks userid, access_token or transport_url")
        }
        return Session(userID: userID, accessToken: accessToken, transportURL: transport)
    }

    /// Both sign-in steps in one.
    public func signIn(_ signIn: SignIn) async throws -> Session {
        let token = try await googleAccessToken(signIn)
        return try await openSession(googleAccessToken: token)
    }

    // MARK: Read

    /// Reads every record of the account in one call.
    public func load(_ session: inout Session) async throws -> Snapshot {
        let url = URL(string: "\(Self.serviceHost)/api/0.1/user/\(session.userID)/app_launch")!
        var request = serviceRequest(url: url, session: session)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(JSONValue.object([
            "known_bucket_types": .array(Self.bucketTypes.map(JSONValue.string)),
            "known_bucket_versions": .array([]),
        ]))
        let reply = try await transport.send(request)
        try checkStatus(reply, step: "reading the records")
        let json = try decode(reply.body)
        if json["error"] != nil {
            throw ProtectError.unexpected("the records answer holds an error")
        }
        guard let list = json["updated_buckets"]?.arrayValue else {
            throw ProtectError.unexpected("no updated_buckets in the records answer")
        }
        // The transport host can change between sessions.
        if let transport = json["service_urls"]?["urls"]?["transport_url"]?.stringValue {
            session.transportURL = transport
        }
        return Snapshot(buckets: list.compactMap(Bucket.init(json:)), fetchedAt: now())
    }

    // MARK: Write

    /// Sends one setting change, the way the official app does: a MERGE of only
    /// the changed fields, on top of the revision the app last read.
    public func apply(_ change: SettingChange, to alarm: SmokeAlarm, session: Session) async throws -> WriteResult {
        let fields = change.fields
        try checkWritable(fields)
        guard alarm.record.type == "topaz" else { throw ProtectError.fieldNotAllowed(alarm.record.key) }

        var request = serviceRequest(url: URL(string: "\(session.transportURL)/v6/put")!, session: session)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let millis = Int(now().timeIntervalSince1970 * 1000)
        request.httpBody = try JSONEncoder().encode(JSONValue.object([
            "session": .string("macos-\(session.userID)-\(millis)"),
            "objects": .array([.object([
                "object_key": .string(alarm.record.key),
                "base_object_revision": .number(Double(alarm.record.revision)),
                "op": .string("MERGE"),
                "value": .object(fields),
            ])]),
        ]))
        let reply = try await transport.send(request)
        try checkStatus(reply, step: "saving \(change.label)")
        let json = (try? decode(reply.body)) ?? .null
        let objects = json["objects"]?.arrayValue ?? []
        let mine = objects.first { $0["object_key"]?.stringValue == alarm.record.key }
        return WriteResult(
            key: alarm.record.key,
            revision: mine?["object_revision"]?.intValue ?? alarm.record.revision,
            storedAt: mine?["object_timestamp"]?.doubleValue.map { Date(timeIntervalSince1970: $0 / 1000) } ?? now()
        )
    }

    // MARK: Check

    /// The same check, for a pasted sign-in.
    public func check(_ signIn: SignIn) async -> [CheckStep] {
        await check(.cookies(signIn))
    }

    /// Runs each step once and says which still work. Reads only.
    public func check(_ credential: Credential) async -> [CheckStep] {
        var steps: [CheckStep] = []
        func run<T>(_ name: String, _ body: () async throws -> (T, String)) async -> T? {
            let start = Date()
            do {
                let (value, detail) = try await body()
                steps.append(CheckStep(name: name, passed: true, detail: detail, seconds: Date().timeIntervalSince(start)))
                return value
            } catch {
                steps.append(CheckStep(name: name, passed: false, detail: error.localizedDescription, seconds: Date().timeIntervalSince(start)))
                return nil
            }
        }
        guard let token = await run("Google sign-in", { (try await googleAccessToken(credential), "access token received") }),
              var session = await run("Service session", { (try await openSession(googleAccessToken: token), "session open") })
        else { return steps }
        _ = await run("Read records") { () async throws -> (Snapshot, String) in
            let snapshot = try await load(&session)
            let count = snapshot.alarms.count
            return (snapshot, "\(count) smoke alarm\(count == 1 ? "" : "s") found")
        }
        return steps
    }

    // MARK: Helpers

    private func serviceRequest(url: URL, session: Session) -> URLRequest {
        var request = URLRequest(url: url)
        request.setValue("Basic \(session.accessToken)", forHTTPHeaderField: "Authorization")
        request.setValue(session.userID, forHTTPHeaderField: "X-nl-user-id")
        request.setValue("1", forHTTPHeaderField: "X-nl-protocol-version")
        request.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        return request
    }

    private func checkStatus(_ reply: HTTPReply, step: String) throws {
        if reply.status == 401 || reply.status == 403 {
            throw ProtectError.signInExpired("\(reply.status) while \(step)")
        }
        if reply.status == 429 { throw ProtectError.throttled }
        guard (200..<300).contains(reply.status) else {
            throw ProtectError.service(status: reply.status, step: step)
        }
    }

    private func decode(_ data: Data) throws -> JSONValue {
        do {
            return try JSONDecoder().decode(JSONValue.self, from: data)
        } catch {
            throw ProtectError.unexpected("the answer is not JSON")
        }
    }

    private func formEncode(_ pairs: [(String, String)]) -> Data {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        let body = pairs.map { key, value in
            "\(key)=\(value.addingPercentEncoding(withAllowedCharacters: allowed) ?? value)"
        }.joined(separator: "&")
        return Data(body.utf8)
    }
}
