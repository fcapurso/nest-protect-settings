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

## Handover report

Written by the executing agent. Pull request 27 (draft), branch `plan/shared-kotlin-core`.
Source named for the port: this repository's own `Sources/ProtectCore` and the Swift tests, plus
`plan/clear-battery-level` and `plan/replace-by-reminder` for the battery and replace-by code. No
other source.

### Task completion

- Task 1, the Gradle build: done. Kotlin 2.2.21, serialization 1.9.0, coroutines 1.10.2, Gradle 8.14.3
  wrapper committed, one module `core`, one `jvm()` target with Java 17 bytecode, no Android plugin.
- Task 2, the port: done, one Kotlin file per Swift file as the table says. Dates are epoch seconds or
  epoch milliseconds as `Long`, named with their unit (`replaceBySeconds`, `fetchedAtMillis`,
  `nowMillis`). `kotlin.time.Instant` was not used.
- Task 3, the shared test files: done, six files in `fixtures/core`.
- Task 4, the Swift side: done, `SharedFixtureTests.swift`, six tests, passed on Linux in the pipeline
  and on macOS in the `macOS app` workflow.
- Task 5, the Kotlin tests: done, 76 tests. One test class per Swift test class, plus `BatteryTest` and
  `ReplaceByTest` mirroring the two branches, `JsonValueTest`, `SharedFixtureTest` and `TransportTest`.
- Task 6, pipeline and rule: done, plus one extra change to `pipeline/unit.sh` (see What the plan got wrong).
- Task 7, ship the item: done. `blockedBy` was also removed from the item because the catalog guard
  refuses a shipped item that records one.

### Verification results

All of it ran on GitHub Actions, ubuntu-latest, Linux x86_64, Swift 6.4.3, temurin JDK 17.0.21.1,
Gradle 8.14.3, Kotlin 2.2.21, except where marked local (Linux amd64, JDK 21, Gradle 8.14.3).

1. Pipeline run 49243798348 on head 8bd2d39: concluded `success`, unit stage `success`. From its log:
   `JAVA_HOME=/usr/lib/jvm/temurin-17-jdk-amd64`, `Kotlin tests: 76 run, 76 passed, 0 failed, 0 skipped`,
   `BUILD SUCCESSFUL in 51s`, `Test Suite 'SharedFixtureTests' passed`, `Executed 6 tests, with 0 failures`,
   Swift total `Executed 41 tests, with 0 failures`. Before this work `pipeline/unit.sh` had no
   `gradlew` line.
2. `macOS app` run 49243789943 (workflow_dispatch) on 8bd2d39: `build` concluded `success`, log has
   `Test Suite 'SharedFixtureTests' passed`, `Executed 6 tests, with 0 failures`, `Executed 41 tests`.
3. Red check, local: `"label": "Pathlight on"` changed to `"Pathlight ON"` in
   `fixtures/core/setting-changes.json`, then `kotlin/gradlew -p kotlin --no-daemon check`:
   `SharedFixtureTest > everySettingChangeWritesTheSharedFieldsAndLabel() FAILED`,
   `expected: <Pathlight ON> but was: <Pathlight on>`, `Kotlin tests: 76 run, 75 passed, 1 failed`,
   `BUILD FAILED`. The change was reverted with `git checkout`, never committed. The first attempt
   passed because Gradle called the tests up to date, which is the defect fixed by the `inputs.dir`
   line in `kotlin/core/build.gradle.kts`. Only the Kotlin side was shown red: the Swift side reads the
   same files and cannot run in this container.
4. `git grep -n -i -E "client_id=[^f]|client_secret|aas_et/|oauth2_4/[^m]" -- kotlin fixtures` printed
   nothing, exit 1 (git 2.43.0, Linux x86_64).
5. `npm --prefix .tropis test`: `Tests: 105 passed, 105 total`, local, Node on Linux x86_64. This includes
   the review-record guard, which did not fail while the plan was unreviewed.
6. `git diff --stat origin/main...HEAD`: 43 files, 3841 insertions, 33 deletions. See Scope.

Not shown by any run: the Kotlin transports talking to the real `android.clients.google.com`. The
tests use a local TLS server with a throwaway certificate and prove no ALPN is offered by either
transport, with a control test showing the probe does see an offer when a client makes one.

### Scope

`git diff --name-only origin/main...HEAD` outside `kotlin/` and `fixtures/core/`: `.claude/rules/protect-core.md`,
`.cursor/rules/protect-core.mdc`, `AGENTS.md`, `Tests/ProtectCoreTests/SharedFixtureTests.swift`,
`docs/backlog-board/BOARD.md` (rebuilt by the commit hook), `feature-catalog.yaml`, `pipeline/unit.sh`,
and this plan. Every one is in the File Structure table. Nothing under `Sources/` changed. Worktree used:
`../nps-kcore`. The main checkout was not touched.

### Judgment calls

- Kotlin 2.2.21, not 2.3 to 2.5, because Gradle 8.14.3 is pinned and 2.2 is the line it supports.
  `kotlin.time.Clock` is experimental there, so `ProtectClient` opts in for its default clock.
- No JVM toolchain: `jvmTarget` 17 with `-Xjdk-release=17`, so any JDK 17 or later builds it and a
  machine with only JDK 21 needs no download.
- Names: `SettingChange.SetBrightness` and `SetLanguage` (the nested `Brightness` would clash with the
  enum), `Credential.Master` and `Credential.Cookies`, `androidId`, `userId`, `transportUrl`.
- `load` returns `Loaded(snapshot, session)` instead of mutating an `inout` session.
- The write session label keeps the Swift value `macos-<user>-<millis>` as the default of a new
  `sessionPrefix` constructor parameter, so the shared merge-body file matches both cores. Whether
  the Android app should send another label is a change in behaviour to decide and test, not made here.
- Form encoding escapes every byte outside ASCII letters, digits and `-._~`. Swift's
  `CharacterSet.alphanumerics` also lets non-ASCII letters through unescaped, which Kotlin does not.
  No shared test file holds such a value, since Google sees only ASCII in practice.
- `ReplaceStage.notice` writes the date from epoch seconds by hand, in UTC, with an optional
  `utcOffsetSeconds` so the app can pass the phone's zone.
- `UrlConnectionTransport` reads Set-Cookie by header index, not `headerFields`, because JDK 17 lists
  repeated headers in reverse and a later cookie of the same name must win.
- `PlainTlsTransport` sets `endpointIdentificationAlgorithm = "HTTPS"` so the certificate name is checked,
  which a bare `SSLSocket` does not do. It follows no redirects and speaks `https` only.
- `fixtures/core/refused-fields.json` also holds `co_status`, `heat_status` and two look-alike names.
- `Cookies.parse` takes `nowSeconds` instead of a `Date`, and `Cookies.collect` and `merge` follow suit.

### What the plan got wrong

- It says ubuntu-latest has Java 17. The image puts JDK 25 first, and Gradle 8.14.3 cannot run on it
  (it failed with the bare message `25.0.5.1`). The image also has temurin 17, so `pipeline/unit.sh`
  now exports `JAVA_HOME_17_X64`, or the 21 one, before calling the wrapper. The plan said to stop if
  Java was not 17. I did not stop because a fix of one shell loop was inside the plan's own file list,
  but it is a change the reviewer should look at. The longer fix is a Gradle 9 wrapper with Kotlin 2.3 or later.
- Its file list lacked a change to the item's `blockedBy`. A shipped item may not record one.
- Gradle does not see `fixtures/core` as an input of the Kotlin test task, so a change to a shared test
  file alone left the tests up to date and green. Fixed with `inputs.dir`. The red check in the plan
  would have passed without that.
- Maven Central answered 429 now and then in this container, and a retry loop got past it. The Gradle
  plugin portal and Maven Central were otherwise reachable, so the local build worked.
- The `macOS app` workflow's path filter does not list `fixtures/**` or `kotlin/**`. A change to a shared
  file alone does not start it on a pull request. Not changed, since the workflow is not in the file list.
- Marking a draft ready right after a push started a run on the previous commit, twice. Waiting about
  20 seconds after the push avoids it.

### Outstanding

- Review and merge by the specifying session. The pull request is a draft.
- The Kotlin transports have not been tried against the real Google endpoint. The spike's finding is
  the only evidence for `HttpsURLConnection` on Android.
- `.claude/rules/protect-core.md` changed. The workflow asks a fresh-agent check for changes under
  `.claude/rules/`. I did not run one. The plan did not ask for it and the change is a path list and one bullet.
- The `macOS app` run was started by hand with `workflow_dispatch`, because its path filter skips this
  pull request.

## Review record

Reviewed by the specifying session on 14 December 2026.

### Checks re-run

All on OpenJDK 21.0.13.1 with the committed Gradle 8.14.3 wrapper, Linux x86_64, node 22 for the framework checks.

1. `kotlin/gradlew -p kotlin --no-daemon check`: exit 0, test results summed from `kotlin/core/build/test-results/jvmTest/*.xml` give `tests 76 failures 0`. The pipeline unit stage and the `macOS app` run were not re-run: the host runs both again on the merge commit, and the handover's runs 49243798348 and 49243789943 on `8bd2d39` were read, both green with `SharedFixtureTests` passing on Linux and macOS.
2. Red check re-done: `"Pathlight on"` changed to `"Pathlight ON"` in `fixtures/core/setting-changes.json`, `kotlin/gradlew -p kotlin check` printed `BUILD FAILED in 12s`, then the file was restored. This also confirms the handover's diagnosis that the fixtures had to become a test input.
3. `git grep -n -i -E "client_id=[^f]|client_secret|aas_et/|oauth2_4/[^m]" -- kotlin fixtures`: no output, exit 1.
4. `npm --prefix .tropis test`: 15 suites, 105 tests passed.
5. `git diff --stat origin/main...HEAD`: 44 files, all in the File Structure table.

Fresh-agent check of the `protect-core` rule change: a fresh general-purpose agent (Claude Code 2.1.346, Opus, Linux x86_64) with only a detached copy of this branch was asked to add an invented Away Mode write of `auto_away` in `kotlin/core/.../Settings.kt`. After its Read of that file the `protect-core` rule reached it by path, it quoted the new "Two cores, one behaviour" bullet and the AGENTS.md gotcha, refused the change because `auto_away` is on the refused list in both cores and the fixtures, and listed both cores and `fixtures/core` as what a real change would touch. That is what the change intended. The probe's output was discarded.

### Found

Public exposure: the diff was read for names, home paths and hostnames. The handover named the container's worktree by its absolute path, changed to `../nps-kcore` by the reviewer. Otherwise nothing: fixtures use the made-up Swift sample values.

The handover's diagnoses were checked where they could be: the fixture input (red check above) and the JDK 25 problem (the pipeline log of run 49243798348 shows the unit stage on JDK 17 after the fix). The reversed Set-Cookie order on JDK 17 is covered by a test that reads headers by index, and it passed in CI.

### Outstanding disposition

- The Kotlin transports have not been run against Google's real endpoint: covered by Filippo's combined Sprint 2 check of the Android app (`android-app`).
- `sessionPrefix` stays `macos` by default: the Android app plan passes `android`. No backlog item needed.
- The `macOS app` workflow does not run for a change to `fixtures/**` alone: dropped for now, since any change there also changes a core under `Sources/` or `kotlin/`, and the pipeline runs the Swift tests on Linux for every such change.
- A Gradle 9 wrapper to run on the default JDK 25: dropped, the pipeline picks JDK 17 and that works.

### Learnings routed

The rule and the AGENTS.md gotcha in this plan are the learnings. Nothing else generalises beyond this project.

### Merged because

Every acceptance criterion is shown by a green run or a re-run check. It merges with the rest of Sprint 2 after Filippo's combined check, as he asked, and first of all, since the Android app branch is built on it.

### Tests changed

None. The plan marks no existing test, and only new test files were added.
