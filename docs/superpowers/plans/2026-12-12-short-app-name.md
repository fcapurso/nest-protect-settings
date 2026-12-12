# Call the app Protect: Implementation Plan

> **For agentic workers:** execute every task in order, in the worktree below. Do not
> decide anything the plan does not say. If a step cannot work as written, stop and say
> so in the handover report.

**Goal:** the Dock, the menu bar, the window and the disk image name the app Protect,
while the sign-in screen and the About box still say "Settings for Nest Protect, not
affiliated with Google".

**Backlog item:** `short-app-name` (type improvement).

**Merges after:** nest-like-colours

**Model tier: Small.** Every edit is given verbatim.

**Merge authority: parent review.** The sprint session reviews and merges after Filippo
looks at the Dock and the About box.

**Manual check owed:** yes, written to `docs/verification-log.md` as `pending` by the
specifying session.

## Why

Filippo picked the short name Protect on 12 December 2026, with the line "Settings for
Nest Protect, not affiliated with Google" wherever the app introduces itself
(`docs/project-brief.md`, line 14). Today `APP_NAME` is "Settings for Nest Protect" in
`scripts/build-app.sh` and `scripts/make-dmg.sh`, the window title in
`Sources/ProtectSettings/App.swift` is the same, and the disk image is
`Settings-for-Nest-Protect-<version>.dmg`. The bundle id and the Keychain entry do not
change, so an installed copy keeps its sign-in.

## Sources

None in particular.

## Delivers

short-app-name

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-short-name -b plan/short-app-name origin/main` |

The specifying session has already created this worktree, with this plan, the backlog
edit and the manual check committed, so do not run the command again. Work in
`../nps-short-name`.

## Global Constraints

- The bundle id `io.github.fcapurso.nest-protect-settings`, the executable name
  `ProtectSettings` and the Keychain service, account and label do not change.
- `NOTICE` and the README title do not change. They keep saying the app is unofficial.
- No change under `Sources/ProtectCore/`.

## Traps

- `App.swift` is also changed by the open pull request 8 (one added `.tint` line). This
  plan merges after it, and a rebase settles the one-line overlap.
- The app does not build on Linux. Compile through the `macOS app` workflow (Task 6).

## File Structure

| File | Change |
|---|---|
| `scripts/build-app.sh` | `APP_NAME="Protect"`, comment |
| `scripts/make-dmg.sh` | `APP_NAME="Protect"`, the disk image name, comment |
| `.github/workflows/macos-app.yml` | the app and disk image paths |
| `.github/workflows/promote.yml` | the disk image paths |
| `.claude/commands/release.md` | the disk image name in the project-owned block |
| `AGENTS.md` | the app path in the Commands block |
| `README.md` | the name in the Open Anyway step, which macOS now shows as Protect |
| `Sources/ProtectSettings/App.swift` | window title, About box |
| `Sources/ProtectSettings/GoogleSignInView.swift` | the line under the sign-in header |
| `feature-catalog.yaml` | building (done), shipped and modules (Task 7) |
| `docs/verification-log.md` | the pending manual check (done) |
| `docs/superpowers/plans/2026-12-12-short-app-name.md` | this plan, its handover report |
| `docs/backlog-board/BOARD.md` | rebuilt with `npm --prefix .tropis run board` |

## Task 1: the build scripts

- `scripts/build-app.sh`: line 2 becomes `# Builds "Protect.app" into build/, for Apple silicon Macs.`
  and line 7 becomes `APP_NAME="Protect"`.
- `scripts/make-dmg.sh`: line 2 becomes `# Packs build/Protect.app into a disk image with a link to`,
  line 7 becomes `APP_NAME="Protect"`, and line 10 becomes `DMG="build/Protect-$VERSION.dmg"`.

## Task 2: the workflows and the release command

- `.github/workflows/macos-app.yml`: `build/Settings for Nest Protect.app/` becomes
  `build/Protect.app/`, and `build/Settings-for-Nest-Protect-` becomes `build/Protect-`.
- `.github/workflows/promote.yml`: each `build/Settings-for-Nest-Protect-` becomes
  `build/Protect-`. Leave `--title "Settings for Nest Protect $VERSION"` as it is.
- `.claude/commands/release.md`, inside the `project-owned: begin published` block only:
  `Settings-for-Nest-Protect-<version>.dmg` becomes `Protect-<version>.dmg`.
- `AGENTS.md`: `writes build/Settings for Nest Protect.app` becomes `writes build/Protect.app`.
- `README.md`, the Open Anyway step: `the message about Settings for Nest Protect` becomes
  `the message about Protect`. Change nothing else in the README.

## Task 3: the window title and the About box

In `Sources/ProtectSettings/App.swift`:

- `Window("Settings for Nest Protect", id: "main")` becomes `Window("Protect", id: "main")`.
- Inside `.commands { ... }`, add as the first entry:

```swift
            CommandGroup(replacing: .appInfo) {
                Button("About Protect") {
                    NSApplication.shared.orderFrontStandardAboutPanel(options: [
                        .applicationName: "Protect",
                        .credits: NSAttributedString(string: "Settings for Nest Protect, not affiliated with Google."),
                    ])
                }
            }
```

The existing `CommandGroup(after: .appInfo)` with "Forget Google sign-in" stays.

## Task 4: the sign-in screen

In `Sources/ProtectSettings/GoogleSignInView.swift`, `SignInView`, replace the header
`Text("Sign in")` with:

```swift
                VStack(alignment: .leading, spacing: 2) {
                    Text("Sign in")
                    Text("Settings for Nest Protect, not affiliated with Google.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
```

## Task 5: nothing else names the old app path

Run `git grep -n -F -e "Settings for Nest Protect.app" -e "Settings-for-Nest-Protect-" -- . ':!docs' ':!RELEASES.md' ':!feature-catalog.yaml'`.
It must print nothing. Before the work it prints the lines in `scripts/`, the two
workflows, `release.md` and `AGENTS.md`.

## Task 6: compile on macOS

Commit and push, then start the `macOS app` workflow on the branch:

```bash
gh api -X POST repos/fcapurso/nest-protect-settings/actions/workflows/macos-app.yml/dispatches -f ref=plan/short-app-name
```

Find the run with
`gh api 'repos/fcapurso/nest-protect-settings/actions/runs?branch=plan/short-app-name&per_page=5'`
and wait until it completes. It passes when the job `build` concludes `success`, which
also proves the new app and disk image paths exist. On failure, read the log with
`gh run view <run id> --log-failed`, fix, and run again. Stop after three failures.

## Task 7: ship the backlog item

In `feature-catalog.yaml`, `short-app-name`: `status: shipped`, and replace
`modules: []` with:

```yaml
  modules:
    - scripts/build-app.sh
    - scripts/make-dmg.sh
    - Sources/ProtectSettings/App.swift
```

Then run `npm --prefix .tropis run board` and commit the rebuilt board.

## Checks

Run each after the handover report's own commit, and paste the command and its output:

1. The Task 5 grep prints nothing.
2. The `macOS app` run on the pushed head: job `build` concludes `success`. Give its URL.
3. `git grep -n -F "not affiliated with Google" -- Sources` prints two lines, one in
   `App.swift` and one in `GoogleSignInView.swift`.
4. `git diff origin/main...HEAD -- NOTICE Sources/ProtectCore Sources/ProtectSettings/Keychain.swift`
   prints nothing.
5. `npm --prefix .tropis test`: everything passes except, until review, the
   review-record guard for this plan.
6. `git diff --stat origin/main...HEAD` lists only files in the File Structure table.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, commit it, and
push. Do not open a pull request and do not merge.
