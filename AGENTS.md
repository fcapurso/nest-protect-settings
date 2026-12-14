@.claude/framework/workflow.md

**If the development workflow is not already in your context, read
`.claude/framework/workflow.md` now.** Claude Code expands the import above; Cursor
receives the workflow as an always-applied rule the framework generates. A tool that does
neither reads this file as plain text and would otherwise get every area rule and none of
the process — no preflight, no branching rule, no merge sequence, no documentation
closeout.

# Settings for Nest Protect: project config

An unofficial macOS app that reads and changes the settings of one Nest Protect smoke and CO alarm through the undocumented API the retired Nest app used. It is a Swift package: `ProtectCore` (Foundation only, builds on Linux) signs in, reads records and sends MERGE writes, and `ProtectSettings` (SwiftUI, macOS 14+, Apple silicon) is the app with Keychain storage. The only outside services are Google sign-in, Google's Nest auth proxy and home.nest.com with its transport host.

## Gotchas

- **The app target does not exist on Linux.** `Package.swift` adds `ProtectSettings` only under `#if os(macOS)`, so `swift test` in the unit stage proves the core and nothing else. The app compiles only in `.github/workflows/macos-app.yml` or on a Mac.
- **Foundation must never handle the Google cookies.** URLSession would keep its own cookie store and join repeated Set-Cookie headers with commas, which hides Google's rotations and deletions. `URLSessionTransport` turns cookie storage off and the client sends and merges the cookie string by hand.
- **The repository is public and the alarm is real.** Never commit serials, MAC or IP addresses, structure or user ids, tokens, cookies or captures. Tests use made-up values. Never test a write against the real alarm without Filippo at home to check it with a Sound Check.
- **There are two cores.** kotlin/ holds a Kotlin port of ProtectCore for Android. Both read fixtures/core, so a change to either core's writes, reads or sign-in fails the other's tests until both agree. kotlin/gradlew -p kotlin check runs the Kotlin tests.
- **The Android app builds only in CI.** android/ is a separate Gradle build on the Kotlin core. dl.google.com is not reachable from a cloud session, so `.github/workflows/android-app.yml` is its only build.
- Expected to grow after the first test against the real alarm.

## Setting up a working copy

Run `npm --prefix .tropis ci` after cloning. The framework is committed in this
repository: rules, commands and hook wiring in `.claude/`, its code in `.tropis/`.
So a clone is a working copy, and there is no second repository to fetch.

## Key constants

| Constant | Value |
|---|---|
| Keychain service and account | `nest-protect-settings`, `google-sign-in` |
| Bundle id | `io.github.fcapurso.nest-protect-settings` |
| Record holding the alarm | `topaz.<serial>`, rooms in `where.<structure id>` |

## Load on demand

Do not read these at session start. Read the one that matches the work:

| File | When |
|---|---|
| `docs/project-brief.md` | Before adding a feature. Says what is out of scope and why. |
| `.claude/framework/DECISIONS.md` | Before changing how the framework works. |
| `.claude/framework/doc-architecture.md` | Before adding a document, or describing current state in prose. |
| `NOTICE` | Before porting more from ha-nest-protect. Its MIT notice must stay. |
| `.github/workflows/promote.yml` | Before changing how a release is tagged, built or published. |

Area rules under `.claude/rules/` reach you without asking, when you first touch a file
in their area: Claude Code loads the rule whose `paths:` header covers the file. Cursor
attaches the generated `.cursor/rules/*.mdc` copy when the agent reads a file in its
area, and nothing before a read, so **in Cursor, read the area's rule yourself
before creating or changing a file you have not read.** In either tool, if you are about
to change code in an area and have not seen its rule, read it.

## Commands

```bash
swift test                    # core tests, macOS or Linux, no network
scripts/build-app.sh          # macOS only, writes build/Protect.app
scripts/make-dmg.sh           # macOS only, after build-app.sh, writes the release disk image
/release                      # drafts the notes, then prints the promote trigger. Never run the trigger yourself
npm --prefix .tropis test     # framework checks
kotlin/gradlew -p android testDebugUnitTest assembleDebug   # Android app, needs dl.google.com
```

## Commit scopes

`core` (Sources/ProtectCore), `app` (Sources/ProtectSettings, scripts), `tests`, `ci` (pipeline, workflows), `android` (android/), `docs`, `framework` (.claude, .tropis). Pull requests are squash-merged, so the squash message is the one that counts.

## Writing style

Documents use plain words, keep the reasoning inside the sentence, and use no em dashes and no semicolons.

## Comment philosophy

Comment API contracts, non-obvious platform behaviour, invariants, and usage of
shared utilities. Do not narrate. A comment that restates the identifier is noise.
