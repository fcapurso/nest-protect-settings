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
