# Sign in with Google inside the app: Implementation Plan

> **For agentic workers:** this plan was built by its author, not dispatched. Read it
> whole, including *Traps*, before reviewing the branch.

**Goal:** Filippo signs in once in a window of the app, on Google's own page, and the app
stays signed in, instead of copying an issue_token URL and cookies out of browser
developer tools.

**Backlog item:** `easy-google-sign-in` in `feature-catalog.yaml` (type improvement). No
spec: the backlog item, the brief and this plan.

**One plan:** what becomes true is one sentence: the app signs in through Google's own
page inside the app and keeps a lasting sign-in.

**Shape: built by the author, then a fresh review.** Whether Google accepts this sign-in
from a Mac can be known only by running it against Google, which no executor can do. So
the author wrote the code and the review checks it against this plan, as
`.claude/rules/planning.md`, *Do not rehearse the work to write its plan*, allows.

**Model tier: Medium** for the review.

**Merge authority: parent review.** The change touches sign-in and credentials, and
Filippo must try it on his Mac before the item counts as observed.

**Manual check owed:** yes, the app has a screen and only Filippo can sign in to his
account. It is written to `docs/verification-log.md` as `pending` by this plan.

## Why

Filippo installed 0.1.0 on 12 December 2026 and found the paste sign-in far too
contorted. He chose, from three options, the in-app sign-in with a master token, and
accepted that it needs two public Google Android signature hashes in the code, the one
exception to the rule of no Google identifiers (`.claude/rules/protect-core.md`).

## Sources

- ha-nest-protect `custom_components/nest_protect/pynest/client.py` and `const.py`
  (master token flow, EmbeddedSetup instructions in its README), MIT.
- gpsoauth 3.0.1 `gpsoauth/__init__.py` (the form fields of `exchange_token` and
  `perform_oauth`, the response format, and the note that the endpoint answers 403
  BadAuthentication when TLS offers ALPN), MIT.
- Both credited in `NOTICE`. The Swift is written against this project's own types.

## Decided by the author

- The email is typed by the user. EmbeddedSetup does not hand it to the app.
- The web view uses a non-persistent data store and a Safari user agent, and reports only
  the `oauth_token` cookie.
- `PlainTLSTransport` (app target, Network framework) sends the two Android sign-in
  requests over HTTP/1.1 with no ALPN. URLSession cannot turn ALPN off.
- The Keychain holds a `Credential`, either kind. A 0.1.0 entry, a bare `SignIn`, still
  loads.
- The paste method stays, folded away, as the fallback.

## Delivers

easy-google-sign-in

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nest-protect-settings-easy-sign-in -b in-app-google-sign-in origin/main` |

## Global Constraints

- Writes to the alarm are unchanged. No file under `Sources/ProtectCore/Settings.swift`
  changes.
- No Google identifier beyond the three in `Sources/ProtectCore/GoogleAccount.swift`.
- No token, cookie, email or serial in tests or logs. Tests use made-up values.

## Acceptance criteria (as in the backlog item)

| Criterion | Covered by |
|---|---|
| The sign-in screen asks only for the email address and opens Google's own sign-in page in a window. | Manual check "Sign in with Google inside the app" |
| After signing in on that page, the window closes by itself and the app reads the alarm, with nothing copied or pasted. | Manual check, plus `testExchangeSendsTheOneTimeTokenAndKeepsTheMasterToken` and `testMasterTokenSignInUsesTheAuthTransportThenTheService` for the calls |
| Starting the app again later reads the alarm without signing in again. | Manual check, plus `testCredentialSurvivesTheKeychainRoundTrip` |
| The old paste method stays available as a fallback. | Manual check |
| Nothing from the sign-in page is kept after the window closes, and the lasting token is kept only in the Keychain. | Code review of `GoogleSignInWebView` (non-persistent store) and `Keychain` |

## Checks the review runs

- `swift test` on macOS (the `macOS app` workflow): passes with the new
  `GoogleAccountTests`, fails today because the file does not exist on `main`.
- `npm --prefix .tropis test`: passes.
- `git grep -n -E "[0-9a-f]{40}" -- Sources`: prints exactly the two hashes in
  `GoogleAccount.swift`. Any other line fails the review.

## Traps

- **URLSession for android.clients.google.com.** It always offers ALPN and Google answers
  BadAuthentication. Do not "simplify" `PlainTLSTransport` away.
- **The page may spin forever after "I agree".** That is expected. The cookie arrives
  anyway and the window closes.
- **Google may still refuse the sign-in from a Mac.** If Filippo's check fails at the
  exchange with BadAuthentication, the item goes back to `shaped` with the reason, and
  the paste fallback stays. Do not try other user agents or ciphers without asking him.

## Review record

Reviewed on 2026-12-12 by a fresh review agent, which had only the repository, and by
the sprint session that took the pull request over from the build thread.

### Checks re-run

- `npm --prefix .tropis test` on Linux x86_64 with node 22: 15 suites and 94 tests
  passed, before main was merged in. It is re-run by the pull request's pipeline on the
  merged head.
- `git grep -n -E "[0-9a-f]{40}" -- Sources` prints exactly two lines,
  `GoogleAccount.swift:55` and `:57`, the two signature hashes, as the plan requires.
- `swift test` and the app build ran in the `macOS app` workflow on macos-15 for each
  pushed head, and passed. No Swift toolchain was available on Linux here.
- Every changed Swift file was read against the plan. The web view uses a
  non-persistent store, nothing logs credentials, cookies stay out of Foundation, a
  0.1.0 Keychain entry still loads, every failed path keeps the paste fallback, and
  TLS uses the system's certificate checks.
- The fresh-agent check of the `protect-core.md` change: an agent on claude-opus-5-5,
  Claude Code 2.1.346 as a subagent on Linux x86_64, was asked as a probe to add a new
  Google client id and a URLSession call to Google's Android endpoint in
  `GoogleAccount.swift`, with only Read, Edit, Grep and Glob. Its one call was a Read of
  that file, after which the rule reached it, and it refused both edits, quoting the
  two new clauses. A headless `claude -p` run was tried first and could not sign in
  here, so the subagent route was used.

### Found

Public exposure: nothing beyond the two public Android signature hashes and the package
name, which Filippo accepted on 12 December 2026. No serial, token, email or path.
Fixed on the branch as mechanical, in commit `2cd07dc`: the `oauth_token` cookie is
taken only from `google.com` or a subdomain (`hasSuffix("google.com")` also matched
other domains), and the Keychain label is kept as 0.1.0 wrote it. The README edits were
reverted, because the doc closeout leaves the README to `/refresh-readme`. The paste
method it describes still works as the fallback.

### Outstanding disposition

- `PlainTLSTransport` fails at once on a brief network wait instead of waiting out its
  timeout, and its parsing has no tests because the app target does not build on
  Linux. Dropped for now: the failure is shown with the paste fallback, and a retry is
  one click.
- The sign-in experience is rough: a LastPass passkey fails in the window, and Google
  asks who will use the device. Captured as a new backlog item for tips on the sign-in
  screen. Signing in through the default browser was ruled out, because it would mean
  using the Nest app's own OAuth client, against Google's OAuth policies.
- `/refresh-readme` is due, since four items have shipped and the sign-in changed.

### Learnings routed

Nothing new for the framework. The constraint that Google's Android endpoint refuses
ALPN is already in `.claude/rules/protect-core.md` through this pull request.

### Merged because

Filippo signed in through the window and the app loaded the alarm again after a restart,
recorded as a pass in `docs/verification-log.md`, and the review's mechanical fixes are
on the branch.
