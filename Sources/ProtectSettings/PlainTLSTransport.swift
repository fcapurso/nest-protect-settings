import Foundation
import Network
import ProtectCore

/// Sends one HTTP/1.1 request over a TLS connection that offers no ALPN.
///
/// Google's Android sign-in endpoint answers 403 BadAuthentication when the
/// TLS handshake offers ALPN, and URLSession always offers it. gpsoauth works
/// around this the same way. Only used for android.clients.google.com.
final class PlainTLSTransport: HTTPTransport, @unchecked Sendable {
    private let timeout: TimeInterval

    init(timeout: TimeInterval = 30) {
        self.timeout = timeout
    }

    func send(_ request: URLRequest) async throws -> HTTPReply {
        guard let url = request.url, let host = url.host else {
            throw ProtectError.unexpected("request without a host")
        }
        let body = request.httpBody ?? Data()
        var head = "\(request.httpMethod ?? "GET") \(url.path.isEmpty ? "/" : url.path)\(url.query.map { "?\($0)" } ?? "") HTTP/1.1\r\n"
        head += "Host: \(host)\r\n"
        for (name, value) in request.allHTTPHeaderFields ?? [:] {
            head += "\(name): \(value)\r\n"
        }
        head += "Content-Length: \(body.count)\r\nConnection: close\r\n\r\n"
        let raw = try await exchange(host: host, port: UInt16(url.port ?? 443), payload: Data(head.utf8) + body)
        return try Self.parse(raw)
    }

    private func exchange(host: String, port: UInt16, payload: Data) async throws -> Data {
        let tls = NWProtocolTLS.Options()
        // No ALPN on purpose. Session tickets stay on, as Google expects.
        sec_protocol_options_set_tls_tickets_enabled(tls.securityProtocolOptions, true)
        sec_protocol_options_set_min_tls_protocol_version(tls.securityProtocolOptions, .TLSv12)
        let tcp = NWProtocolTCP.Options()
        tcp.connectionTimeout = Int(timeout)
        let connection = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port)!,
                                      using: NWParameters(tls: tls, tcp: tcp))
        let queue = DispatchQueue(label: "plain-tls")

        return try await withCheckedThrowingContinuation { continuation in
            let state = ResumeOnce(continuation)

            func receive() {
                connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { data, _, isComplete, error in
                    if let data { state.append(data) }
                    if let error {
                        connection.cancel()
                        state.fail(ProtectError.network(error.localizedDescription))
                    } else if isComplete {
                        connection.cancel()
                        state.succeedWithReceived()
                    } else {
                        receive()
                    }
                }
            }

            connection.stateUpdateHandler = { newState in
                switch newState {
                case .ready:
                    connection.send(content: payload, completion: .contentProcessed { error in
                        if let error {
                            connection.cancel()
                            state.fail(ProtectError.network(error.localizedDescription))
                        } else {
                            receive()
                        }
                    })
                case .failed(let error), .waiting(let error):
                    connection.cancel()
                    state.fail(ProtectError.network(error.localizedDescription))
                default:
                    break
                }
            }
            connection.start(queue: queue)
            queue.asyncAfter(deadline: .now() + timeout) {
                connection.cancel()
                state.fail(ProtectError.network("Google did not answer within \(Int(self.timeout)) seconds"))
            }
        }
    }

    /// Splits a raw HTTP/1.1 answer into status and body, undoing chunked encoding.
    static func parse(_ raw: Data) throws -> HTTPReply {
        guard let split = raw.range(of: Data("\r\n\r\n".utf8)) else {
            throw ProtectError.unexpected("an incomplete HTTP answer")
        }
        let head = String(decoding: raw[..<split.lowerBound], as: UTF8.self)
        var body = Data(raw[split.upperBound...])
        let lines = head.components(separatedBy: "\r\n")
        let parts = lines.first?.split(separator: " ") ?? []
        guard parts.count >= 2, let status = Int(parts[1]) else {
            throw ProtectError.unexpected("an HTTP answer without a status")
        }
        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            headers[line[..<colon].lowercased()] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        if headers["transfer-encoding"]?.lowercased().contains("chunked") == true {
            body = dechunk(body)
        }
        return HTTPReply(status: status, body: body, contentType: headers["content-type"] ?? "")
    }

    static func dechunk(_ data: Data) -> Data {
        var output = Data()
        var index = data.startIndex
        let crlf = Data("\r\n".utf8)
        while index < data.endIndex, let lineEnd = data.range(of: crlf, in: index..<data.endIndex) {
            let sizeText = String(decoding: data[index..<lineEnd.lowerBound], as: UTF8.self)
                .split(separator: ";").first.map(String.init) ?? ""
            guard let size = Int(sizeText.trimmingCharacters(in: .whitespaces), radix: 16), size > 0 else { break }
            let start = lineEnd.upperBound
            let end = data.index(start, offsetBy: size, limitedBy: data.endIndex) ?? data.endIndex
            output.append(data[start..<end])
            index = data.index(end, offsetBy: 2, limitedBy: data.endIndex) ?? data.endIndex
        }
        return output
    }
}

/// Resumes a continuation once, whichever callback comes first.
private final class ResumeOnce: @unchecked Sendable {
    private var continuation: CheckedContinuation<Data, Error>?
    private var received = Data()
    private let lock = NSLock()

    init(_ continuation: CheckedContinuation<Data, Error>) {
        self.continuation = continuation
    }

    func append(_ data: Data) {
        lock.lock()
        received.append(data)
        lock.unlock()
    }

    func succeedWithReceived() {
        lock.lock()
        let data = received
        lock.unlock()
        take()?.resume(returning: data)
    }

    func fail(_ error: Error) { take()?.resume(throwing: error) }

    private func take() -> CheckedContinuation<Data, Error>? {
        lock.lock()
        defer { lock.unlock() }
        let current = continuation
        continuation = nil
        return current
    }
}
