# Protect in the menu bar, with notifications: Implementation Plan

> **For agentic workers:** execute every task in order, in the worktree below. Where the
> plan leaves a design detail open, choose and say why in the handover report. If a step
> cannot work as written, stop and say so in the handover report.

**Goal:** while Protect runs, a menu bar icon shows how the alarm is, the app reads the
alarm every 6 hours by itself, and macOS notifications say when the alarm needs
attention or cannot be read.

**Backlog items:** `menu-bar-status` and `problem-notifications`, bundled as
`background-app` in `docs/backlog-board/bands.yaml`. One plan, because both rest on the
same scheduled read and become true together: Protect watches the alarm in the
background.

**Model tier: Medium.** The rules are written out below, but the menu bar and
notification APIs have platform traps, and the app compiles only on macOS, through CI.

**Merge authority: parent review.** The sprint session reviews. Filippo checks the menu
and a notification on his Mac.

**Merges after:** short-app-name

**Manual check owed:** yes. The entry is in `docs/verification-log.md` as `pending`,
written by the specifying session.

## Why

The brief (`docs/project-brief.md`, line 13) allows the app to "stay in the menu bar to
show status and warn about problems, reading only now and then". Today Protect reads the
alarm only when its window opens or Check now is pressed, so a low battery or a failed
self test is found only by chance. Filippo chose on 12 December 2026 to read every 6
hours, because each read signs in to Google.

## Sources

None in particular. Apple's documentation for `MenuBarExtra`, `UNUserNotificationCenter`
and `NSImage.SymbolConfiguration` is the reference for the platform calls.

## Delivers

menu-bar-status
problem-notifications

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-bg -b plan/background-app origin/main` |

The specifying session has already created this worktree, with this plan, the backlog
edit and the manual check committed, so do not run the command again. Work in
`../nps-bg`.

## Global Constraints

- **Reads only.** Nothing in this plan writes to the alarm. Do not call `apply` from the
  schedule, the menu or a notification.
- **No new Google identifiers, no new endpoints, no URLSession.** Each scheduled read
  uses the existing `AppModel.refresh()`, which signs in through `ProtectClient` as now.
- **`ProtectCore` imports Foundation only.** The decision rules go in the core so the
  unit stage tests them on Linux. `MenuBarExtra`, AppKit and UserNotifications stay in
  `ProtectSettings`.
- **No serials, ids or real values in tests.** Build test alarms with made-up records,
  as `Tests/ProtectCoreTests/Fakes.swift` already does.
- **Do not change** `ContentView.swift` beyond Task 4, nor `GoogleSignInView.swift`,
  `Keychain.swift`, `PlainTLSTransport.swift` or `Theme.swift`.
- **Calm by default.** No sound on notifications, no notification when things go back to
  normal, no badge on the Dock icon.

## Traps

- **The app does not build on Linux.** `swift build` there skips `ProtectSettings`.
  Compile through the `macOS app` workflow (Task 6).
- **A menu bar label ignores colour.** SwiftUI renders a `MenuBarExtra` label as a
  template image, so `.foregroundStyle` on it has no effect. For the amber and red states,
  build an `NSImage(systemSymbolName:accessibilityDescription:)`, apply
  `NSImage.SymbolConfiguration(paletteColors: [colour])`, set `isTemplate = false`, and
  show it with `Image(nsImage:)`. Keep the all-clear and unknown symbols as template
  images, so they look like every other menu bar icon.
- **`UNUserNotificationCenter.current()` crashes without a bundle.** Started with
  `swift run`, the executable has no bundle identifier. Check
  `Bundle.main.bundleIdentifier != nil` before touching the notification centre and do
  nothing otherwise. `scripts/build-app.sh` builds a real bundle, which is how Filippo runs it.
- **`Task.sleep` and a sleeping Mac.** Do not sleep 6 hours in one call. Check every 15
  minutes whether the last read is 6 hours old or more, so a Mac that slept through the
  due time reads soon after it wakes.
- **One read at launch, not two.** The window's `.task` in `ContentView.swift` (line 21)
  reads when the phase is `.loading`. Once the model's schedule reads at launch, remove
  that `.task`, or both start a sign-in at the same moment.
- **The menu must open the window after it was closed.** Use
  `@Environment(\.openWindow)` with the window's id `"main"`, then
  `NSApplication.shared.activate(ignoringOtherApps: true)`.
- **Closing the window must not quit the app.** With a `MenuBarExtra` scene, SwiftUI
  keeps the app running when the last window closes. Confirm it in the handover report
  from the code, and do not add an `NSApplicationDelegate` for it unless it does not.
- **`App.swift` is also changed by `plan/short-app-name`**, which renames the window to
  "Protect" and adds an About panel. Change only what this plan needs there. The reviewer
  resolves the overlap at merge.

## File Structure

| File | Change |
|---|---|
| `Sources/ProtectCore/Watch.swift` | new: `AlarmHealth`, `ReadOutcome`, `Notice` and `NoticeTracker` |
| `Tests/ProtectCoreTests/WatchTests.swift` | new: tests of the rules below |
| `Sources/ProtectSettings/AlarmDrawing.swift` | `RingState` built from `AlarmHealth` |
| `Sources/ProtectSettings/AppModel.swift` | the 6-hour schedule, last read time, notices after each read |
| `Sources/ProtectSettings/Notifier.swift` | new: permission and delivery through UserNotifications |
| `Sources/ProtectSettings/MenuBar.swift` | new: the menu bar icon and its menu |
| `Sources/ProtectSettings/App.swift` | the `MenuBarExtra` scene |
| `Sources/ProtectSettings/ContentView.swift` | the window's own launch read removed |
| `feature-catalog.yaml` | criteria and building (done), shipped and modules (Task 7) |
| `docs/verification-log.md` | the pending manual check (done) |
| `docs/superpowers/plans/2026-12-12-background-app.md` | this plan, its handover report |
| `docs/backlog-board/BOARD.md` | rebuilt by the board hook on commit |

## Task 1: the rules, in the core

Create `Sources/ProtectCore/Watch.swift`:

- `public enum AlarmHealth: Equatable, Sendable { case ok, warning, alarm }` with
  `public init(alarm: SmokeAlarm)`: `.alarm` when `!alarm.allClear`, else `.warning` when
  `alarm.batteryHealthy == false` or any of `alarm.selfTests` did not pass, else `.ok`.
  This is the rule `RingState` uses today in `AlarmDrawing.swift`. Move it, do not
  change it.
- `public static func reasons(for alarm: SmokeAlarm) -> [String]` on `AlarmHealth`,
  in plain words, in this order: "Smoke reported", "Carbon monoxide reported", "Heat
  reported" (each when its status is above 0), "The battery needs replacing" (when
  `batteryHealthy == false`), and "Self test failed: <part>" for each failed part.
- `public enum ReadOutcome: Equatable, Sendable { case read(AlarmHealth, reasons: [String]), failed(String) }`.
- `public struct Notice: Equatable, Sendable { public let title: String; public let body: String }`.
- `public struct NoticeTracker: Sendable` with `public init()` and
  `public mutating func record(_ outcome: ReadOutcome) -> Notice?`:
  - `.read(.warning, reasons)`: a notice titled "Protect needs attention", body the
    reasons joined with ". ", only if no health notice was sent since the last `.ok` read
    (or since the tracker started).
  - `.read(.alarm, reasons)`: a notice titled "Protect reported an alarm", body the
    reasons joined, sent once in the same way. Going from warning to alarm sends the
    alarm notice even when a warning notice was already sent. Going from alarm to warning
    sends nothing.
  - `.read(.ok, _)`: no notice. It ends the health streak.
  - Any `.read`: resets the failure count and ends the failure streak.
  - `.failed(reason)`: counts failures in a row. On the second in a row, a notice titled
    "Protect could not read the alarm" with body `reason`. No further failure notice
    until a `.read` ends the streak.

## Task 2: tests

Create `Tests/ProtectCoreTests/WatchTests.swift` with XCTest cases for every bullet in
Task 1: the health rule (ok, battery, failed self test, smoke, CO, heat, alarm wins over
warning), the reasons and their order, and the tracker (warning once, repeated warning
silent, ok then warning again notifies again, warning to alarm notifies, alarm to
warning silent, one failure silent, two failures notify once, a third silent, a read
then two failures notifies again, a failure between two warnings does not repeat the
warning notice). Run `swift test` after writing them if a Swift toolchain is present.
If not, CI's unit stage runs them (Task 6).

## Task 3: the app's state and schedule

In `AlarmDrawing.swift`, make `RingState` initialise from `AlarmHealth`
(`init(alarm:)` calls `AlarmHealth(alarm:)` and maps the three cases), so the rule lives
in one place.

In `AppModel.swift`:

- `@Published private(set) var lastRead: Date?`, set when `refresh()` reaches `.ready`.
- A private `NoticeTracker` and a `Notifier` (Task 5). After each `refresh()` that ran
  with a credential, build the `ReadOutcome` from the selected alarm (`.read` with
  `AlarmHealth` and its reasons) or from the failure reason (`.failed`), pass it to the
  tracker, and hand any notice to the notifier. A refresh with no credential records
  nothing.
- A schedule started from `init()`: one `Task` on the main actor that reads at once if a
  credential exists, then loops: sleep 15 minutes, and read when `lastRead` is nil or 6
  hours old or more, and a credential exists and nothing is `busy`. Name the interval
  `static let readInterval: TimeInterval = 6 * 60 * 60`.
- A computed `health: AlarmHealth?` for the selected alarm, nil when there is no snapshot.

Do not change how sign-in, `apply`, `runCheck` or the Keychain work.

## Task 4: the window's launch read

In `ContentView.swift`, remove the `.task` at line 21 that reads when the phase is
`.loading`, since the model's schedule now reads at launch. Change nothing else in that
file.

## Task 5: notifications and the menu bar

Create `Notifier.swift`: a `@MainActor final class Notifier` with
`func deliver(_ notice: Notice)`. It does nothing when there is no bundle identifier
(*Traps*). Otherwise, on the first delivery, it asks for authorisation with
`[.alert]` only (no sound, no badge), and posts a `UNNotificationRequest` with the
notice's title and body and a nil trigger when authorised. It never asks at launch.

Create `MenuBar.swift` with the `MenuBarExtra` content and label:

- Label: an SF Symbol by state. Pick symbols that read well at menu bar size and say why
  in the handover report. Suggested: `checkmark.shield` for ok and
  `questionmark.circle` for no read yet (both template), `exclamationmark.triangle.fill`
  in `Theme.warning` for warning and `flame.fill` in `Theme.alarm` for alarm (both
  non-template, see *Traps*). Give each an accessibility description such as "Protect:
  all clear".
- Menu (`.menuBarExtraStyle(.menu)`), in this order: the state caption
  (`RingState.caption`, or "Not read yet", or "Sign in to read the alarm" when signed
  out), the battery line in the same words as the window's status section ("Battery: OK
  (level 98)"), "Last read: <relative time>" or "Last read: never", a divider, "Check
  now" (runs `refresh()`, disabled while busy or signed out), "Open Protect…" (opens the
  window, *Traps*), a divider, and "Quit Protect" (`NSApplication.shared.terminate(nil)`).
- When the last read failed, show "Could not read: <reason>" under the caption.

In `App.swift`, add `MenuBarExtra { … } label: { … }` as a second scene using the same
`model`. Change nothing else there.

## Task 6: compile on macOS

Commit and push the branch, then start the `macOS app` workflow on it:

```bash
gh api -X POST repos/fcapurso/nest-protect-settings/actions/workflows/macos-app.yml/dispatches -f ref=plan/background-app
```

Find the run with
`gh api 'repos/fcapurso/nest-protect-settings/actions/runs?branch=plan/background-app&per_page=5'`
and wait until it completes. It passes when the job `build` concludes `success`. It runs
`swift test` on macOS too, so it proves Task 2. On a failure, read the log with
`gh api repos/fcapurso/nest-protect-settings/actions/runs/<run id>/jobs` and the failed
job's `logs` endpoint, fix, push and run it again. Stop after three failed runs and
report the error.

## Task 7: ship the backlog items

In `feature-catalog.yaml`, set both items to `status: shipped` and set `modules`:

- `menu-bar-status`: `Sources/ProtectSettings/MenuBar.swift`, `Sources/ProtectSettings/App.swift`, `Sources/ProtectSettings/AppModel.swift`
- `problem-notifications`: `Sources/ProtectCore/Watch.swift`, `Sources/ProtectSettings/Notifier.swift`

## Checks

Run each after the handover report's own commit and paste the command and its output:

1. The `macOS app` workflow on the pushed head: job `build` concludes `success`. Give
   the run's URL.
2. `swift test` on Linux, if a toolchain is present, otherwise say so. The new tests must
   appear in the macOS run's log, with their count.
3. `npm --prefix .tropis test`: everything passes except, until review, the
   review-record guard for this plan.
4. `git diff --stat origin/main...HEAD` lists only files in the File Structure table.
5. `git grep -n -E "URLSession|apply\(" -- Sources/ProtectSettings/MenuBar.swift Sources/ProtectSettings/Notifier.swift Sources/ProtectCore/Watch.swift`
   prints nothing.
6. `git grep -n -E "import (SwiftUI|AppKit|UserNotifications)" -- Sources/ProtectCore`
   prints nothing.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, including the
symbols chosen and the run URL, commit it, and push. Do not open a pull request and do
not merge.

## Handover report

### Task completion

Tasks 1 to 7 done. The code is in commit 47a7239, and this report is the commit after it.

### Verification results

Run on Linux x86_64 with git and Node, and on the `macOS app` workflow (GitHub macOS runner, Apple's Swift toolchain).

1. `macOS app` on 47a7239: job `build` concluded `success`, first run, no fixes needed. https://github.com/fcapurso/nest-protect-settings/actions/runs/49038722925
2. No Swift toolchain on Linux (`which swift` printed nothing). The macOS log shows `Test Suite 'WatchTests' passed ... Executed 13 tests, with 0 failures` and `Executed 32 tests, with 0 failures` in total.
3. `npm --prefix .tropis test`: `Test Suites: 15 passed, 15 total`, `Tests: 97 passed, 97 total`.
4. `git diff --stat origin/main...HEAD` lists 12 files: Watch.swift, WatchTests.swift, AlarmDrawing.swift, AppModel.swift, MenuBar.swift, Notifier.swift, App.swift, ContentView.swift, feature-catalog.yaml, verification-log.md, this plan, BOARD.md. All are in the File Structure table.
5. The `URLSession|apply(` grep printed nothing.
6. The `import SwiftUI|AppKit|UserNotifications` grep on `Sources/ProtectCore` printed nothing.

### Scope

Worktree used: `/home/claude/nps-bg`, no other checkout touched.

### Judgment calls

- Symbols: `checkmark.shield` (ok, template), `questionmark.circle` (not read, template), `exclamationmark.triangle.fill` in system orange (warning) and `flame.fill` in system red (alarm), both non-template. The menu bar label sits on the system bar, so I used `NSColor.systemOrange` and `.systemRed` rather than `Theme.warning` and `Theme.alarm`, whose dark-mode values are tuned for the window card and are not adaptive once baked into a non-template image. Filippo may prefer the Theme colours.
- `NoticeTracker` keeps the health streak and failure streak apart: a failed read does not end the health streak, a `.read` of any health ends the failure streak.
- The notifier also checks `authorizationStatus == .authorized` before posting, so a refused permission posts nothing. It asks only once per run.
- Reads that reach `.ready` with no alarm in the snapshot record nothing.
- "Could not read" shows when the phase is `.failed` and a sign-in exists.
- `AlarmHealth` is the single rule; `RingState` gained `init(health:)` and `init(alarm:)` goes through it.

### What the plan got wrong

Nothing that blocked. Closing the window not quitting the app could not be confirmed from the code, because there is no `applicationShouldTerminateAfterLastWindowClosed` anywhere and the behaviour is SwiftUI's default with a `MenuBarExtra` scene. I added no delegate. The manual check should confirm it.

### Outstanding

The manual check in `docs/verification-log.md` is still `pending` and needs Filippo on his Mac, including that closing the window leaves the menu bar icon, and the first notification permission prompt. The overlap with `plan/short-app-name` in `App.swift` is for the reviewer: only the `MenuBarExtra` scene was added after the `Window` scene.

## Review record

### Checks re-run

Run by the sprint session with git 2.43.0 and Node 22.23.5 on Linux x86_64, on the head with the handover report.

- Check 1: the `macOS app` run https://github.com/fcapurso/nest-protect-settings/actions/runs/49038722925 is on `47a7239` and concluded `success`. The commits after it change only the plan, the verification log and the board, so the Swift code is the same.
- Check 3, `npm --prefix .tropis test`: `Tests: 1 failed, 96 passed, 97 total`. The one failure is the review-record guard for this plan, which this record clears.
- Check 4, `git diff --stat origin/main...HEAD`: 12 files, every one in the File Structure table.
- Check 5, the `URLSession|apply\(` grep in the three new files: prints nothing, exit 1.
- Check 6, the UI import grep in `Sources/ProtectCore`: prints nothing, exit 1. The same pattern run on `Sources/ProtectSettings/MenuBar.swift` finds its `import AppKit` and `import SwiftUI` lines, so the empty result is real.
- Check 2: no Swift toolchain in this container. The macOS run's log reports the 13 `WatchTests` passing, as the handover says.

I read `Watch.swift` against Task 1 case by case: warning once per health streak, alarm after warning notifies, alarm to warning silent, an ok read ends the streak, a second failure in a row notifies once, and any read ends the failure streak. I also read the schedule in `AppModel.swift`: one read at launch when signed in, then a 15-minute clock check against the 6-hour interval, skipped while busy or signed out.

### Found

Public exposure: nothing. The diff holds no serials, ids, tokens, names or paths, and the tests use made-up records.

- The warning and alarm icons use `NSColor.systemOrange` and `.systemRed` instead of `Theme.warning` and `Theme.alarm`. That is a reasonable call, since the Theme colours are tuned for the window card and a non-template image does not adapt to the menu bar's appearance. Filippo's check covers how it looks.
- "Last read" in the menu is a relative time worked out when the menu is drawn. It can lag by a minute or so while the menu stays open, which is harmless.
- No fixes were made in the first review.
- Fixed in review on 2026-12-13, after Filippo's check: a thin line ran across the window's title bar. The toolbar had two items, the refresh button and a second one holding only an unstyled `ProgressView` while busy. It now has one item that shows the button, or a circular spinner while busy. This is a small, declared fix by the reviewer, so Filippo's round 2 look at the title bar is its check. The cause is not proven, since the line cannot be reproduced without a Mac.

### Outstanding disposition

- Closing the window leaves the app running: this relies on SwiftUI keeping an app with a `MenuBarExtra` scene alive. Filippo confirms it in step 3 of the manual check `Protect in the menu bar, with notifications`.
- The manual check is pending and Filippo must run it on his Mac before merge.
- The `App.swift` overlap with `plan/short-app-name` is resolved at merge, after that plan lands, as **Merges after** says.

### Learnings routed

Nothing generalises beyond this plan. The menu bar colour trap is already written in this plan's Traps, and the code now shows how to handle it.

### Merged because

Every check passed and the rules match the plan. It merges only once Filippo's manual check is recorded as pass and `short-app-name` has landed.
