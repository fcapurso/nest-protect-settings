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
    /// When a read last reached `.ready`.
    @Published private(set) var lastRead: Date?

    /// Each read signs in to Google, so the app reads only this often.
    static let readInterval: TimeInterval = 6 * 60 * 60
    /// How often the schedule looks at the clock. A Mac that slept through the due time reads soon after waking.
    private static let checkEvery: Duration = .seconds(15 * 60)

    private var credential: Credential?
    /// True once the current credential worked, so only a working one goes to the Keychain.
    private var credentialConfirmed = false
    private let client = ProtectClient(authTransport: PlainTLSTransport())
    private var tracker = NoticeTracker()
    private let notifier = Notifier()
    /// The replace-by stage already told, kept across launches so a restart repeats nothing.
    private static let replaceStageKey = "replaceStageNotified"
    private var schedule: Task<Void, Never>?

    init() {
        credential = Keychain.load()
        credentialConfirmed = credential != nil
        phase = credential == nil ? .needsSignIn : .loading
        schedule = Task { [weak self] in
            if await self?.hasSignIn == true { await self?.refresh() }
            while !Task.isCancelled {
                try? await Task.sleep(for: Self.checkEvery)
                guard let self else { return }
                if self.readIsDue { await self.refresh() }
            }
        }
    }

    deinit { schedule?.cancel() }

    private var readIsDue: Bool {
        guard hasSignIn, !busy else { return false }
        guard let lastRead else { return true }
        return Date().timeIntervalSince(lastRead) >= Self.readInterval
    }

    /// The selected alarm's health, nil until something has been read.
    var health: AlarmHealth? { alarm.map(AlarmHealth.init(alarm:)) }

    var hasSignIn: Bool { credential != nil }

    var alarm: SmokeAlarm? {
        guard let snapshot else { return nil }
        if let selectedKey, let alarm = snapshot.alarm(key: selectedKey) { return alarm }
        return snapshot.alarms.first
    }

    var rooms: [Room] {
        snapshot?.rooms(structureID: alarm?.structureID) ?? []
    }

    // MARK: Sign-in

    /// Called by the sign-in window with the one-time token Google's page left.
    func finishGoogleSignIn(email: String, oauthToken: String) async {
        busy = true
        do {
            let master = try await client.exchange(
                email: email.trimmingCharacters(in: .whitespacesAndNewlines),
                oauthToken: oauthToken
            )
            busy = false
            await tryCredential(.masterToken(master))
        } catch {
            busy = false
            message = error.localizedDescription
        }
    }

    func saveSignIn(issueTokenURL: String, cookies: String) async {
        let candidate = SignIn(issueTokenURL: issueTokenURL, cookies: cookies)
        if let problem = candidate.problem {
            message = problem
            return
        }
        await tryCredential(.cookies(candidate))
    }

    /// Uses a new credential, and keeps it only if reading the alarm works with it.
    private func tryCredential(_ candidate: Credential) async {
        let previous = credential
        credential = candidate
        credentialConfirmed = false
        await refresh()
        if case .ready = phase, let working = credential {
            credentialConfirmed = true
            Keychain.save(working)
            message = nil
        } else {
            if case .failed(let reason) = phase { message = reason }
            credential = previous
            credentialConfirmed = previous != nil
            phase = previous == nil ? .needsSignIn : phase
        }
    }

    func forgetSignIn() {
        Keychain.delete()
        credential = nil
        credentialConfirmed = false
        snapshot = nil
        phase = .needsSignIn
    }

    // MARK: Read and write

    func refresh() async {
        guard let credential else {
            phase = .needsSignIn
            return
        }
        busy = true
        defer { busy = false }
        if snapshot == nil { phase = .loading }
        do {
            var current = try await openSession(credential)
            snapshot = try await client.load(&current)
            phase = .ready
            lastRead = Date()
            if let alarm {
                notify(.read(AlarmHealth(alarm: alarm), reasons: AlarmHealth.reasons(for: alarm)))
                remindToReplace(alarm)
            }
        } catch {
            phase = .failed(error.localizedDescription)
            notify(.failed(error.localizedDescription))
        }
    }

    private func notify(_ outcome: ReadOutcome) {
        if let notice = tracker.record(outcome) { notifier.deliver(notice) }
    }

    private func remindToReplace(_ alarm: SmokeAlarm) {
        guard let replaceBy = alarm.replaceBy else { return }
        let defaults = UserDefaults.standard
        let last = ReplaceStage(rawValue: defaults.integer(forKey: Self.replaceStageKey)) ?? .notYet
        let stage = ReplaceStage(replaceBy: replaceBy, now: Date())
        if let notice = stage.notice(after: last, replaceBy: replaceBy) {
            notifier.deliver(notice)
        }
        if stage != last { defaults.set(stage.rawValue, forKey: Self.replaceStageKey) }
    }

    func apply(_ change: SettingChange) async {
        guard let credential, let key = alarm?.id else { return }
        busy = true
        defer { busy = false }
        do {
            // Read again first, so the write builds on the newest revision.
            var current = try await openSession(credential)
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
        guard let credential else { return }
        busy = true
        defer { busy = false }
        checkSteps = await client.check(credential)
        checkRanAt = Date()
        saveRotatedCookies()
    }

    /// A fresh session for every action. The app runs now and then, so the
    /// extra sign-in costs little and avoids a stale session token.
    private func openSession(_ credential: Credential) async throws -> Session {
        let opened = try await client.signIn(credential)
        saveRotatedCookies()
        return opened
    }

    /// Google rotates some cookies on each pasted sign-in. Saving them keeps the next one working.
    private func saveRotatedCookies() {
        guard case .cookies(var current) = credential,
              let rotated = client.rotatedCookies, rotated != current.cookies else { return }
        current.cookies = rotated
        credential = .cookies(current)
        if credentialConfirmed { Keychain.save(.cookies(current)) }
    }
}
