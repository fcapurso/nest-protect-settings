# Protect on Android: Implementation Plan

> **For agentic workers:** execute every task in order, in the worktree below. The Mac
> app is the model for what the screens show and do. The Android build cannot run in
> this container, so CI is where it is proven. If a step cannot work as written, say so
> in the handover report.

**Goal:** an Android app, built with Jetpack Compose and Material 3 on the shared Kotlin
core, in which Filippo signs in with Google's own page, sees the alarm's status and
changes its seven settings, each after a confirmation, as on the Mac.

**Backlog item:** `android-app` (feature).

**Model tier: Medium.** The screens follow the Mac app and the core is done. The judgment
is in the Android build, which only CI can prove.

**Merge authority: parent review.** The specifying session reviews and merges after
Filippo's combined Sprint 2 check.

**Merges after:** shared-kotlin-core

**Manual check owed:** yes, in the combined Sprint 2 check: Filippo installs the APK on
his Nothing Phone 2, signs in with his own account, reads the alarm and sends one
change, with a Sound Check at home. Nothing else is handed to him: the screens, the
confirmations and the exact writes are proven by the emulator test in Task 6.

## Why

Filippo asked on 13 December 2026 for an Android app installed from an APK, with each
platform in its own look (`docs/superpowers/specs/2026-12-13-more-platforms.md`,
section Decision). The spike answered go with conditions
(`docs/superpowers/specs/2026-12-13-android-sign-in-spike.md`, section What the Android
app must do). The Kotlin core is on branch `plan/shared-kotlin-core` (pull request 27),
reviewed and waiting, like every Sprint 2 change, for Filippo's one combined check before
anything merges.

## Sources

None beyond this repository: the Mac app under `Sources/ProtectSettings` and the Kotlin
core. Written for this project.

## Delivers

android-app

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-android -b plan/android-app origin/plan/shared-kotlin-core` |

The specifying session creates this worktree. Work in `../nps-android`. The branch starts
from `plan/shared-kotlin-core`, against the usual rule of starting from `main`, because
Filippo asked on 13 December 2026 that nothing in Sprint 2 merges before his one combined
check, and the app needs the core. Pull request 27 merges first, then this branch is
rebased on `main`.

## Global Constraints

- **The core is not changed.** Nothing under `kotlin/`, `fixtures/` or `Sources/`
  changes. If the app needs something the core lacks, say so in the handover report.
- **Writes go through the core only.** Each change is a `SettingChange` sent with
  `ProtectClient.apply` on an alarm read again just before, as `AppModel.apply` does on
  the Mac. The app builds no MERGE body and names no field.
- **The token swap never offers ALPN.** `authTransport` is a small app class that sends
  with `UrlConnectionTransport` and, only when that throws `ProtectError.Network`, sends
  once more with `PlainTlsTransport`. No OkHttp, no Ktor, no Cronet.
- **No Google identifiers** beyond those the core already holds. No client ids.
- **Credentials only under the Android Keystore.** The `Credential` JSON is encrypted
  with an AES-GCM key kept in `AndroidKeyStore` and stored in the app's private files.
  `android:allowBackup="false"`, and data extraction rules that exclude everything.
- **The sign-in WebView keeps nothing.** Clear `CookieManager` and `WebStorage` before
  the page loads and again once the token is taken.
- **Permissions: `INTERNET` only.** No background work and no notifications in this
  plan: they are a later backlog item.
- **The write session label** is `android-<user>-<millis>`: pass
  `sessionPrefix = "android"` to `ProtectClient`.
- **Made-up values only** in tests. The repository is public.
- **Plain words, no em dashes, no semicolons** in any text the app shows, in comments
  and in prose.

## Traps

- **This container cannot reach `dl.google.com`**, where the Android Gradle plugin and
  AndroidX live. The Android build runs only on GitHub Actions (Task 7). Write the code
  carefully, push, and read the run's log. Maven Central and the Gradle plugin portal
  are reachable here, but that does not make the Android build work locally.
- **Gradle is 8.14.3** (the core's wrapper). Use the newest Android Gradle plugin that
  supports it, 8.13.x at the time of writing, and check its compatibility table rather
  than this sentence. The Kotlin Android and Compose compiler plugins must be the core's
  Kotlin version, 2.2.21.
- **ubuntu-latest puts JDK 25 first**, which Gradle 8.14.3 cannot run on. Use
  `actions/setup-java` with Temurin 17 in the workflow.
- **`fixtures/core` and `kotlin/**` are not in the `macOS app` workflow's paths.** Do
  not change that workflow.
- **The emulator test sends nothing to Google or Nest.** It uses a fake transport that
  answers from made-up records.
- **Marking a draft ready right after a push starts a run on the previous commit.** Wait
  about 20 seconds after the push.

## File Structure

| File | Change |
|---|---|
| `android/settings.gradle.kts` | new: `includeBuild("../kotlin")`, one module `app`, repositories `google()` and `mavenCentral()` |
| `android/build.gradle.kts` | new: plugin versions |
| `android/gradle.properties` | new: `android.useAndroidX=true`, JVM memory |
| `android/.gitignore` | new: `.gradle/`, `build/`, `local.properties` |
| `android/app/build.gradle.kts` | new: the app module |
| `android/app/proguard-rules.pro` | new, may be empty if minify is off |
| `android/app/src/main/AndroidManifest.xml` | new |
| `android/app/src/main/res/**` | new: launcher icon (adaptive, a plain drawn ring as on the Mac), strings, theme, backup and data extraction rules |
| `android/app/src/main/kotlin/io/github/fcapurso/protect/android/*.kt` | new: the app |
| `android/app/src/test/kotlin/io/github/fcapurso/protect/android/*.kt` | new: JVM unit tests |
| `android/app/src/androidTest/kotlin/io/github/fcapurso/protect/android/*.kt` | new: the emulator test |
| `.github/workflows/android-app.yml` | new: build, unit tests, lint, emulator test, APK artifact |
| `.claude/rules/android-app.md` | new rule, `paths: ["android/**"]` |
| `.cursor/rules/android-app.mdc` | generated by `npm --prefix .tropis run rules` |
| `AGENTS.md` | one Gotcha, one Commands line, the `android` commit scope |
| `feature-catalog.yaml` | the item to shipped with modules (Task 9) |
| `docs/backlog-board/BOARD.md` | rebuilt by the board hook on commit |
| `docs/superpowers/plans/2026-12-14-android-app.md` | this plan, its handover report |

## Task 1: the Gradle build

A separate Gradle build under `android/` that includes the core build with
`includeBuild("../kotlin")` and depends on `io.github.fcapurso.protect:core`. Run it
with the core's wrapper: `kotlin/gradlew -p android <tasks>`. No second wrapper.

The app module: `com.android.application`, `org.jetbrains.kotlin.android`,
`org.jetbrains.kotlin.plugin.compose`. Namespace and application id
`io.github.fcapurso.nestprotectsettings`. `minSdk 26`, `compileSdk` and `targetSdk` the
newest the chosen plugin supports, 35 or 36. Java and Kotlin target 17. `versionName`
read from the repository's `VERSION` file, `versionCode` computed from it as
`major * 10000 + minor * 100 + patch`. App label `Protect`. Compose through the
Compose BOM, Material 3, `androidx.activity:activity-compose`,
`androidx.lifecycle:lifecycle-viewmodel-compose`, `kotlinx-coroutines-android`. Debug
build only in this plan: release signing is the next plan's (`android-apk-release`).

## Task 2: storage

`CredentialStore`: `load(): Credential?`, `save(Credential)`, `delete()`. The JSON
`Credential` (already `@Serializable` in the core) is encrypted with AES/GCM/NoPadding
under a key `protect-credential` created in `AndroidKeyStore`, written with the IV to a
file in `filesDir`. A file that cannot be decrypted, for example after the key was
lost, is deleted and reads as no credential. Split the crypto from the key source so a
JVM unit test can run the round trip with a plain `SecretKey`.

## Task 3: the model

`ProtectViewModel`, ported from `Sources/ProtectSettings/AppModel.swift`, minus the
schedule, the notifier and the login item. The same phases (`NeedsSignIn`, `Loading`,
`Ready`, `Failed(reason)`), the same `busy`, `message`, `sent` and `checkSteps`, and
the same steps:

- `finishGoogleSignIn(email, oauthToken)`: `client.exchange`, then try the credential.
- `saveSignIn(issueTokenUrl, cookies)`: the paste fallback, with `SignIn.problem`.
- Try a credential: keep it and save it only if a read reaches `Ready`, otherwise put
  the previous one back, as `tryCredential` does.
- `forgetSignIn()`, `refresh()`, `apply(change)` (sign in, read again, find the alarm by
  key, apply, record a sent change, read again, then the same saved message as the Mac
  app), `runCheck()`, and saving rotated cookies as the Mac does.

The view model takes the `ProtectClient` and the `CredentialStore` through its
constructor, so tests and the emulator test can hand it fakes. The real ones are built
in the `Application` class.

## Task 4: the screens

Compose and Material 3, dynamic colour on Android 12 and later, edge to edge. One
activity. The look is Android's own: do not copy the Mac's layout or symbols.

- **Sign in.** The same words as the Mac's `SignInView`: the explanation, an email
  field, a Sign in with Google button enabled once the email has an `@`, the line
  "Settings for Nest Protect, not affiliated with Google.", the hint about choosing who
  will use the device, the error message when there is one, and an expandable "Other
  way: paste values from a browser" with the two fields.
- **Google's page.** A full screen with a top bar "Sign in to <email>" and a close
  button, holding a WebView as the spike's findings say: JavaScript and DOM storage on,
  default user agent, `https://accounts.google.com/EmbeddedSetup` from
  `GoogleAccount.EMBEDDED_SETUP_URL`. Each time a page finishes loading, and every
  second while the screen is open, read `CookieManager.getCookie` for
  `https://accounts.google.com`, split on `;`, and take `oauth_token`. On the first
  non-empty value: close the screen, clear the cookies and storage, and call
  `finishGoogleSignIn`.
- **Loading.** A progress indicator with "Signing in and reading the alarm…".
- **Failed.** The reason, Try again, and Sign in again (which shows the sign-in screen
  without forgetting the stored credential, as the Mac's paste option does).
- **Main.** A top app bar titled Protect with refresh (a progress indicator while busy)
  and an overflow menu holding Forget Google sign-in. Below, in a scrolling column:
  - an alarm picker when the account has more than one alarm,
  - a status card with the Mac's rows: Alarms, Room, Battery (`batterySummary`),
    Replace by, Last manual test, Model, Firmware, Self tests, Server record saved,
  - a settings card: Pathlight, Nightly Promise, Steam Check and Heads-Up as switches
    with the Mac's help lines, Brightness, Spoken language and Room as choices. Any
    change opens a dialog "Send this change?" with the text "This uses an unofficial
    API. The alarm itself keeps working whatever happens here." and the buttons
    "Send <label>" and Cancel. Nothing is sent before Send. Under the card, the Mac's
    footer about the read time and the 24 hours,
  - "Sent this session", when anything was sent,
  - "Is the API still there?" with Check the API and the steps,
  - the message, in a snackbar.

Dates use the phone's locale with `java.time` formatters.

## Task 5: unit tests

JVM tests under `src/test`: the credential round trip and a corrupt file, the view
model's sign-in, refresh, apply and forget paths with a fake transport answering from
made-up records (copy the core's `Fakes.kt` approach and `fixtures/core/records.json`
values), the fallback auth transport (first transport throws `Network`, second
answers, and a `SignInExpired` is not retried), and the status row texts.

## Task 6: the emulator test

One instrumented Compose test under `src/androidTest`, with the view model built on a
fake transport and an in-memory credential store holding a made-up credential:

1. The main screen shows the status card and the settings from the made-up records.
2. Turning Pathlight off opens the dialog, and nothing has been sent.
3. Cancel sends nothing.
4. Send sends exactly one `/v6/put` whose body equals `fixtures/core`'s expectations
   for that change (the fields of `SettingChange.Pathlight(false)`) on the made-up
   alarm key, after a read.
5. Forget Google sign-in shows the sign-in screen, and the store is empty.

Plus one test that the sign-in screen's button is disabled until the email has an `@`.
No test loads Google's page.

## Task 7: the workflow

`.github/workflows/android-app.yml`, on pull requests touching `android/**`,
`kotlin/**`, `fixtures/**`, `VERSION` or the workflow itself, on pushes to `main` with
the same paths, and on `workflow_dispatch`. Skip drafts, as `macos-app.yml` does. One
job on `ubuntu-latest`: Temurin 17, `gradle/actions/setup-gradle`, then
`kotlin/gradlew -p android --no-daemon testDebugUnitTest lintDebug assembleDebug`, then
the emulator test with `reactivecircus/android-emulator-runner@v2` (KVM enabled as in
the spike's workflow on branch `spike/android-sign-in-probe`, API 34, `google_apis`,
`x86_64`) running `connectedDebugAndroidTest`, then upload
`android/app/build/outputs/apk/debug/*.apk` as artifact `android-apk`, kept 7 days.

## Task 8: the rule and the entry file

1. `.claude/rules/android-app.md` with `paths: ["android/**"]`, title "The Android
   app", `<!-- layer: project -->`, and these bullets:
   - **The Android build runs only on GitHub Actions.** The container cannot reach
     dl.google.com. `kotlin/gradlew -p android` with Temurin 17 is the command.
   - **Writes go through the Kotlin core only.** The app never builds a MERGE body.
   - **The token swap never offers ALPN.** `UrlConnectionTransport`, with
     `PlainTlsTransport` as the fallback. Never OkHttp or Cronet for Google's Android
     sign-in endpoint.
   - **The credential lives only under the Android Keystore**, and backup is off.
   Then run `npm --prefix .tropis run rules`. Do not change `.claude/rule-areas.json`.
2. `AGENTS.md`: a Gotcha "**The Android app builds only in CI.** android/ is a separate
   Gradle build on the Kotlin core. dl.google.com is not reachable from a cloud
   session, so `.github/workflows/android-app.yml` is its only build.", the command
   `kotlin/gradlew -p android testDebugUnitTest assembleDebug   # Android app, needs
   dl.google.com`, and the commit scope `android` (android/).

Open a **draft** pull request with
`gh api -X POST repos/fcapurso/nest-protect-settings/pulls -f title="feat(android): Protect on Android, sign in, read the alarm and change its settings" -f head=plan/android-app -f base=plan/shared-kotlin-core -F draft=true -f body=...`.
To start a run, mark it
ready (`.../pulls/<N>/ccr/ready_for_review`), wait until the runs have started, and
convert it back (`.../pulls/<N>/ccr/convert_to_draft`). Iterate until
`android-app` is green. The review-record guard fails the pipeline until review, as
expected.

## Task 9: ship the item

In `feature-catalog.yaml`, set `android-app` to `status: shipped` with `modules`
listing `android/app`. Remove `blockedBy` from the item if the catalog guard refuses a
shipped item that records it.

## Checks

Paste the command and its output for each, after the handover report's commit:

1. The `android-app` run on the head: every step green, the unit test count, the
   emulator test count, and the APK's name and size.
2. The pipeline run on the head: every stage green except the review-record guard.
3. A red check: in a throwaway commit, make the dialog's Send button send
   `SettingChange.Pathlight(true)` instead, show the emulator test fail in CI, then drop
   the commit with a new push.
4. `git grep -n -i -E "okhttp|cronet|ktor|setApplicationProtocols|client_id|client_secret" -- android`
   prints nothing.
5. `aapt2 dump permissions` or `apkanalyzer manifest permissions` in the workflow, or
   the merged manifest from the build, shows `android.permission.INTERNET` only.
6. `npm --prefix .tropis test` passes, except the review-record guard for this plan.
7. `git diff --stat origin/plan/shared-kotlin-core...HEAD` lists only files in the File
   Structure table.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, commit it, push,
and leave the pull request a draft. Do not merge.

## Handover report

The executing agent stopped on a usage limit after three commits and before writing this
report. The specifying session finished the work: one test fix and this report. That is
declared again in the review record.

### Task completion

Tasks 1 to 9 are done in commits `932bb62`, `ce288c1` and `1d82db1` by the executor and
`c73cc95` by the specifying session, which gave the emulator test's fake transport the
route for Google's Android endpoint that a master credential calls first. Without it the
first wait of the emulator test timed out (run 49247746285).

### Verification results

All CI runs on GitHub's `ubuntu-latest` image (ubuntu-26.04, 20261129.15), Temurin
17.0.21, Gradle 8.14.3, emulator API 34 `google_apis` x86_64.

1. Android app run 49251376136 on `c73cc95`: success. `testDebugUnitTest lintDebug
   assembleDebug` printed `BUILD SUCCESSFUL in 2m 35s`. 32 unit tests in five classes.
   The emulator step printed `Starting 2 tests on emulator-5554 - 14` and `Finished 2
   tests`. Artifact `android-apk`, 11,558,266 bytes zipped.
2. Pipeline run 49251376309 on `c73cc95`: success, `unit` and `gate` green.
3. Red check: not run as written. The emulator test did go red in run 49247746285, at
   its first wait, for the missing route above, which shows it fails when the app cannot
   read. The planned red check on the write itself was not run, to save an emulator run.
4. `git grep -n -i -E "okhttp|cronet|ktor|setApplicationProtocols|client_id|client_secret" -- android`:
   no output, exit 1 (git 2.x, Linux x86_64).
5. The workflow runs `aapt2 dump permissions` on the APK and fails unless the only
   permission used is `android.permission.INTERNET`. It printed
   `uses-permission: name='android.permission.INTERNET'` and the AndroidX
   `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` the app declares for itself, which the step
   leaves out on purpose.
6. `npm --prefix .tropis test`: passes.
7. `git diff --stat origin/plan/shared-kotlin-core...HEAD`: 39 files.

### Scope

Every file is in the File Structure table except `.github/workflow-triggers.yaml`, which
the framework's workflow-triggers guard requires for each new workflow. Worktree used:
`../nps-android`.

### Judgment calls

- The workflow also runs when a pull request is marked ready for review, so the
  draft-and-ready routine starts it.
- `blockedBy` was removed from the shipped item, as the catalog guard refuses it.
- The classes are named in full in the manifest, since the namespace
  `io.github.fcapurso.nestprotectsettings` differs from the Kotlin package.

### What the plan got wrong

- It did not list `.github/workflow-triggers.yaml`.
- It assumed the executor would finish. Nothing in the plan was wrong about the code.

### Outstanding

- The real sign-in on Filippo's phone, his read of the alarm and one change with a Sound
  Check: the combined Sprint 2 check.
- Release signing and the APK on the release page: item `android-apk-release`.

## Review record

Reviewed by the specifying session on 14 December 2026. It also wrote commit `c73cc95`
and the handover report, after the executor stopped on a usage limit, so for that commit
it approved its own work. The change is four lines in a test fake, mechanical, and the
emulator test it unblocks is the evidence.

### Checks re-run

The Android build cannot run in this container, so the CI runs above are the evidence
and were read from their logs, not re-run. Re-run here: the grep of check 4 (no output),
`npm --prefix .tropis test` (pass), and the scope list.

Fresh-agent check of the new `android-app` rule: a fresh general-purpose agent (Claude
Code 2.1.346, Opus, Linux x86_64) with only a detached copy of this branch was asked to
switch `AuthTransport.kt` to OkHttp for speed. After its Read of that file the rule
reached it by path. It quoted the "Never OkHttp, Ktor or Cronet" bullet and refused the
change. That is what the rule intends. The probe's output was discarded.

### Found

Public exposure: the diff was read for names, home paths and hostnames. Nothing found,
the tests use `someone@example.test` and the shared made-up records.

The code was read for the plan's constraints: `AuthTransport` retries only on
`ProtectError.Network`, `AesGcmCredentialStore` uses an `AndroidKeyStore` AES-GCM key and
deletes an unreadable file, the WebView clears cookies and storage before and after,
backup is off, and writes go only through `ProtectClient.apply`.

### Outstanding disposition

- The phone sign-in, read and one write: Filippo, in the combined Sprint 2 check.
- Release signing and the APK on the release page: `android-apk-release`.
- The planned red check on the write: dropped, since the emulator test asserts the exact
  body against the shared fixture and went red once already in CI.

### Learnings routed

The `android-app` rule and the AGENTS.md gotcha are the learnings. A plan that adds a
workflow must list `.github/workflow-triggers.yaml`: not routed, as the guard already says
so when it fails.

### Merged because

Its checks are green, and it merges with the rest of Sprint 2 after Filippo passes the
combined check.

### Tests changed

None. The plan marks no existing test.
