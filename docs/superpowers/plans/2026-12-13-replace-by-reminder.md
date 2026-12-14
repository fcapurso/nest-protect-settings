# Reminder before the alarm's replace-by date: Implementation Plan

> **For agentic workers:** execute every task in order, in the worktree below. The code
> is given verbatim. If a step cannot work as written, stop and say so in the handover
> report.

**Goal:** Protect sends one notification 90 days before the alarm's replace-by date, one
30 days before, and one once the date has passed, and never repeats one.

**Backlog item:** `replace-by-reminder` (feature).

**Model tier: Small.** The code and its tests are given verbatim.

**Merge authority: parent review.** The specifying session reviews and merges after
Filippo's combined check of Sprint 2.

**Manual check owed:** no step for this item alone. A notification 90 days ahead cannot
be seen on Filippo's alarm, whose date is years away. Its rules are unit tests, and the
combined Sprint 2 check confirms the app still reads and notifies as before.

## Why

A Nest Protect must be replaced ten years after it was made, and the record holds that
day as `replace_by_date_utc_secs` (`SmokeAlarm.replaceBy` in
`Sources/ProtectCore/Records.swift`). The window shows it, but nothing reminds Filippo.
Notifications shipped in 0.2.0 (`NoticeTracker` in `Sources/ProtectCore/Watch.swift`,
`Notifier` in the app), so a reminder costs little.

The stage last notified is kept in `UserDefaults`, so a restart of the app, which reads
again at once, does not repeat a reminder.

## Sources

None. Written for this project.

## Delivers

replace-by-reminder

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-replace -b plan/replace-by-reminder origin/main` |

The specifying session has already created this worktree, with this plan and the
backlog edit committed, so do not run the command again. Work in `../nps-replace`.

## Global Constraints

- **Change only the files in the File Structure table.**
- **`ProtectCore` imports Foundation only.** The rule lives in the core so the unit stage
  tests it on Linux.
- **Tests use made-up dates only.**
- **Reads only.** Nothing here writes to the alarm.

## Traps

- **The app does not build on Linux.** The core tests run in the unit stage. The app
  compiles in the `macOS app` workflow (Task 4).
- **Days are counted from the reminder's `now`, never from the system clock inside the
  core**, so the tests are fixed.

## File Structure

| File | Change |
|---|---|
| `Sources/ProtectCore/Watch.swift` | `ReplaceStage` and its notice |
| `Tests/ProtectCoreTests/ReplaceByTests.swift` | new: tests of the stages and the notices |
| `Sources/ProtectSettings/AppModel.swift` | after each read, the reminder, with the stage kept in `UserDefaults` |
| `feature-catalog.yaml` | the item, building (done), shipped and modules (Task 5) |
| `docs/backlog-board/bands.yaml` | the item's band (done) |
| `docs/superpowers/plans/2026-12-13-replace-by-reminder.md` | this plan, its handover report |
| `docs/backlog-board/BOARD.md` | rebuilt by the board hook on commit |

## Task 1: the stages

At the end of `Sources/ProtectCore/Watch.swift`, add exactly this:

```swift
/// How close the alarm is to its replace-by date. The raw values are stored, so they
/// never change.
public enum ReplaceStage: Int, Comparable, Sendable {
    case notYet = 0, within90Days = 1, within30Days = 2, due = 3

    public static func < (a: ReplaceStage, b: ReplaceStage) -> Bool { a.rawValue < b.rawValue }

    public init(replaceBy: Date, now: Date) {
        let days = replaceBy.timeIntervalSince(now) / 86_400
        if days <= 0 {
            self = .due
        } else if days <= 30 {
            self = .within30Days
        } else if days <= 90 {
            self = .within90Days
        } else {
            self = .notYet
        }
    }

    /// The notice for reaching this stage after `last`, or nil when there is nothing
    /// new to say. A stage is told once: going back, for a new alarm with a later date,
    /// says nothing.
    public func notice(after last: ReplaceStage, replaceBy: Date) -> Notice? {
        guard self > last else { return nil }
        let day = replaceBy.formatted(date: .long, time: .omitted)
        switch self {
        case .notYet:
            return nil
        case .within90Days:
            return Notice(title: "Replace your Protect soon", body: "Its replace-by date is \(day), less than three months away.")
        case .within30Days:
            return Notice(title: "Replace your Protect this month", body: "Its replace-by date is \(day), less than 30 days away.")
        case .due:
            return Notice(title: "Your Protect is due for replacement", body: "Its replace-by date was \(day). Replace it with a new alarm.")
        }
    }
}
```

## Task 2: tests

Create `Tests/ProtectCoreTests/ReplaceByTests.swift` with exactly this:

```swift
import XCTest
@testable import ProtectCore

final class ReplaceByTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private func days(_ n: Double) -> Date { now.addingTimeInterval(n * 86_400) }

    func testStages() {
        XCTAssertEqual(ReplaceStage(replaceBy: days(400), now: now), .notYet)
        XCTAssertEqual(ReplaceStage(replaceBy: days(90), now: now), .within90Days)
        XCTAssertEqual(ReplaceStage(replaceBy: days(31), now: now), .within90Days)
        XCTAssertEqual(ReplaceStage(replaceBy: days(30), now: now), .within30Days)
        XCTAssertEqual(ReplaceStage(replaceBy: days(1), now: now), .within30Days)
        XCTAssertEqual(ReplaceStage(replaceBy: days(0), now: now), .due)
        XCTAssertEqual(ReplaceStage(replaceBy: days(-10), now: now), .due)
    }

    func testEachStageIsToldOnce() {
        let date = days(60)
        let stage = ReplaceStage(replaceBy: date, now: now)
        XCTAssertEqual(stage.notice(after: .notYet, replaceBy: date)?.title, "Replace your Protect soon")
        XCTAssertNil(stage.notice(after: .within90Days, replaceBy: date))
    }

    func testLaterStagesAreTold() {
        let date = days(-1)
        XCTAssertEqual(ReplaceStage.due.notice(after: .within30Days, replaceBy: date)?.title,
                       "Your Protect is due for replacement")
        XCTAssertEqual(ReplaceStage.within30Days.notice(after: .notYet, replaceBy: date)?.title,
                       "Replace your Protect this month")
    }

    func testNothingFarAwayOrGoingBack() {
        XCTAssertNil(ReplaceStage.notYet.notice(after: .notYet, replaceBy: days(400)))
        XCTAssertNil(ReplaceStage.notYet.notice(after: .due, replaceBy: days(400)))
    }
}
```

## Task 3: the app

In `Sources/ProtectSettings/AppModel.swift`:

1. Below `private let notifier = Notifier()`, add:

```swift
    /// The replace-by stage already told, kept across launches so a restart repeats nothing.
    private static let replaceStageKey = "replaceStageNotified"
```

2. In `refresh()`, inside `if let alarm { ... }`, after the `notify(.read(...))` line,
   add:

```swift
                remindToReplace(alarm)
```

3. Below the `notify(_:)` function, add:

```swift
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
```

## Task 4: compile and test on macOS

Commit and push the branch, then start the `macOS app` workflow on it:

```bash
gh api -X POST repos/fcapurso/nest-protect-settings/actions/workflows/macos-app.yml/dispatches -f ref=plan/replace-by-reminder
```

Find the run with
`gh api 'repos/fcapurso/nest-protect-settings/actions/runs?branch=plan/replace-by-reminder&per_page=5'`
and wait until it completes. It passes when the job `build` concludes `success` and its
log shows `ReplaceByTests` with 4 tests and 0 failures. On a failure, read the job log
with `gh api repos/fcapurso/nest-protect-settings/actions/jobs/<job id>/logs`, fix, push
and run again. Stop after three failed runs and report.

## Task 5: ship the item

In `feature-catalog.yaml`, set `replace-by-reminder` to `status: shipped` with `modules`
as a YAML list of `Sources/ProtectCore/Watch.swift` and
`Sources/ProtectSettings/AppModel.swift`.

## Checks

Run each after the handover report's own commit and paste the command and its output:

1. The `macOS app` run on the pushed Swift code: `build` concludes `success`, URL
   given, and the `ReplaceByTests` line from its log.
2. `npm --prefix .tropis test`: all pass except, until review, the review-record guard
   for this plan.
3. `git diff --stat origin/main...HEAD` lists only files in the File Structure table.
4. `git grep -n -F "remindToReplace(alarm)" -- Sources/ProtectSettings/AppModel.swift`
   prints one line. Before the work it prints nothing.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, commit it, and
push. Do not open a pull request and do not merge.

## Handover report

### Task completion

- Task 1, the stages: done. The block was appended verbatim to `Sources/ProtectCore/Watch.swift` in commit ef2522e.
- Task 2, tests: done. `Tests/ProtectCoreTests/ReplaceByTests.swift` was created verbatim in commit ef2522e.
- Task 3, the app: done. The three edits to `Sources/ProtectSettings/AppModel.swift` (the key, the call after the read, the function) were applied verbatim in commit ef2522e.
- Task 4, compile and test on macOS: done. The branch was pushed and the `macOS app` workflow was dispatched on it. The run passed on the first attempt, so no fix was needed. See Verification results.
- Task 5, ship the item: done in commit a064c48. `status` is `shipped` and `modules` lists the two source files.
- Handover report: this section, in its own commit.
- Manual check: none owed by this item, as the plan says. Nothing was handed to the developer.

### Verification results

Machine: Linux x86_64 for the framework checks, and GitHub's macOS runner for the Swift build.

Check 1, the `macOS app` run on the pushed Swift code (commit ef2522e):

```
gh api -X POST repos/fcapurso/nest-protect-settings/actions/workflows/macos-app.yml/dispatches -f ref=plan/replace-by-reminder
run 49156016003: macOS app, completed, success
https://github.com/fcapurso/nest-protect-settings/actions/runs/49156016003
job build (151213617058): completed, success
log: Test Suite 'ReplaceByTests' passed ... Executed 4 tests, with 0 failures (0 unexpected)
log: Executed 39 tests, with 0 failures (0 unexpected) in 0.018 (0.021) seconds
```

The job also ran `scripts/build-app.sh`, `scripts/make-dmg.sh` and `hdiutil verify`, and all three steps concluded success.

Check 2, `npm --prefix .tropis test`:

```
Test Suites: 15 passed, 15 total
Tests:       103 passed, 103 total
```

This ran before the report was committed, so the review-record guard for this plan had no report to read. It is checked again below on the pushed commit.

Check 3, `git diff --stat origin/main...HEAD`, before the report commit:

```
 Sources/ProtectCore/Watch.swift             | 39 +++++++++++++++++++++++++++++
 Sources/ProtectSettings/AppModel.swift      | 14 +++++++++++
 Tests/ProtectCoreTests/ReplaceByTests.swift | 37 +++++++++++++++++++++++++++
 docs/backlog-board/BOARD.md                 | 35 ++++++++++----------------
 feature-catalog.yaml                        |  6 +++--
 5 files changed, 107 insertions(+), 24 deletions(-)
```

Every file is in the File Structure table. The report commit adds only this plan file, which is also in the table.

Check 4, `git grep -n -F "remindToReplace(alarm)" -- Sources/ProtectSettings/AppModel.swift`:

```
Sources/ProtectSettings/AppModel.swift:155:                remindToReplace(alarm)
```

Before the work this prints nothing, because the call did not exist.

### Scope

- Diff stat: as Check 3 shows above.
- Worktree used: `/home/claude/nps-replace`, the one the specifying session created as `../nps-replace`. This executor did not run `git worktree add` again.
- The main checkout was not touched.

### Judgment calls

- The commit scope on the code commit is `core`, as the plan's message in Task 1 implies, although it also touches the app file. The change is one feature and one squash message will describe it, so one commit was kept.
- Two commits were made on the branch, one for the code and tests and one for the shipped move, so that the move stands beside the code the way Delivering a backlog item asks. The report is a third commit.
- The commit trailers are the two lines the specifying session gave in its message, with Claude Opus 5.5 as the co-author.
- The plan asked for the stage to be stored as the raw value of the stage, and this is done. A stage that goes back, for example when a new alarm has a later date, is stored as the lower stage. A later entry into that stage is then told again. This follows the stored-last-stage design in the plan and was not changed.

### What the plan got wrong

- Nothing in the code or the tests needed changing, and no step could not work as written.
- Check 2 cannot pass until this report exists, because the review-record guard reads the report. The plan says so, so it is noted here only so a reader does not take the first run as a failure.
- The plan's Trap says the core is built on Linux by the unit stage. The new `notice(after:replaceBy:)` in `ProtectCore` calls `Date.formatted(date:time:)`, and no other file in `Sources/ProtectCore` uses that API. It is available in Foundation on macOS 12 and later. On Linux it depends on the Swift toolchain version: it is available where swift-foundation provides `FormatStyle`, which is Swift 6 and later, and absent in older corelibs-Foundation. No Swift toolchain is installed in this container, so the Linux unit stage was not run here. See Outstanding.

### Outstanding

- The Linux unit stage (`swift test` in the pipeline) was not run. This container has no Swift toolchain. Whether `Date.formatted(date:time:)` builds in ProtectCore on Linux is not proven. If the unit stage fails there, the fix is a fixed-format date string in `notice(after:replaceBy:)`, which the reviewer may prefer. Any such change is a judgment about wording and belongs to the reviewing session.
- No notification was seen on a real Mac. The unit tests cover the stages and the notice text. The delivery through `Notifier` and the `UserDefaults` round trip across a restart were compiled but not exercised, because no run of the app happened here.
- The pull request has not been opened and nothing has been merged, as the plan says. The merge is the reviewing session's, after Filippo's combined check of Sprint 2.

## Review record

Reviewed by the specifying session of the Sprint 2 thread on 14 December 2026, after Filippo's combined Sprint 2 check.

### Checks re-run

Not re-run by hand. The host runs the pipeline and the `macOS app` workflow again on this branch, brought up to date with `main`, before the merge, and the required `pipeline / gate` must pass. The branch was also built and tested together with the rest of Sprint 2 on `check/sprint-2`: `macOS app` run 49252636849 and `Android app` run 49252641055, both success, on GitHub runners (macos-15, ubuntu-26.04).

### Found

Public exposure: the diff was read for names, home paths and hostnames. The handover names the container worktree by its absolute path, which is a container path and holds nothing personal. Nothing else.

Nothing. The item owes no manual step, and its rules are unit tests.

### Outstanding disposition

- None.

### Learnings routed

Nothing generalises beyond this plan.

### Merged because

Its checks are green and Filippo passed the combined Sprint 2 check on 14 December 2026 (`docs/verification-log.md`, entry "Sprint 2 combined check, Mac and Android").

### Tests changed

None. The plan marks no existing test.
