# Can Protect sign in on an Android phone: Spike Plan

> **For agentic workers:** this is a spike. Its deliverable is a findings document with
> a go or no-go, backed by runs anyone can open. The probe code is throwaway and never
> reaches `main`. If a step cannot work as written, say so in the handover report.

**Goal:** a findings document that says, from probes run on GitHub's runners and an
Android emulator, whether the Mac app's sign-in can work unchanged in an Android app:
Google's sign-in page in a WebView, the one-time cookie read back, and the swap for a
master token over TLS without ALPN.

**Backlog item:** `android-sign-in-spike` (spike).

**Model tier: Medium.** The probes are specified by what they must show, not verbatim,
because their output is the unknown.

**Merge authority: parent review.** The specifying session reviews the findings and
lands them through the paperwork queue.

**Manual check owed:** none in this plan. The one step only a person can do, signing in
with a real Google account on a real phone, is folded into Filippo's combined Sprint 2
check of the Android app. This plan must not ask for it.

## Why

Filippo wants Protect on his Android phone as an APK
(`docs/superpowers/specs/2026-12-13-more-platforms.md`). The Mac app signs in like this
(`Sources/ProtectCore/GoogleAccount.swift`, `Sources/ProtectSettings/GoogleSignInView.swift`):

1. A web view opens `https://accounts.google.com/EmbeddedSetup`, the page Android shows
   when a Google account is added. Signing in there leaves a one-time `oauth_token`
   cookie on accounts.google.com.
2. The app reads that cookie and posts it, with the form in
   `GoogleAccount.exchangeForm`, to `https://android.clients.google.com/auth`, which
   answers with a lasting master token.
3. That endpoint refuses TLS that offers ALPN, so the Mac app opens its own HTTP/1.1
   connection without ALPN (`PlainTLSTransport`), as `.claude/rules/protect-core.md`
   says.

Each step has an Android question. The spec names TLS without ALPN as the riskiest part
of any port. This container cannot reach Google's hosts (the session proxy refuses
android.clients.google.com, checked 13 December 2026), so every probe runs on GitHub
Actions.

## Questions the findings must answer

1. **TLS without ALPN, JVM.** Does a plain `javax.net.ssl.SSLSocket` on the runner's JDK,
   with no application protocols set, reach `android.clients.google.com:443` and get an
   answer from Google at the application level, such as `Error=BadAuthentication`, for
   a form carrying a made-up token? And what does the same request get when ALPN offers
   `h2` and `http/1.1`?
2. **TLS without ALPN, Android.** The same two requests from inside an Android app on an
   emulator (API 34, Google APIs image), through the platform's `SSLSocketFactory`
   (Conscrypt), and through `HttpsURLConnection` as a third case. Which of the three
   get an application-level answer?
3. **The sign-in page in a WebView.** In an Android `WebView` on that emulator, does
   `EmbeddedSetup` load and show an email field, or does Google show a page that refuses
   the browser (for example a "This browser or app may not be secure" message)? Record
   the page title, whether an `input[type=email]` exists, and the visible headline. Try
   the WebView's own user agent first, then the same user agent with the `; wv` marker
   removed, and record both.
4. **The cookie can be read back.** After the page has loaded, does
   `CookieManager.getInstance().getCookie("https://accounts.google.com")` return
   cookies, including ones Google marks HttpOnly? Record only the cookie **names**,
   never a value. `oauth_token` itself only appears after a real sign-in, so this
   answers only whether HttpOnly cookies of that host are readable.

## Sources

None copied. The form fields are the ones already in `GoogleAccount.exchangeForm`
(credited to gpsoauth and ha-nest-protect in `NOTICE`). Android behaviour is checked
against developer.android.com and stated with the page and date read.

## Delivers

android-sign-in-spike

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-spike -b plan/android-sign-in-spike origin/main` |

The specifying session has already created this worktree. Work in `../nps-spike`. The
probe goes on a second branch, `spike/android-sign-in-probe`, made from `origin/main` in
its own worktree `../nps-probe`, pushed, and never merged.

## Global Constraints

- **Made-up values only.** The probe form uses `probe@example.com`, a token such as
  `oauth2_4/madeup`, and a random android id. No real account, password, cookie or
  token, ever. Logs and the findings name cookies by name only.
- **No Google identifiers beyond the agreed ones.** The probes may use the two public
  signature hashes and the package name already in `GoogleAccount.swift`, and nothing
  else: no client ids, no secrets (`.claude/rules/protect-core.md`).
- **Nothing touches the alarm.** No request goes to home.nest.com or the Nest auth proxy.
- **The probe branch never merges.** Its workflow runs on push to that branch only:
  `on: push: branches: [spike/android-sign-in-probe]`.
- **Plain words, no em dashes, no semicolons** in the findings document.

## Traps

- **The repository's own pipeline also runs on the probe branch push.** Its result does
  not matter to the spike. Read only the probe workflow's runs.
- **The emulator needs KVM on the runner.** On `ubuntu-latest`, enable it with the udev
  rule that `reactivecircus/android-emulator-runner`'s README gives, before that action.
- **A runner's address is a data centre, not a phone on a home line.** Google may treat
  it differently. Say so in the findings where it could change an answer.
- **A probe that fails to run is not a no-go.** A build error, a timeout or a missing
  emulator image says nothing about Google. Fix the probe and run it again. Stop after
  five failed runs of the same probe and report what blocks it.

## File Structure

| File | Change |
|---|---|
| `docs/superpowers/specs/2026-12-13-android-sign-in-spike.md` | new: the findings, with a go or no-go |
| `docs/superpowers/plans/2026-12-13-android-sign-in-spike.md` | this plan, its handover report |
| `feature-catalog.yaml` | the item moves to shipped (Task 4) |
| `docs/backlog-board/BOARD.md` | rebuilt by the board hook on commit |

Nothing else changes on `plan/android-sign-in-spike`. The probe code lives only on
`spike/android-sign-in-probe`.

## Task 1: the JVM probe

On `spike/android-sign-in-probe`, add `probe/AlpnProbe.java`, a single-file Java
program run with `java probe/AlpnProbe.java`. It sends the same form twice over a raw
`SSLSocket` to `android.clients.google.com:443` with SNI set, a hand-written HTTP/1.1
`POST /auth` with `Content-Type: application/x-www-form-urlencoded`,
`Connection: close` and the body built from the field names in
`GoogleAccount.exchangeForm` with made-up values. The first time with no application
protocols. The second time with `SSLParameters.setApplicationProtocols` set to `h2`
and `http/1.1`. For each it prints the negotiated protocol, the status line and the
first 200 characters of the body, or the exception class and message.

Add `.github/workflows/android-spike.yml` with a `jvm` job on `ubuntu-latest` running
`actions/setup-java` (Temurin 17) and the probe.

## Task 2: the Android probe

On the same branch, add a minimal Android app module under `probe/android/` (Gradle
wrapper, Kotlin, `minSdk 26`, `targetSdk 34`) with one instrumented test class. The
test:

1. Repeats Task 1's two requests from the app process through
   `SSLSocketFactory.getDefault()`, then one more through `HttpsURLConnection` to the
   same URL, and logs each outcome as Task 1 prints it.
2. Opens a `WebView` with JavaScript on, loads `GoogleAccount.embeddedSetupURL`'s
   address, waits up to 30 seconds for the page to finish, and logs the title, whether
   `document.querySelector('input[type=email]')` exists, and the text of the first
   `h1`. Then the same with `; wv` removed from the user agent.
3. Logs the cookie **names** `CookieManager.getCookie` returns for
   `https://accounts.google.com`.

Each logged line starts with `PROBE ` so the run log can be searched. The test passes
whatever Google answers: it records, it does not assert. Add an `android` job to the
workflow that runs it with `reactivecircus/android-emulator-runner@v2`, API 34,
`target: google_apis`, `arch: x86_64`, and uploads nothing.

Push and read both jobs' logs with
`gh api repos/fcapurso/nest-protect-settings/actions/runs?branch=spike/android-sign-in-probe&per_page=5`
and `gh api repos/fcapurso/nest-protect-settings/actions/jobs/<job id>/logs`.

## Task 3: the findings

Write `docs/superpowers/specs/2026-12-13-android-sign-in-spike.md` on
`plan/android-sign-in-spike` with these headings:

- **Answer**: go, go with conditions, or no-go, in two or three sentences.
- **What was run**: the run URLs of the probe workflow, the probe branch's commit, and
  for each job the runner image, the JDK or emulator image, as the log names them.
- **Findings**: one short section per question above, quoting the `PROBE` lines that
  answer it.
- **What the Android app must do**: the transport to use for the token swap, the
  WebView settings and user agent, and how to read the cookie, as decisions the
  `android-app` and `shared-kotlin-core` plans can copy.
- **What is still unproven**: at least the real sign-in on a real phone, which only
  Filippo can do, and which his combined Sprint 2 check covers.

Go means questions 1 or 2 found a way to get an application-level answer from the
endpoint on Android, and question 3 showed an email field in at least one user agent.
No-go means no transport on Android reached the endpoint, or every WebView variant was
refused.

## Task 4: ship the spike

Whatever the answer, a findings document answers the spike. In `feature-catalog.yaml`, set
`android-sign-in-spike` to `status: shipped`. A spike has no modules, so leave
`modules: []`.

## Checks

Run each after the handover report's own commit and paste the command and its output:

1. `git diff --stat origin/main...HEAD` on `plan/android-sign-in-spike` lists only
   files in the File Structure table.
2. `grep -c "PROBE " ` over the saved Android job log is at least 5. A run whose test
   never started prints 0.
3. `git grep -n -i -E "oauth_token=|EncryptedPasswd|Token=aas_" -- docs/` prints
   nothing, so no token value reached a document.
4. `npm --prefix .tropis test` passes, except, until review, the review-record guard for
   this plan.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, commit it on
`plan/android-sign-in-spike`, and push that branch. Do not open a pull request, do not
merge, and do not delete the probe branch.
