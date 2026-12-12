import Foundation

public enum ProtectError: Error, Equatable, LocalizedError {
    /// Google refused the pasted sign-in. The user must paste a new one.
    case signInExpired(String)
    /// Google or the service asks to slow down.
    case throttled
    /// The service answered with an error status.
    case service(status: Int, step: String)
    /// The network call itself failed.
    case network(String)
    /// The answer did not have the expected shape. The API may have changed.
    case unexpected(String)
    /// A write was refused before sending because it names a field this app may not change.
    case fieldNotAllowed(String)
    /// The device is not in the account.
    case deviceNotFound

    public var errorDescription: String? {
        switch self {
        case .signInExpired(let detail):
            return "Google no longer accepts the saved sign-in (\(detail)). Paste a new one."
        case .throttled:
            return "Google asks to slow down. Try again in a few minutes."
        case .service(let status, let step):
            return "The service answered \(status) while \(step)."
        case .network(let detail):
            return "Network error: \(detail)"
        case .unexpected(let detail):
            return "Unexpected answer: \(detail). The API may have changed."
        case .fieldNotAllowed(let field):
            return "Refused to write \(field). Only the listed settings may be changed."
        case .deviceNotFound:
            return "The smoke alarm was not found in this account."
        }
    }
}
