# A shared core for the phone and later platforms: Implementation Plan

> **For agentic workers:** execute every task in order, in the worktree below. The Swift
> core is the specification: port it, do not redesign it. If a step cannot work as
> written, say so in the handover report.

**Goal:** a Kotlin Multiplatform core under `kotlin/` that signs in, reads and writes the
alarm exactly as `Sources/ProtectCore` does, with one folder of shared test files that
both the Swift tests and the Kotlin tests read, so the two cores cannot drift apart
without a test failing.

**Backlog item:** `shared-kotlin-core` (chore).

**Model tier: Medium.** A line by line port with judgment about Kotlin idioms, plus a
build that only CI or a network-enabled machine can prove.

**Merge authority: parent review.** The specifying session reviews and merges after
Filippo's combined Sprint 2 check.

**Manual check owed:** none. The core has no screen. The Android app's check covers it
in use.

## Why

Filippo chose Kotlin Multiplatform on 13 December 2026, sharing only the core
(`docs/superpowers/specs/2026-12-13-more-platforms.md`, section Decision). The Android
sign-in spike answered go with conditions
(`docs/superpowers/specs/2026-12-13-android-sign-in-spike.md`): the token swap must be
sent without ALPN, and `HttpsURLConnection` did that on Android, with a raw `SSLSocket`
HTTP/1.1 client as the fallback.

The spec names the risk of two cores: shared test files keep them in step. A change to
one core then fails the other's tests until both agree.

## Sources

Ported from this repository's own `Sources/ProtectCore` (written for this project, with
the parts already credited in `NOTICE`: the master token flow after gpsoauth and
ha-nest-protect, MIT). No other source. `NOTICE` needs no change, since its notice covers
the expression already in the Swift core, which this port carries over.

## Delivers

shared-kotlin-core

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-kcore -b plan/shared-kotlin-core origin/main` |

The specifying session has already created this worktree. Work in `../nps-kcore`.

## Global Constraints

- **The Swift core is not changed.** Nothing under `Sources/` changes. Only one new
  Swift test file is added.
- **The same writes.** `SettingChange.fields`, `writableFields` and `checkWritable`
  must give exactly the Swift results. The shared test files prove it.
- **No Google identifiers beyond the agreed ones.** Only the two signature hashes and
  the package name already in `Sources/ProtectCore/GoogleAccount.swift`. No client ids
  or secrets. Copy them from that file, with its comment.
- **Google's Android sign-in endpoint never sees ALPN.** The JVM transport for
  `android.clients.google.com` uses `HttpsURLConnection` and must never set application
  protocols. Keep a raw `SSLSocket` HTTP/1.1 transport as the fallback, as the spike's
  findings say.
- **No cookie store.** As in Swift, the client sends and merges the Google cookie string
  by hand. The JVM transport must not install a `CookieHandler` and must return each
  `Set-Cookie` header on its own.
- **`commonMain` has no platform code.** It uses only the Kotlin standard library,
  `kotlinx-serialization-json` and `kotlinx-coroutines-core`. Sockets and
  `HttpsURLConnection` go in `jvmMain`, which the Android app uses.
- **Made-up values only** in fixtures and tests: the Swift `Sample` values
  (`topaz.FAKESERIAL`, `room-1`, `home-1` and so on) are the model.
- **Plain words, no em dashes, no semicolons** in any prose and comments.

## Traps

- **This container may not reach Maven Central** (it answered HTTP 429 on 13 December
  2026) and cannot reach `dl.google.com`. The Gradle plugin portal answered. Try a
  local build first. If dependencies cannot be fetched, prove the build on GitHub
  Actions instead, through the pipeline run that Task 6 starts, and say so in the
  handover report.
- **The Gradle wrapper must be committed** so the pipeline runs the same Gradle
  everywhere. Generate it with the local `gradle wrapper --gradle-version 8.14.3` inside
  `kotlin/`. If that fails because the distribution cannot be downloaded, the
  generated `gradlew`, `gradlew.bat` and `gradle/wrapper/*` are still written: commit
  them.
- **Battery and replace-by logic are not on `main` yet.** They are on the open branches
  `plan/clear-battery-level` (`SmokeAlarm.batteryPercent`, `batterySummary` in
  `Sources/ProtectCore/Records.swift`) and `plan/replace-by-reminder` (`ReplaceStage`
  in `Sources/ProtectCore/Watch.swift`). Port them from those branches too
  (`git show origin/plan/clear-battery-level:Sources/ProtectCore/Records.swift`), with
  Kotlin tests that mirror the Swift tests on those branches. Do not put them in the
  shared fixtures, because the Swift tests on `main` cannot pass on them until those
  branches merge.
- **The Swift tests cannot run in this container** (no Swift toolchain). The new Swift
  test file is proven by the pipeline's unit stage and the `macOS app` workflow.

## File Structure

| File | Change |
|---|---|
| `kotlin/settings.gradle.kts` | new: the Gradle build, one module `core` |
| `kotlin/build.gradle.kts` | new: plugin versions |
| `kotlin/gradle.properties` | new |
| `kotlin/gradlew`, `kotlin/gradlew.bat`, `kotlin/gradle/wrapper/gradle-wrapper.jar`, `kotlin/gradle/wrapper/gradle-wrapper.properties` | new: Gradle 8.14.3 wrapper |
| `kotlin/core/build.gradle.kts` | new: Kotlin Multiplatform, `jvm()` target, JVM 17 |
| `kotlin/core/src/commonMain/kotlin/io/github/fcapurso/protect/core/*.kt` | new: the port |
| `kotlin/core/src/jvmMain/kotlin/io/github/fcapurso/protect/core/*.kt` | new: the transports |
| `kotlin/core/src/jvmTest/kotlin/io/github/fcapurso/protect/core/*.kt` | new: the Kotlin tests |
| `kotlin/.gitignore` | new: `.gradle/`, `build/` |
| `fixtures/core/*.json` | new: the shared test files |
| `Tests/ProtectCoreTests/SharedFixtureTests.swift` | new: Swift reads the shared test files |
| `pipeline/unit.sh` | **adapts**: also runs the Kotlin tests |
| `.claude/rules/protect-core.md` | its `paths:` header adds `kotlin/**` and `fixtures/**` |
| `.cursor/rules/protect-core.mdc` | regenerated by `npm --prefix .tropis run rules` |
| `AGENTS.md` | one Gotcha: two cores, shared fixtures, a change goes to both |
| `feature-catalog.yaml` | the item to shipped with modules (Task 7) |
| `docs/backlog-board/BOARD.md` | rebuilt by the board hook on commit |
| `docs/superpowers/plans/2026-12-13-shared-kotlin-core.md` | this plan, its handover report |

`pipeline/unit.sh` is marked **adapts** because the test path list in
`.claude/rule-areas.json` covers `pipeline/**`: it gains a step and no existing step or
expectation changes.

## Task 1: the Gradle build

Kotlin 2.1 or later, `org.jetbrains.kotlin.multiplatform` and
`org.jetbrains.kotlin.plugin.serialization` at the same version,
`kotlinx-serialization-json` 1.7 or later, `kotlinx-coroutines-core` and, for tests,
`kotlinx-coroutines-test` and `kotlin("test")`. One target, `jvm()`, toolchain 17. Group
`io.github.fcapurso.protect`. No Android plugin in this build: the Android app is a
separate plan and consumes the JVM target. `./gradlew -p kotlin check` from the
repository root runs every Kotlin test.

## Task 2: the port

One Kotlin file per Swift file, same names where Kotlin allows, in package
`io.github.fcapurso.protect.core`:

| Swift (`Sources/ProtectCore`) | Kotlin (`commonMain` unless said) |
|---|---|
| `JSONValue.swift` | `JsonValue.kt`: a sealed class with the same cases and the same equality, convertible to and from `kotlinx.serialization.json.JsonElement` |
| `Records.swift` | `Records.kt`, with `batteryPercent` and `batterySummary` from `plan/clear-battery-level` |
| `Settings.swift` | `Settings.kt` |
| `Watch.swift` | `Watch.kt`, with `ReplaceStage` from `plan/replace-by-reminder`. The notice body formats the date as `d MMMM yyyy` in English, for example `1 March 2030`, written by hand from the date's parts so `commonMain` needs no platform formatter |
| `Cookies.swift` | `Cookies.kt` |
| `GoogleAccount.swift` | `GoogleAccount.kt`, the form and the response parsing. The request itself goes through the transport |
| `ProtectError.swift` | `ProtectError.kt`: a sealed exception class with the same cases and messages |
| `HTTP.swift` | `Http.kt` in `commonMain`: `HttpRequest`, `HttpReply` and `interface HttpTransport { suspend fun send(request: HttpRequest): HttpReply }`. `jvmMain`: `UrlConnectionTransport` (no cookie handler, every `Set-Cookie` kept apart, no ALPN anywhere) and `PlainTlsTransport` (raw `SSLSocket`, HTTP/1.1, no application protocols) |
| `ProtectClient.swift` | `ProtectClient.kt`: the same steps, the same URLs, headers and bodies, the same `check` steps |

Swift `Date` becomes epoch seconds as `Long` or `kotlin.time.Instant` if the Kotlin
version has it stable, the executor's choice, stated in the handover.

## Task 3: the shared test files

Create `fixtures/core/` with these files, every value made up:

- `setting-changes.json`: an array with one entry for every `SettingChange` case and
  value the Swift enum allows (two booleans each for the five on and off settings, the
  three brightness levels, the four languages, one room `room-1`). Each entry has
  `change` (for example `{"kind":"brightness","value":3}`), `fields` (the exact MERGE
  fields) and `label` (the Swift label).
- `refused-fields.json`: the fields `checkWritable` must refuse, at least
  `software_version`, `hushed_state`, `smoke_status`, `gesture_hush_enable`,
  `auto_away`, `wired_led_enable`.
- `cookies.json`: the merge, collect and parse cases from the Swift `CookieTests`, as
  inputs and expected outputs.
- `exchange-form.json`: the form `GoogleAccount.exchangeForm` builds for
  `probe@example.com`, token `oauth2_4/madeup` and android id `0123456789abcdef`, as an
  ordered array of `[name, value]` pairs, and the same for any other form the Swift file
  builds.
- `records.json`: the Swift `Sample.topaz` and `Sample.where_` records as one
  `app_launch` answer, with the values a read must give: language `nl_NL`, brightness
  2, battery healthy, all clear, rooms in name order `Hallway`, `Kitchen`.
- `merge-body.json`: the exact `/v6/put` body for `.language(.englishUS)` on
  `topaz.FAKESERIAL` at revision -12, as the Swift `testWriteSendsOneMergeOnTheReadRevision`
  checks it.

Write the expected values by reading the Swift code and tests on `main`. Where a Swift
test does not pin a value, the Swift test written in Task 4 proves it.

## Task 4: the Swift side

Add `Tests/ProtectCoreTests/SharedFixtureTests.swift`. It finds the folder from
`#filePath` (three levels up, then `fixtures/core`), decodes each file with `JSONValue`
or `Codable`, and asserts that the Swift core gives exactly the expected values: every
setting change's fields and label, every refused field, every cookie case, the exchange
form in order, the read values, and the merge body sent through `FakeTransport`. It
imports Foundation and XCTest only and works on Linux and macOS.

## Task 5: the Kotlin tests

In `jvmTest`: one test class per Swift test class on `main`, carrying over every Swift
test case with the same made-up values, plus the battery and replace-by tests from the
two branches. Plus `SharedFixtureTest.kt`, which reads `fixtures/core` (found from the
Gradle project directory, `../../fixtures/core` relative to `kotlin/core`) and asserts
the same things as the Swift file. A fake transport answers by URL match, as
`FakeTransport` does.

## Task 6: the pipeline and the rule

1. In `pipeline/unit.sh`, after `swift test`, add `kotlin/gradlew -p kotlin --no-daemon check`.
   GitHub's `ubuntu-latest` image has Java 17. If the pipeline log shows it does not,
   say so and stop.
2. In `.claude/rules/protect-core.md`, change the header to
   `paths: ["Sources/ProtectCore/**", "Sources/ProtectSettings/**", "kotlin/**", "fixtures/**"]`,
   and add one bullet at the end:
   `- **Two cores, one behaviour.** The Kotlin core under kotlin/ is a port of ProtectCore. A change to what either core sends or reads goes to both, with the shared test files in fixtures/core changed first.`
   Then run `npm --prefix .tropis run rules`.
3. In `AGENTS.md`, under Gotchas, add:
   `- **There are two cores.** kotlin/ holds a Kotlin port of ProtectCore for Android. Both read fixtures/core, so a change to either core's writes, reads or sign-in fails the other's tests until both agree. kotlin/gradlew -p kotlin check runs the Kotlin tests.`

Commit and push, then open a **draft** pull request so the pipeline does not run yet:
`gh api -X POST repos/fcapurso/nest-protect-settings/pulls -f title="chore(core): a Kotlin core shared by the phone and later platforms" -f head=plan/shared-kotlin-core -f base=main -F draft=true -f body="Work in progress for plan docs/superpowers/plans/2026-12-13-shared-kotlin-core.md."`.
To run the pipeline, mark it ready for review with
`gh api -X POST repos/fcapurso/nest-protect-settings/pulls/<N>/ccr/ready_for_review`,
wait until the run has started, and convert it back with
`gh api -X POST repos/fcapurso/nest-protect-settings/pulls/<N>/ccr/convert_to_draft`.
The review-record guard fails that run until review, as expected. Every other check must
pass. Also start the `macOS app` workflow on the branch
(`gh api -X POST repos/fcapurso/nest-protect-settings/actions/workflows/macos-app.yml/dispatches -f ref=plan/shared-kotlin-core`)
so the Swift fixture test runs on macOS too.

## Task 7: ship the item

In `feature-catalog.yaml`, set `shared-kotlin-core` to `status: shipped` with `modules`
listing `kotlin/core` and `fixtures/core`.

## Checks

Run each after the handover report's own commit and paste the command and its output:

1. The pipeline run on the branch's head: its unit stage passed, with the Kotlin test
   count from its log (`BUILD SUCCESSFUL` and the number of tests) and the Swift line
   for `SharedFixtureTests`. Before the work there is no Kotlin step, so the log has no
   `gradlew` line.
2. The `macOS app` run on the head: `build` concluded `success`, with the
   `SharedFixtureTests` line from its log.
3. A red check: change one expected value in `fixtures/core/setting-changes.json` in a
   throwaway commit, run `kotlin/gradlew -p kotlin check` locally if the build works
   here, otherwise in the pipeline, show it fail, then drop the commit.
4. `git grep -n -i -E "client_id=[^f]|client_secret|aas_et/|oauth2_4/[^m]" -- kotlin fixtures`
   prints nothing.
5. `npm --prefix .tropis test` passes, except, until review, the review-record guard
   for this plan.
6. `git diff --stat origin/main...HEAD` lists only files in the File Structure table.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, commit it, push,
and leave the pull request a draft. Do not merge.
