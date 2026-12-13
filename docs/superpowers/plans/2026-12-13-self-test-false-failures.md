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
