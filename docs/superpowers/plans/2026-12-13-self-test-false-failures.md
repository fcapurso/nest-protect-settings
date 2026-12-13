# Self tests count only the parts the alarm tests: Implementation Plan

> **For agentic workers:** execute every task in order, in the worktree below. The code
> is given verbatim. If a step cannot work as written, stop and say so in the handover
> report.

**Goal:** Protect reports the alarm as healthy when the Nest app does, by reading only the
self test fields of parts the alarm really tests.

**Backlog item:** `self-test-false-failures` (bug).

**Model tier: Small.** The change and its tests are given verbatim.

**Merge authority: parent review.** The sprint session reviews and merges.

**Manual check owed:** no new entry. The fix shows in the window on Filippo's next build.
Its rules are unit tests, and the menu bar check of `plan/background-app` sees the result.

## Why

On 13 December 2026 Filippo's alarm showed "Self tests: Failed: heat, us" and an amber
"Needs attention" ring, while the Nest app showed it healthy. `SmokeAlarm.selfTests` in
`Sources/ProtectCore/Records.swift` reads every field named `component_<part>_test_passed`,
so it counts every part the record mentions. Two of them are not real failures:

- `heat`: ha-nest-protect (MIT, see `NOTICE`) leaves the heat test out of its binary
  sensors with the comment "Disabled for now, since it seems like this state is not
  valid" (`custom_components/nest_protect/binary_sensor.py`, read 13 December 2026).
- `us`: the ultrasonic sensor of the first-generation Protect. Google's list of 2nd gen
  Nest Protect sensors (support.google.com/googlenest/answer/9251133) has smoke, CO,
  heat, humidity, occupancy, ambient light and microphone, and no ultrasonic sensor.

ha-nest-protect exposes exactly eight self test parts: speaker, smoke, co, wifi, led, pir,
buzzer and hum. This plan reads those and no others.

## Sources

The list of eight part names comes from ha-nest-protect's `binary_sensor.py`. Only the
field names are used, and its MIT notice is already in `NOTICE`.

## Delivers

self-test-false-failures

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-selftest -b plan/self-test-parts origin/main` |

The specifying session has already created this worktree, with this plan and the backlog
edit committed, so do not run the command again. Work in `../nps-selftest`.

## Global Constraints

- Change only the files in the File Structure table.
- Tests use made-up values only.
- `ProtectCore` imports Foundation only.

## Traps

- **The container may have no Swift toolchain.** Then the tests run only in CI, through
  the `macOS app` workflow (Task 3).
- **Do not drop unknown parts silently in the window code.** The filter belongs in the
  core property, so the window, the ring and anything built later all read the same list.

## File Structure

| File | Change |
|---|---|
| `Sources/ProtectCore/Records.swift` | `selfTests` reads only the eight known parts |
| `Tests/ProtectCoreTests/SelfTestTests.swift` | new: tests of the filter |
| `feature-catalog.yaml` | the bug item, building (done), shipped and modules (Task 4) |
| `docs/backlog-board/bands.yaml` | the bug's band (done) |
| `docs/superpowers/plans/2026-12-13-self-test-false-failures.md` | this plan, its handover report |
| `docs/backlog-board/BOARD.md` | rebuilt by the board hook on commit |

## Task 1: the filter

In `Sources/ProtectCore/Records.swift`, replace the `selfTests` property and its doc
comment with exactly this:

```swift
    /// The parts whose `component_<part>_test_passed` field is a real self test result.
    /// Others are left out: `heat` reads false on healthy alarms, and `us` is the
    /// first-generation ultrasonic sensor, which the second generation does not have.
    public static let selfTestParts: Set<String> = [
        "smoke", "co", "speaker", "buzzer", "led", "pir", "hum", "wifi",
    ]

    /// Self test results of the parts in `selfTestParts`, sorted by part.
    public var selfTests: [(part: String, passed: Bool)] {
        record.value.compactMap { key, value -> (String, Bool)? in
            guard key.hasPrefix("component_"), key.hasSuffix("_test_passed"),
                  let passed = value.boolValue else { return nil }
            let part = String(key.dropFirst("component_".count).dropLast("_test_passed".count))
            guard Self.selfTestParts.contains(part) else { return nil }
            return (part, passed)
        }
        .sorted { $0.0 < $1.0 }
        .map { (part: $0.0, passed: $0.1) }
    }
```

## Task 2: tests

Create `Tests/ProtectCoreTests/SelfTestTests.swift` with exactly this:

```swift
import XCTest
@testable import ProtectCore

final class SelfTestTests: XCTestCase {
    private func alarm(_ fields: [String: Bool]) -> SmokeAlarm {
        var value: [String: JSONValue] = [:]
        for (part, passed) in fields { value["component_\(part)_test_passed"] = .bool(passed) }
        return SmokeAlarm(record: Bucket(key: "topaz.FAKE", revision: 1, timestamp: 0, value: value))
    }

    func testHeatAndUltrasonicAreIgnored() {
        let tests = alarm(["smoke": true, "co": true, "heat": false, "us": false]).selfTests
        XCTAssertEqual(tests.map(\.part), ["co", "smoke"])
        XCTAssertTrue(tests.allSatisfy(\.passed))
    }

    func testAKnownPartThatFailsIsReported() {
        let tests = alarm(["smoke": true, "speaker": false]).selfTests
        XCTAssertEqual(tests.filter { !$0.passed }.map(\.part), ["speaker"])
    }

    func testAllEightKnownPartsAreRead() {
        var fields: [String: Bool] = [:]
        for part in SmokeAlarm.selfTestParts { fields[part] = true }
        fields["als"] = true
        fields["temp"] = true
        XCTAssertEqual(alarm(fields).selfTests.count, 8)
    }
}
```

If `JSONValue` has no `.bool` case, read `Sources/ProtectCore/JSONValue.swift` and use
its boolean case, and say so in the handover report.

## Task 3: compile and test on macOS

Commit and push the branch, then start the `macOS app` workflow on it:

```bash
gh api -X POST repos/fcapurso/nest-protect-settings/actions/workflows/macos-app.yml/dispatches -f ref=plan/self-test-parts
```

Find the run with
`gh api 'repos/fcapurso/nest-protect-settings/actions/runs?branch=plan/self-test-parts&per_page=5'`
and wait until it completes. It passes when the job `build` concludes `success` and its
log shows `SelfTestTests` with 3 tests and 0 failures. On a failure, read the job log
with `gh api repos/fcapurso/nest-protect-settings/actions/jobs/<job id>/logs`, fix, push
and run again. Stop after three failed runs and report.

## Task 4: ship the item

In `feature-catalog.yaml`, set `self-test-false-failures` to `status: shipped` with
`modules: [Sources/ProtectCore/Records.swift]` written as a YAML list.

## Checks

Run each after the handover report's own commit and paste the command and its output:

1. The `macOS app` run on the pushed code: `build` concludes `success`, URL given, and the
   `SelfTestTests` line from its log.
2. `npm --prefix .tropis test`: all pass except, until review, the review-record guard
   for this plan.
3. `git diff --stat origin/main...HEAD` lists only files in the File Structure table.
4. `git grep -n -F '"us"' -- Sources/ProtectCore/Records.swift` prints nothing, and
   `git grep -n -F '"pir"' -- Sources/ProtectCore/Records.swift` prints the list line.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, commit it, and
push. Do not open a pull request and do not merge.

## Handover report

### Task completion

- Task 1 (the filter): done as written. `Sources/ProtectCore/Records.swift` now has
  `public static let selfTestParts` and `selfTests` reads only those eight parts.
- Task 2 (tests): done as written. `Tests/ProtectCoreTests/SelfTestTests.swift` created.
  `JSONValue` has a `.bool` case, so no substitution was needed.
- Task 3 (compile and test on macOS): done. Commit `4b8a320` pushed; `macOS app` run
  `49087073146` (workflow_dispatch) concluded `success`, job `build` `success`.
- Task 4 (ship the item): done. `feature-catalog.yaml` sets `self-test-false-failures` to
  `shipped` with `modules` as a YAML list of `Sources/ProtectCore/Records.swift`.

### Verification results

1. macOS run on the pushed code. Command:
   `gh api -X POST repos/fcapurso/nest-protect-settings/actions/workflows/macos-app.yml/dispatches -f ref=plan/self-test-parts`
   Run: https://github.com/fcapurso/nest-protect-settings/actions/runs/49087073146
   Head `4b8a32004d54afa9898bf8d41a02bd04e3a0eb4a`. Status `completed`, conclusion `success`,
   job `build` (id 150994923541) `success`.
   Log lines from the job log:
   ```
   Test Suite 'SelfTestTests' passed at 2026-12-13 08:27:09.649.
   Executed 3 tests, with 0 failures (0 unexpected) in 0.000 (0.000) seconds
   Executed 22 tests, with 0 failures (0 unexpected) in 0.019 (0.020) seconds
   ```
   The run was on `4b8a320`. The two later commits (`ecbdfc4` shipping the item and this
   report's commit) change no file under the workflow's paths (`Package.swift`,
   `Sources/**`, `Tests/**`, `scripts/**`, `VERSION`), so no rerun was needed for them.
   Tool: GitHub Actions, `macos-15` runner, Swift test output as printed by the job.
2. `npm --prefix .tropis test` (run in the container, Linux x86_64, Node v22.23.5,
   git 2.43.0). Output tail:
   ```
   Test Suites: 15 passed, 15 total
   Tests:       98 passed, 98 total
   ```
   All pass. The review-record guard for this plan passed too, so nothing is pending on it.
3. `git diff --stat origin/main...HEAD` (before this report's commit):
   ```
   Sources/ProtectCore/Records.swift                  |  14 +-
   Tests/ProtectCoreTests/SelfTestTests.swift         |  29 ++++
   docs/backlog-board/BOARD.md                        |  16 +-
   docs/backlog-board/bands.yaml                      |  21 ++-
   .../plans/2026-12-13-self-test-false-failures.md   | 180 +++++++++++++++++++++
   feature-catalog.yaml                               |  19 +++
   6 files changed, 262 insertions(+), 17 deletions(-)
   ```
   Every file is in the File Structure table. `BOARD.md` is rebuilt by the board hook, and
   `bands.yaml` and the plan file were committed by the specifying session.
4. `git grep -n -F '"us"' -- Sources/ProtectCore/Records.swift` printed nothing (exit 1).
   `git grep -n -F '"pir"' -- Sources/ProtectCore/Records.swift` printed:
   `Sources/ProtectCore/Records.swift:89:        "smoke", "co", "speaker", "buzzer", "led", "pir", "hum", "wifi",`

### Scope

- Worktree used: `/home/claude/nps-selftest` on branch `plan/self-test-parts`, the
  worktree the plan named. No other checkout was touched.
- Commits on the branch: `4b8a320` (fix, core and tests), `ecbdfc4` (shipped status).
  Pushed to `origin/plan/self-test-parts`. No pull request opened, nothing merged.

### Judgment calls

- The test file's commit used the author attribution given in the dispatch prompt
  (Claude Opus 5.5), as instructed.
- The second acceptance criterion ("a green ring and All clear") is not covered by a
  test that reads the ring or the "All clear" text. The ring reads `selfTests` through
  the window code, which is not unit-testable on Linux, and the plan says no manual-check
  entry is owed. The reviewer should decide whether the `plan/background-app` menu bar
  check covers this criterion before the item is treated as fully verified.

### What the plan got wrong

- Nothing that could not work as written. The plan's Task 3 says the run is started after
  pushing; the `macos-app` workflow has no push trigger for plan branches, so the
  `workflow_dispatch` call was required, as the plan said.

### Outstanding

- Review and merge by the sprint session (parent review, per the plan). Not opened, not merged.
- The second acceptance criterion needs the reviewer's view (see Judgment calls).
- The live alarm has not been tested. The plan does not require it.

### Rerun after the report's own commit (`704f584`)

- `npm --prefix .tropis test` (Linux x86_64, Node v22.23.5):
  ```
  Test Suites: 1 failed, 14 passed, 15 total
  Tests:       1 failed, 97 passed, 98 total
  ```
  The failure is `guards/review-record.test.js`, "gives every executed plan a review
  record": `2026-12-13-self-test-false-failures.md: a handover report and no review
  record`. The plan says this guard fails until review, so it is the expected result and
  is left for the reviewing session to close with the review record.
- `git diff --stat origin/main...HEAD` now lists the same six files, with this report's
  additions counted in the plan file's line.
- `git grep -c -F '"us"' -- Sources/ProtectCore/Records.swift` still prints nothing (exit 1).

## Review record

### Checks re-run

Run by the sprint session with git 2.43.0 and Node 22.23.5 on Linux x86_64.

- Check 1: https://github.com/fcapurso/nest-protect-settings/actions/runs/49087073146 is on `4b8a320`, concluded `success`, and its log shows `SelfTestTests` with 3 tests and 0 failures. Later commits change only the plan, catalog and board.
- Check 3, `git diff --stat origin/main...HEAD`: 6 files, all in the File Structure table.
- Check 4: `"us"` does not appear in `Records.swift`, and `"pir"` appears on the list line.
- The Swift diff is the plan's verbatim code. I read it line by line.

### Found

Public exposure: nothing. Tests use `topaz.FAKE` and no real values.

Criterion 2, the green ring, needs no separate test. On main, `RingState` in `AlarmDrawing.swift` reads `alarm.selfTests`, and on `plan/background-app` `AlarmHealth` reads the same property, so both now see only the eight parts. Filippo's window shows the result on his next build.

### Outstanding disposition

- Green ring on the real alarm: Filippo sees it on the next build he opens, the menu bar build of PR 10. No separate entry is needed, because the menu bar check's step 1 expects a plain all clear icon.
- Commit attribution on the executor's commits names the model this session's instructions gave. No change needed.

### Learnings routed

None generalise. The reason for each excluded part is in the code comment, and the item's comment in the catalog.

### Merged because

The filter matches the evidence from ha-nest-protect and Google's sensor list, and its tests pass on macOS.
