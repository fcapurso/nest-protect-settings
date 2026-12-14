# A battery level that makes sense: Implementation Plan

> **For agentic workers:** execute every task in order, in the worktree below. The code
> is given verbatim. If a step cannot work as written, stop and say so in the handover
> report.

**Goal:** the window and the menu bar say the battery as Good or Replace soon with
roughly how much is left, such as "Good, about 40% left", instead of "OK (level 4749)".

**Backlog item:** `clear-battery-level` (improvement).

**Model tier: Small.** The code and its tests are given verbatim.

**Merge authority: parent review.** The specifying session reviews and merges after
Filippo looks at it.

**Merges after:** title-bar-line

**Manual check owed:** yes, written by the specifying session to
`docs/verification-log.md` as `pending` once the build is ready.

## Why

On 13 December 2026 Filippo's alarm showed "Battery: OK (level 4749)". The number says
nothing to him. `battery_level` on a `topaz` record is the battery voltage in
millivolts: ha-nest-protect (MIT, already credited in `NOTICE`) reads it so, shows it
as volts in one sensor, and turns it into a percentage in another with a curve fitted
to the discharge of the L91 lithium AA cell, as its comment says
(`custom_components/nest_protect/sensor.py`, `milli_volt_to_percentage`, read 13
December 2026). Its comment also says the estimate is rough and not linear.

So the app keeps the health word the alarm reports, says Good instead of OK, and adds
the estimate rounded to the nearest 10%, so it reads as the rough figure it is.

The curve, worked through for a few values (Python, the same formula):

| mV | % |
|---|---|
| 6000 | 100 |
| 5000 | 53 |
| 4900 | 44 |
| 4749 | 39 |
| 4600 | 23 |
| 4300 | 4 |
| 3500 | 0 |
| 3000 | none |

## Sources

The four slopes and intercepts and the 3000 to 6000 mV range come from
ha-nest-protect's `milli_volt_to_percentage`. The Swift is written for this project.
Its MIT notice is already in `NOTICE`, which this plan extends by one sentence.

## Delivers

clear-battery-level

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-battery -b plan/clear-battery-level origin/main` |

The specifying session has already created this worktree, with this plan and the
backlog edit committed, so do not run the command again. Work in `../nps-battery`.

## Global Constraints

- **Change only the files in the File Structure table.**
- **`ProtectCore` imports Foundation only.** The estimate and the wording live in the
  core so the unit stage tests them on Linux.
- **Tests use made-up values only.**
- **The alarm's state rules do not change.** `AlarmHealth` still turns amber on
  `battery_health_state`, never on the estimate.

## Traps

- **The app does not build on Linux.** `swift test` there proves the core. The app
  compiles in the `macOS app` workflow (Task 5).
- **Rounding.** Swift's `rounded()` rounds halves away from zero. None of the test
  values lands on a half, so the tests do not depend on it.
- **The container may have no Swift toolchain.** Then the tests run only in CI.

## File Structure

| File | Change |
|---|---|
| `Sources/ProtectCore/Records.swift` | `batteryPercent` and `batterySummary` on `SmokeAlarm` |
| `Tests/ProtectCoreTests/BatteryTests.swift` | new: tests of the estimate and the wording |
| `Sources/ProtectSettings/ContentView.swift` | the battery row shows `batterySummary` |
| `Sources/ProtectSettings/MenuBar.swift` | the menu's battery line shows `batterySummary` |
| `NOTICE` | one sentence crediting the battery curve |
| `feature-catalog.yaml` | the item, building (done), shipped and modules (Task 6) |
| `docs/backlog-board/bands.yaml` | the item's band (done) |
| `docs/superpowers/plans/2026-12-13-clear-battery-level.md` | this plan, its handover report |
| `docs/verification-log.md` | the manual check (specifying session) |
| `docs/backlog-board/BOARD.md` | rebuilt by the board hook on commit |

## Task 1: the estimate and the wording

In `Sources/ProtectCore/Records.swift`, replace these two lines:

```swift
    /// Battery level as reported, probably millivolts.
    public var batteryLevel: Int? { int("battery_level") }
```

with exactly this:

```swift
    /// Battery voltage in millivolts, as `battery_level` reports it.
    public var batteryLevel: Int? { int("battery_level") }

    /// A rough share of battery left, from 0 to 100, estimated from the voltage with a
    /// curve fitted to the discharge of an L91 lithium AA cell, as ha-nest-protect does.
    /// Nil outside 3000 to 6000 mV, where the curve says nothing.
    public var batteryPercent: Int? {
        guard let mV = batteryLevel, mV > 3000, mV <= 6000 else { return nil }
        let v = Double(mV)
        let (slope, intercept): (Double, Double)
        switch mV {
        case 4951...: (slope, intercept) = (0.001816609, -8.548096886)
        case 4801...: (slope, intercept) = (0.000291667, -0.991176471)
        case 4501...: (slope, intercept) = (0.001077342, -4.730392157)
        default: (slope, intercept) = (0.000434641, -1.825490196)
        }
        return max(0, min(100, Int(((slope * v + intercept) * 100).rounded())))
    }

    /// The battery in words: the health the alarm reports, then the estimate rounded to
    /// the nearest 10%, such as "Good, about 40% left" or "Replace soon, under 10% left".
    public var batterySummary: String {
        let health = batteryHealthy.map { $0 ? "Good" : "Replace soon" } ?? "Unknown"
        guard let percent = batteryPercent else { return health }
        if percent < 10 { return "\(health), under 10% left" }
        let rounded = Int((Double(percent) / 10).rounded()) * 10
        return "\(health), about \(rounded)% left"
    }
```

## Task 2: tests

Create `Tests/ProtectCoreTests/BatteryTests.swift` with exactly this:

```swift
import XCTest
@testable import ProtectCore

final class BatteryTests: XCTestCase {
    private func alarm(level: Int?, healthState: Int? = 0) -> SmokeAlarm {
        var value: [String: JSONValue] = [:]
        if let level { value["battery_level"] = .number(Double(level)) }
        if let healthState { value["battery_health_state"] = .number(Double(healthState)) }
        return SmokeAlarm(record: Bucket(key: "topaz.FAKE", revision: 1, timestamp: 0, value: value))
    }

    func testPercentFollowsTheCurve() {
        XCTAssertEqual(alarm(level: 6000).batteryPercent, 100)
        XCTAssertEqual(alarm(level: 5000).batteryPercent, 53)
        XCTAssertEqual(alarm(level: 4900).batteryPercent, 44)
        XCTAssertEqual(alarm(level: 4749).batteryPercent, 39)
        XCTAssertEqual(alarm(level: 4600).batteryPercent, 23)
        XCTAssertEqual(alarm(level: 4300).batteryPercent, 4)
        XCTAssertEqual(alarm(level: 3500).batteryPercent, 0)
    }

    func testNoPercentOutsideTheCurve() {
        XCTAssertNil(alarm(level: 3000).batteryPercent)
        XCTAssertNil(alarm(level: 6001).batteryPercent)
        XCTAssertNil(alarm(level: nil).batteryPercent)
    }

    func testSummaryInWords() {
        XCTAssertEqual(alarm(level: 4749).batterySummary, "Good, about 40% left")
        XCTAssertEqual(alarm(level: 5000).batterySummary, "Good, about 50% left")
        XCTAssertEqual(alarm(level: 4300, healthState: 1).batterySummary, "Replace soon, under 10% left")
        XCTAssertEqual(alarm(level: nil).batterySummary, "Good")
        XCTAssertEqual(alarm(level: nil, healthState: nil).batterySummary, "Unknown")
    }
}
```

## Task 3: the window and the menu

1. In `Sources/ProtectSettings/ContentView.swift`, replace the body of the private
   `batteryText` property so it reads `alarm.batterySummary`:

```swift
    private var batteryText: String {
        alarm.batterySummary
    }
```

2. In `Sources/ProtectSettings/MenuBar.swift`, replace the body of
   `batteryText(_ alarm: SmokeAlarm)` the same way:

```swift
    private func batteryText(_ alarm: SmokeAlarm) -> String {
        alarm.batterySummary
    }
```

## Task 4: the notice

In `NOTICE`, after the sentence that ends "also ported to Swift.", add this sentence on
its own line, before "The ha-nest-protect licence":

```
The battery estimate uses the voltage curve of ha-nest-protect's milli_volt_to_percentage.
```

## Task 5: compile and test on macOS

Commit and push the branch, then start the `macOS app` workflow on it:

```bash
gh api -X POST repos/fcapurso/nest-protect-settings/actions/workflows/macos-app.yml/dispatches -f ref=plan/clear-battery-level
```

Find the run with
`gh api 'repos/fcapurso/nest-protect-settings/actions/runs?branch=plan/clear-battery-level&per_page=5'`
and wait until it completes. It passes when the job `build` concludes `success` and its
log shows `BatteryTests` with 3 tests and 0 failures. On a failure, read the job log
with `gh api repos/fcapurso/nest-protect-settings/actions/jobs/<job id>/logs`, fix, push
and run again. Stop after three failed runs and report.

## Task 6: ship the item

In `feature-catalog.yaml`, set `clear-battery-level` to `status: shipped` with `modules`
as a YAML list of `Sources/ProtectCore/Records.swift`,
`Sources/ProtectSettings/ContentView.swift` and `Sources/ProtectSettings/MenuBar.swift`.

## Checks

Run each after the handover report's own commit and paste the command and its output:

1. The `macOS app` run on the pushed Swift code: `build` concludes `success`, URL
   given, and the `BatteryTests` line from its log.
2. `npm --prefix .tropis test`: all pass except, until review, the review-record guard
   for this plan.
3. `git diff --stat origin/main...HEAD` lists only files in the File Structure table.
4. `git grep -n -F "(level " -- Sources/ProtectSettings` prints nothing. Before the work
   it prints two lines, one in each of `ContentView.swift` and `MenuBar.swift`.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, commit it, and
push. Do not open a pull request and do not merge.

## Handover report

### Task completion

- Task 1, the estimate and the wording: done as written, in `Sources/ProtectCore/Records.swift`.
- Task 2, the tests: done as written, `Tests/ProtectCoreTests/BatteryTests.swift`.
- Task 3, the window and the menu: done as written, in `ContentView.swift` and `MenuBar.swift`.
- Task 4, the notice: done, with the line split as described under Judgment calls.
- Task 5, compile and test on macOS: done on the first run. Run 49155132182 concluded `success` on commit 681cc32. No rerun was needed.
- Task 6, ship the item: done. `clear-battery-level` is `status: shipped` with the three modules. See Outstanding for the criterion that the catalog rule asks to be recorded first.

### Verification results

Commands run in `/home/claude/nps-battery` on Linux x86_64, with Node from the container and git from the container. The macOS tests ran on GitHub's `macos-latest` runner.

1. macOS run. `gh api repos/fcapurso/nest-protect-settings/actions/runs/49155132182` gives `completed success`. The run is https://github.com/fcapurso/nest-protect-settings/actions/runs/49155132182 and its build job is 151210803896. Its log, from `gh api repos/fcapurso/nest-protect-settings/actions/jobs/151210803896/logs`, shows:
   - `Test Suite 'BatteryTests' started`
   - `Test Case '-[ProtectCoreTests.BatteryTests testNoPercentOutsideTheCurve]' passed`
   - `Test Case '-[ProtectCoreTests.BatteryTests testPercentFollowsTheCurve]' passed`
   - `Test Case '-[ProtectCoreTests.BatteryTests testSummaryInWords]' passed`
   - `Test Suite 'BatteryTests' passed`
   - `Executed 3 tests, with 0 failures (0 unexpected)`
   - Whole package: `Executed 38 tests, with 0 failures (0 unexpected)`
2. `npm --prefix .tropis test` on commit c7b609e. Output ends with `Test Suites: 15 passed, 15 total` and `Tests: 102 passed, 102 total`. The review-record guard passed as well, because this plan has no handover report on `main` yet.
3. `git diff --stat origin/main...HEAD`, on c7b609e:
   ```
    NOTICE                                    |  4 +++-
    Sources/ProtectCore/Records.swift         | 28 ++++++++++++++++++++++++-
    Sources/ProtectSettings/ContentView.swift |  4 +---
    Sources/ProtectSettings/MenuBar.swift     |  4 +---
    Tests/ProtectCoreTests/BatteryTests.swift | 35 +++++++++++++++++++++++++++++++
    docs/backlog-board/BOARD.md               | 35 ++++++++++++-------------------
    feature-catalog.yaml                      |  7 +++++--
    7 files changed, 85 insertions(+), 32 deletions(-)
   ```
   Every file is in the File Structure table. `docs/backlog-board/BOARD.md` is rebuilt by the board hook on commit, as the table says. The `docs/superpowers/plans/` file is the plan itself, which was already on the branch before this work.
4. `git grep -n -F "(level " -- Sources/ProtectSettings` prints nothing and exits 1. Before the work it printed one line in each of `ContentView.swift` and `MenuBar.swift`.

Re-runs after this report's own commit are in the final reply to the specifying session, since the report cannot contain its own commit.

### Scope

Every file in the diff appears in the File Structure table. The worktree used is `/home/claude/nps-battery`, the worktree the plan named. Nothing was created in the main checkout.

### Judgment calls

- NOTICE: the plan says to add the battery sentence "on its own line, before 'The ha-nest-protect licence'". In the file that phrase sits on the same line as "also ported to Swift." So I put the battery sentence on its own line after "also ported to Swift." and started a new line with "The ha-nest-protect licence, which gpsoauth's matches:". No wording was changed.
- The board: `docs/backlog-board/BOARD.md` changed in the catalog commit because the board hook rebuilt it. I did not edit it by hand.
- Commit trailers use the Opus 5.5 co-author line the executor brief gave, not the Haiku line in the session attribution.
- Commit order: the Swift code is 681cc32, and the catalog change is c7b609e. The macOS run ran on 681cc32. The catalog commit is docs only and touches no Swift path, so the run stays valid for the Swift code.

### What the plan got wrong

- Task 6 sets `shipped` now. The backlog rule in `.claude/rules/catalogs.md` says a backlog item may reach `shipped` only when every acceptance criterion is covered by an automated test or a recorded entry in `docs/verification-log.md`. Criterion 1 (the window and the menu bar show Good or Replace soon with the estimate) and criterion 2 (the under 10 percent and no-voltage wording on screen) are covered only in part. `BatteryTests` covers the wording that `batterySummary` returns. The views only pass that string through and cannot be tested on Linux or in the unit stage. The plan's manual check, which the specifying session writes as `pending`, is the record that would cover them. It has not been written yet. Until it is, the shipped status is ahead of the record the rule asks for.
- The plan's NOTICE instruction assumed the target sentence sat on its own line. It did not, as noted above.

### Outstanding

- The manual check for criteria 1 and 2, on the real alarm reading in the window and the menu bar. It is owed by the specifying session, through `/manual-check`, and must be recorded in `docs/verification-log.md`. Filippo's Mac is needed for it. Until that entry exists, the shipped status should be reconsidered by the specifying session.
- The review record for this plan, which the specifying session writes before the squash.
- Nothing was opened as a pull request and nothing was merged, as the plan says.

## Review record

Reviewed by the specifying session of the Sprint 2 thread on 14 December 2026, after Filippo's combined Sprint 2 check.

### Checks re-run

Not re-run by hand. The host runs the pipeline and the `macOS app` workflow again on this branch, brought up to date with `main`, before the merge, and the required `pipeline / gate` must pass. The branch was also built and tested together with the rest of Sprint 2 on `check/sprint-2`: `macOS app` run 49252636849 and `Android app` run 49252641055, both success, on GitHub runners (macos-15, ubuntu-26.04).

### Found

Public exposure: the diff was read for names, home paths and hostnames. The handover names the container worktree by its absolute path, which is a container path and holds nothing personal. Nothing else.

The handover was right that the shipped status ran ahead of the record. The combined check, steps 4 and 6, now covers criteria 1 and 2 on the real alarm, in the window, the menu bar and the phone.

### Outstanding disposition

- Criteria 1 and 2 on screen: passed by Filippo in the combined check.

### Learnings routed

Nothing generalises beyond this plan.

### Merged because

Its checks are green and Filippo passed the combined Sprint 2 check on 14 December 2026 (`docs/verification-log.md`, entry "Sprint 2 combined check, Mac and Android").

### Tests changed

None. The plan marks no existing test.
