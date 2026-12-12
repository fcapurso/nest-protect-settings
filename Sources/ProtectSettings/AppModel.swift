import Foundation
import ProtectCore
import SwiftUI

/// A change this app sent, kept so the window can say what is still on its way.
struct SentChange: Identifiable, Equatable {
    let id = UUID()
    let label: String
    let sentAt: Date
    let storedAt: Date
}

@MainActor
final class AppModel: ObservableObject {
    enum Phase: Equatable {
        case needsSignIn
        case loading
        case ready
        case failed(String)
    }

    @Published var phase: Phase = .needsSignIn
    @Published var snapshot: Snapshot?
    @Published var selectedKey: String?
    @Published var sent: [SentChange] = []
    @Published var checkSteps: [CheckStep] = []
    @Published var checkRanAt: Date?
    @Published var busy = false
    @Published var message: String?

    private var signIn: SignIn?
    /// True once the current sign-in worked, so only a working one goes to the Keychain.
    private var signInConfirmed = false
    private let client = ProtectClient()

    init() {
        signIn = Keychain.load()
        signInConfirmed = signIn != nil
        phase = signIn == nil ? .needsSignIn : .loading
    }

    var hasSignIn: Bool { signIn != nil }

    var alarm: SmokeAlarm? {
        guard let snapshot else { return nil }
        if let selectedKey, let alarm = snapshot.alarm(key: selectedKey) { return alarm }
        return snapshot.alarms.first
    }

    var rooms: [Room] {
        snapshot?.rooms(structureID: alarm?.structureID) ?? []
    }

    // MARK: Sign-in

    func saveSignIn(issueTokenURL: String, cookies: String) async {
        let candidate = SignIn(issueTokenURL: issueTokenURL, cookies: cookies)
        if let problem = candidate.problem {
            message = problem
            return
        }
        let previous = signIn
        signIn = candidate
        signInConfirmed = false
        await refresh()
        if case .ready = phase, let working = signIn {
            signInConfirmed = true
            Keychain.save(working)
            message = nil
        } else {
            signIn = previous
            signInConfirmed = previous != nil
        }
    }

    func forgetSignIn() {
        Keychain.delete()
        signIn = nil
        signInConfirmed = false
        snapshot = nil
        phase = .needsSignIn
    }

    // MARK: Read and write

    func refresh() async {
        guard let signIn else {
            phase = .needsSignIn
            return
        }
        busy = true
        defer { busy = false }
        if snapshot == nil { phase = .loading }
        do {
            var current = try await openSession(signIn)
            snapshot = try await client.load(&current)
            phase = .ready
        } catch {
            phase = .failed(error.localizedDescription)
        }
    }

    func apply(_ change: SettingChange) async {
        guard let signIn, let key = alarm?.id else { return }
        busy = true
        defer { busy = false }
        do {
            // Read again first, so the write builds on the newest revision.
            var current = try await openSession(signIn)
            let fresh = try await client.load(&current)
            guard let target = fresh.alarm(key: key) else { throw ProtectError.deviceNotFound }
            let result = try await client.apply(change, to: target, session: current)
            sent.insert(SentChange(label: change.label, sentAt: Date(), storedAt: result.storedAt), at: 0)
            snapshot = try await client.load(&current)
            message = "Saved: \(change.label). The alarm picks it up when it next checks in, which can take up to 24 hours."
        } catch {
            message = error.localizedDescription
        }
    }

    func runCheck() async {
        guard let signIn else { return }
        busy = true
        defer { busy = false }
        checkSteps = await client.check(signIn)
        checkRanAt = Date()
        saveRotatedCookies()
    }

    /// A fresh session for every action. The app runs now and then, so the
    /// extra sign-in costs little and avoids a stale session token.
    private func openSession(_ signIn: SignIn) async throws -> Session {
        let opened = try await client.signIn(signIn)
        saveRotatedCookies()
        return opened
    }

    /// Google rotates some cookies on each sign-in. Saving them keeps the next one working.
    private func saveRotatedCookies() {
        guard let rotated = client.rotatedCookies, var current = signIn, rotated != current.cookies else { return }
        current.cookies = rotated
        signIn = current
        if signInConfirmed { Keychain.save(current) }
    }
}
