import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// The master token sign-in follows ha-nest-protect and gpsoauth
// (https://github.com/simon-weber/gpsoauth), both MIT licence, see NOTICE.
// It is the way Android stays signed in to a Google account. The two
// signatures below are the public signing certificate hashes of Google Play
// services and of the Google Home app. They are not secrets: they are printed
// in gpsoauth, glocaltokens and ha-nest-protect, and every Android phone sends
// them. Filippo accepted them in the repository on 12 December 2026, as the
// one exception to the rule of no Google identifiers in the code.

/// A lasting sign-in to the Google account, as an Android device holds it.
public struct MasterToken: Codable, Equatable, Sendable {
    public var email: String
    public var token: String
    /// A random device id, made once and kept with the token.
    public var androidID: String

    public init(email: String, token: String, androidID: String) {
        self.email = email
        self.token = token
        self.androidID = androidID
    }

    public static func newAndroidID() -> String {
        (0..<8).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
    }
}

/// How the app signs in: the lasting master token, or the pasted browser values.
public enum Credential: Codable, Equatable, Sendable {
    case masterToken(MasterToken)
    case cookies(SignIn)

    public var label: String {
        switch self {
        case .masterToken(let token): return "Google account \(token.email)"
        case .cookies: return "Pasted browser sign-in"
        }
    }
}

public enum GoogleAccount {
    /// Google's Android sign-in endpoint. It refuses TLS connections that offer
    /// ALPN, so the app sends these requests over its own HTTP/1.1 connection.
    public static let authURL = URL(string: "https://android.clients.google.com/auth")!
    /// The page Android shows when a Google account is added. Signing in there
    /// leaves a one-time oauth_token cookie on accounts.google.com.
    public static let embeddedSetupURL = URL(string: "https://accounts.google.com/EmbeddedSetup")!
    public static let oauthTokenCookie = "oauth_token"

    static let playServicesSignature = "38918a453d07199354f8b19af05ec6562ced5788"
    static let homeAppPackage = "com.google.android.apps.chromecast.app"
    static let homeAppSignature = "24bb24c05e47e0aefa68a58a766179d9b613a600"
    static let nestService = "oauth2:https://www.googleapis.com/auth/nest-account"
    /// Credential errors: the token can no longer be used and the user must sign in again.
    static let credentialErrors: Set<String> = [
        "BadAuthentication", "NeedsBrowser", "NotVerified", "TermsNotAgreed",
        "CaptchaRequired", "AccountDeleted", "AccountDisabled", "ServiceDisabled",
    ]

    /// The form that swaps the one-time oauth_token for a master token.
    public static func exchangeForm(email: String, oauthToken: String, androidID: String) -> [(String, String)] {
        [
            ("accountType", "HOSTED_OR_GOOGLE"),
            ("Email", email),
            ("has_permission", "1"),
            ("add_account", "1"),
            ("ACCESS_TOKEN", "1"),
            ("Token", oauthToken),
            ("service", "ac2dm"),
            ("source", "android"),
            ("androidId", androidID),
            ("device_country", "us"),
            ("operatorCountry", "us"),
            ("lang", "en"),
            ("sdk_version", "17"),
            ("google_play_services_version", "240913000"),
            ("client_sig", playServicesSignature),
            ("callerSig", playServicesSignature),
            ("droidguard_results", "dummy123"),
        ]
    }

    /// The form that turns the master token into a short-lived access token for the Nest service.
    public static func accessTokenForm(_ master: MasterToken) -> [(String, String)] {
        [
            ("accountType", "HOSTED_OR_GOOGLE"),
            ("Email", master.email),
            ("has_permission", "1"),
            ("EncryptedPasswd", master.token),
            ("service", nestService),
            ("source", "android"),
            ("androidId", master.androidID),
            ("app", homeAppPackage),
            ("client_sig", homeAppSignature),
            ("device_country", "us"),
            ("operatorCountry", "us"),
            ("lang", "en"),
            ("sdk_version", "17"),
            ("google_play_services_version", "240913000"),
        ]
    }

    public static func encode(_ form: [(String, String)]) -> Data {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        let body = form.map { key, value in
            "\(key)=\(value.addingPercentEncoding(withAllowedCharacters: allowed) ?? value)"
        }.joined(separator: "&")
        return Data(body.utf8)
    }

    /// The endpoint answers with key=value lines.
    public static func parse(_ data: Data) -> [String: String] {
        var result: [String: String] = [:]
        for line in String(decoding: data, as: UTF8.self).split(separator: "\n") {
            guard let eq = line.firstIndex(of: "=") else { continue }
            result[String(line[..<eq])] = String(line[line.index(after: eq)...]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return result
    }

    public static func request(_ form: [(String, String)]) -> URLRequest {
        var request = URLRequest(url: authURL)
        request.httpMethod = "POST"
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.setValue("GoogleAuth/1.4", forHTTPHeaderField: "User-Agent")
        request.httpBody = encode(form)
        return request
    }

    /// Swaps the one-time oauth_token from the sign-in page for a lasting master token.
    public static func exchange(email: String, oauthToken: String, androidID: String = MasterToken.newAndroidID(),
                                transport: HTTPTransport) async throws -> MasterToken {
        let reply = try await transport.send(request(exchangeForm(email: email, oauthToken: oauthToken, androidID: androidID)))
        let fields = parse(reply.body)
        if let token = fields["Token"], !token.isEmpty {
            return MasterToken(email: email, token: token, androidID: androidID)
        }
        throw failure(fields, status: reply.status, step: "exchanging the sign-in for a lasting token")
    }

    /// A short-lived access token for the Nest service, from the master token.
    public static func accessToken(_ master: MasterToken, transport: HTTPTransport) async throws -> String {
        let reply = try await transport.send(request(accessTokenForm(master)))
        let fields = parse(reply.body)
        if let auth = fields["Auth"], !auth.isEmpty { return auth }
        throw failure(fields, status: reply.status, step: "getting an access token from the Google account")
    }

    static func failure(_ fields: [String: String], status: Int, step: String) -> ProtectError {
        if let error = fields["Error"] {
            if credentialErrors.contains(error) { return .signInExpired(error) }
            return .unexpected("Google answered \(error) while \(step)")
        }
        if status == 429 { return .throttled }
        if status == 403 { return .signInExpired("403 while \(step)") }
        return .service(status: status, step: step)
    }
}
