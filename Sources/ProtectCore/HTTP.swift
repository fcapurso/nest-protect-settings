import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// What the client needs back from one HTTP call.
public struct HTTPReply: Sendable {
    public var status: Int
    public var body: Data
    public var contentType: String
    /// Each Set-Cookie header on its own, unjoined.
    public var setCookies: [String]

    public init(status: Int, body: Data, contentType: String = "application/json", setCookies: [String] = []) {
        self.status = status
        self.body = body
        self.contentType = contentType
        self.setCookies = setCookies
    }
}

/// Sends a request. Tests pass a fake, the app passes `URLSessionTransport`.
public protocol HTTPTransport: Sendable {
    func send(_ request: URLRequest) async throws -> HTTPReply
}

/// The real transport. It keeps no cookie store of its own, because the
/// client sends the Google cookies by hand and must see every rotation.
public final class URLSessionTransport: HTTPTransport, @unchecked Sendable {
    private let session: URLSession

    public init(timeout: TimeInterval = 30) {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.timeoutIntervalForRequest = timeout
        config.urlCache = nil
        session = URLSession(configuration: config)
    }

    public func send(_ request: URLRequest) async throws -> HTTPReply {
        try await withCheckedThrowingContinuation { continuation in
            let task = session.dataTask(with: request) { data, response, error in
                if let error {
                    continuation.resume(throwing: ProtectError.network(error.localizedDescription))
                    return
                }
                guard let http = response as? HTTPURLResponse else {
                    continuation.resume(throwing: ProtectError.unexpected("No HTTP response"))
                    return
                }
                let contentType = (http.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
                continuation.resume(returning: HTTPReply(
                    status: http.statusCode,
                    body: data ?? Data(),
                    contentType: contentType,
                    setCookies: Self.setCookieHeaders(http)
                ))
            }
            task.resume()
        }
    }

    /// Foundation joins repeated Set-Cookie headers with commas, and cookie
    /// dates hold commas too. HTTPCookie knows how to split them, so the
    /// cookies are parsed with it and written back as one header each.
    static func setCookieHeaders(_ response: HTTPURLResponse) -> [String] {
        var fields: [String: String] = [:]
        for (key, value) in response.allHeaderFields {
            if let key = key as? String, let value = value as? String {
                fields[key] = value
            }
        }
        guard let url = response.url else { return [] }
        return HTTPCookie.cookies(withResponseHeaderFields: fields, for: url).map { cookie in
            var header = "\(cookie.name)=\(cookie.value)"
            if let expires = cookie.expiresDate, expires <= Date() {
                header += "; Max-Age=0"
            }
            return header
        }
    }
}
