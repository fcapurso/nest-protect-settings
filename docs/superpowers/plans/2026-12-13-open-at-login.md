# Protect starts by itself at login: Implementation Plan

> **For agentic workers:** execute every task in order, in the worktree below. The code
> is given verbatim. If a step cannot work as written, stop and say so in the handover
> report.

**Goal:** once installed, Protect starts in the background each time Filippo logs in,
with a menu item that turns this off and on.

**Backlog item:** `open-at-login` (feature).

**Model tier: Medium.** The code is given, but the executor must read the compile log
and adjust AppKit and ServiceManagement calls where the toolchain disagrees.

**Merge authority: parent review.** The specifying session reviews and merges. Filippo
checks it by hand first, since only a real login shows it.

**Manual check owed:** yes, written by the specifying session to
`docs/verification-log.md` as `pending` once the build is ready.

## Why

On 13 December 2026, right after passing the menu bar check, Filippo asked that
Protect, once installed, start in the background by itself, and that this can be
turned off. He wants it in release 0.2.0. Without it the menu bar watch and its
notifications stop at every restart until he opens the app.

## Sources

Apple's ServiceManagement documentation for `SMAppService.mainApp` (macOS 13 and
later), and the Apple Event constant `keyAELaunchedAsLogInItem` from CoreServices,
which macOS sets on the open-application event of an app it starts as a login item.
Nothing copied from another project.

## Delivers

open-at-login

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-login -b plan/open-at-login origin/main` |

The specifying session has already created this worktree, with this plan and the
backlog edit committed, so do not run the command again. Work in `../nps-login`.

## Global Constraints

- **No reads or writes change.** Nothing here touches `ProtectCore`, the sign-in or the
  alarm.
- **Change only the files in the File Structure table.**
- **An off stays off.** The app turns the login item on by itself only the first time it
  runs. After that only the menu item, or System Settings, changes it.
- **Only a real bundle registers.** Started with `swift run` there is no `.app`, and
  `SMAppService.mainApp` would fail or register the wrong thing.

## Traps

- **The app does not build on Linux.** Compile through the `macOS app` workflow
  (Task 4).
- **The system holds the truth.** Filippo can remove Protect under System Settings,
  General, Login Items. So the toggle reads `SMAppService.mainApp.status` at launch and
  after each change, and never a stored copy.
- **`requiresApproval`.** When the user has switched the item off in System Settings,
  `register()` may succeed while the status stays `.requiresApproval`. Then the menu
  shows the toggle off and a line asking to allow Protect in Login Items, and
  `SMAppService.openSystemSettingsLoginItems()` opens that page.
- **The window opens on its own.** A SwiftUI `Window` scene opens at launch. When
  started as a login item the app closes it straight after launch, on the next turn of
  the main loop, since SwiftUI may create it after `applicationDidFinishLaunching`. Close
  only windows that can become main, so the menu bar item is left alone.
- **Read the launch event once.** `NSAppleEventManager.shared().currentAppleEvent` is
  the open event only while `applicationDidFinishLaunching` runs. Read it there and keep
  the answer.
- **No activation at login.** `App.init` today activates the app. Move the activation
  into the delegate and skip it when started at login, so a login does not bring a
  window or focus forward.

## File Structure

| File | Change |
|---|---|
| `Sources/ProtectSettings/LoginItem.swift` | new: the login item and the launch check |
| `Sources/ProtectSettings/App.swift` | an app delegate that hides the window at login, first-run registration |
| `Sources/ProtectSettings/MenuBar.swift` | the Open at Login toggle in the menu |
| `feature-catalog.yaml` | the item, building (done), shipped and modules (Task 5) |
| `docs/backlog-board/bands.yaml` | the item's band (done) |
| `docs/superpowers/plans/2026-12-13-open-at-login.md` | this plan, its handover report |
| `docs/verification-log.md` | the manual check (specifying session) |
| `docs/backlog-board/BOARD.md` | rebuilt by the board hook on commit |

## Task 1: the login item

Create `Sources/ProtectSettings/LoginItem.swift` with exactly this:

```swift
import AppKit
import ServiceManagement

/// Starting Protect at login through `SMAppService.mainApp`. The system keeps the
/// setting and Filippo can also change it in System Settings, so `refresh()` always asks
/// the system rather than keeping a copy.
@MainActor
final class LoginItem: ObservableObject {
    /// Set once the app has turned the login item on by itself, so an off stays off.
    static let turnedOnOnceKey = "openAtLoginTurnedOnOnce"

    @Published private(set) var isOn = false
    @Published private(set) var needsApproval = false
    @Published private(set) var problem: String?

    /// `SMAppService.mainApp` needs a real `.app` bundle. Under `swift run` there is none.
    var isAvailable: Bool { Bundle.main.bundleURL.pathExtension == "app" }

    init() { refresh() }

    func refresh() {
        guard isAvailable else { return }
        let status = SMAppService.mainApp.status
        isOn = status == .enabled
        needsApproval = status == .requiresApproval
    }

    /// Turns the login item on the first time the app runs, and never again after that.
    func turnOnFirstTime() {
        guard isAvailable else { return }
        let defaults = UserDefaults.standard
        guard !defaults.bool(forKey: Self.turnedOnOnceKey) else { return refresh() }
        defaults.set(true, forKey: Self.turnedOnOnceKey)
        set(true)
    }

    func set(_ on: Bool) {
        guard isAvailable else { return }
        do {
            if on {
                try SMAppService.mainApp.register()
            } else {
                try SMAppService.mainApp.unregister()
            }
            problem = nil
        } catch {
            problem = "Could not change Open at Login: \(error.localizedDescription)"
        }
        refresh()
    }

    func openLoginItemsSettings() {
        SMAppService.openSystemSettingsLoginItems()
    }

    /// True when macOS started the app as a login item. Valid only while
    /// `applicationDidFinishLaunching` runs, when the open event is still current.
    static func startedAtLogin() -> Bool {
        guard let event = NSAppleEventManager.shared().currentAppleEvent,
              event.eventID == AEEventID(kAEOpenApplication) else { return false }
        return event.paramDescriptor(forKeyword: AEKeyword(keyAEPropData))?.enumCodeValue
            == OSType(keyAELaunchedAsLogInItem)
    }
}
```

## Task 2: the app delegate

In `Sources/ProtectSettings/App.swift`:

1. Replace the `init()` with exactly this, which keeps the Dock icon and leaves the
   activation to the delegate:

```swift
    init() {
        // Started from Terminal with `swift run`, the app would otherwise stay in the background.
        NSApplication.shared.setActivationPolicy(.regular)
    }
```

2. Add these two properties next to `model`:

```swift
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
```

and pass the delegate's login item into the menu: change
`MenuBarContent().environmentObject(model)` to
`MenuBarContent().environmentObject(model).environmentObject(delegate.loginItem)`.

3. Add this type at the end of the file:

```swift
/// Hides the window when macOS starts Protect at login, and turns the login item on the
/// first time the app runs.
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let loginItem = LoginItem()

    func applicationDidFinishLaunching(_ notification: Notification) {
        let atLogin = LoginItem.startedAtLogin()
        loginItem.turnOnFirstTime()
        if atLogin {
            // SwiftUI may open the window after this returns, so close it on the next turn.
            DispatchQueue.main.async {
                for window in NSApplication.shared.windows where window.canBecomeMain {
                    window.close()
                }
            }
        } else {
            NSApplication.shared.activate(ignoringOtherApps: true)
        }
    }
}
```

## Task 3: the menu item

In `Sources/ProtectSettings/MenuBar.swift`, in `MenuBarContent`:

1. Add `@EnvironmentObject var loginItem: LoginItem` below the `model` property.
2. Between the `Open Protect…` button and the `Divider()` before `Quit Protect`, add:

```swift
        if loginItem.isAvailable {
            Divider()
            Toggle("Open at Login", isOn: Binding(
                get: { loginItem.isOn },
                set: { loginItem.set($0) }
            ))
            if loginItem.needsApproval {
                Button("Allow Protect in Login Items…") { loginItem.openLoginItemsSettings() }
            }
            if let problem = loginItem.problem {
                Text(problem)
            }
        }
```

3. Add no refresh when the menu opens. A change made in System Settings shows in the
   toggle after the next launch or the next use of the toggle, which is acceptable.

## Task 4: compile on macOS

Commit and push the branch, then start the `macOS app` workflow on it:

```bash
gh api -X POST repos/fcapurso/nest-protect-settings/actions/workflows/macos-app.yml/dispatches -f ref=plan/open-at-login
```

Find the run with
`gh api 'repos/fcapurso/nest-protect-settings/actions/runs?branch=plan/open-at-login&per_page=5'`
and wait until it completes. It passes when the job `build` concludes `success`. On a
failure, read the job log with
`gh api repos/fcapurso/nest-protect-settings/actions/jobs/<job id>/logs`, fix, push and
run again. Stop after three failed runs and report.

## Task 5: ship the item

In `feature-catalog.yaml`, set `open-at-login` to `status: shipped` with `modules` as a
YAML list of `Sources/ProtectSettings/LoginItem.swift`,
`Sources/ProtectSettings/App.swift` and `Sources/ProtectSettings/MenuBar.swift`.

## Checks

Run each after the handover report's own commit and paste the command and its output:

1. The `macOS app` run on the pushed Swift code: `build` concludes `success`, URL given.
2. `npm --prefix .tropis test`: all pass except, until review, the review-record guard
   for this plan.
3. `git diff --stat origin/main...HEAD` lists only files in the File Structure table.
4. `git grep -n "activate(ignoringOtherApps" -- Sources/ProtectSettings/App.swift` prints
   one line, inside `AppDelegate`.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, commit it, and
push. Do not open a pull request and do not merge.

## Handover report

### Task completion

Tasks 1 to 3 done with the code as given. Task 4 done: the `macOS app` workflow passed on the first run. Task 5 done: `open-at-login` is `shipped` with the three modules.

### Verification results

Run on the commit that carries this report, git on Linux x86_64 and Node for the framework tests. The compile ran on GitHub's macOS runner with swift-driver 1.120.5.

1. `macOS app` run on the pushed Swift code (commit `eaab858`, before this report): https://github.com/fcapurso/nest-protect-settings/actions/runs/49150914347, job `build` concluded `success`. Only docs files changed after that commit.
2. `npm --prefix .tropis test`: `Test Suites: 15 passed, 15 total`, `Tests: 100 passed, 100 total`. The review-record guard does not fail.
3. `git diff --stat origin/main...HEAD`: App.swift, LoginItem.swift, MenuBar.swift, feature-catalog.yaml, this plan, and `docs/backlog-board/BOARD.md` (rebuilt by the board hook), 6 files changed.
4. `git grep -n "activate(ignoringOtherApps" -- Sources/ProtectSettings/App.swift`: `Sources/ProtectSettings/App.swift:63:            NSApplication.shared.activate(ignoringOtherApps: true)`, inside `AppDelegate`.

### Scope

Files changed: `docs/backlog-board/BOARD.md` (rebuilt by the hook), `Sources/ProtectSettings/LoginItem.swift`, `Sources/ProtectSettings/App.swift`, `Sources/ProtectSettings/MenuBar.swift`, `feature-catalog.yaml`, this plan. All are in the File Structure table. Worktree used: `/home/claude/nps-login`.

### Judgment calls

None. The Swift code is exactly as the plan gives it.

### What the plan got wrong

Task 2 step 2 says "add these two properties" and then gives one, the `@NSApplicationDelegateAdaptor`. The second part was the changed `MenuBarContent()` line, so nothing was missing. The plan also lists `docs/backlog-board/bands.yaml` and `BOARD.md` as unchanged by this branch, which was true.

### Outstanding

The manual check, which only a real login shows, is owed by the specifying session through `/manual-check`. The compile proves the code builds, not that the window stays closed at login or that `SMAppService` registers the installed bundle.

## Review record

### Checks re-run

Run on Linux x86_64 with git and Node, and on the `macOS app` workflow (GitHub macOS runner, Apple's Swift toolchain).

1. `macOS app` on the branch head after the verification entry: run 49151210674 concluded `success`. https://github.com/fcapurso/nest-protect-settings/actions/runs/49151210674
2. `npm --prefix .tropis test`: 100 of 100 pass once this record is committed. Before it, the only failure was the review-record guard for this plan, on PR 15's own run.
3. `git diff --stat origin/main...HEAD`: `App.swift`, `LoginItem.swift`, `MenuBar.swift`, `feature-catalog.yaml`, this plan, `docs/verification-log.md` and `docs/backlog-board/BOARD.md`, all in the File Structure table.
4. `git grep -n "activate(ignoringOtherApps" -- Sources/ProtectSettings/App.swift` prints one line, inside `AppDelegate`.

The diff of the three Swift files was read in full and matches the plan's code.

### Found

Public exposure: nothing. The diff holds no names, ids, serials, paths or hostnames.

Nothing beyond the handover. The plan's slip in Task 2 ("two properties", one given) cost nothing.

### Outstanding disposition

The handover's one item, the check at a real login, was written to `docs/verification-log.md` and Filippo recorded it as pass on 13 December 2026. Nothing else is outstanding.

### Learnings routed

None generalise. `SMAppService.mainApp` with an ad hoc signed bundle and the login launch event worked as the plan's sources said, which Filippo's check confirms.

### Merged because

The build is green, the diff matches the plan, and Filippo passed all four steps at a real login.
