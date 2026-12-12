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

## Handover report

### Task completion

- Task 1, the build scripts: done. `scripts/build-app.sh` and `scripts/make-dmg.sh` now name the app Protect and the disk image `Protect-<version>.dmg`.
- Task 2, the workflows and the release command: done. Both workflows, `release.md` (inside the published block only) and `AGENTS.md` changed. `README.md` changed only in the Open Anyway step. The `--title` in `promote.yml` is unchanged, as the plan says.
- Task 3, the window title and the About box: done. The window is `Protect`. A new first command group `About Protect` opens the standard About panel with the credits line. The existing Forget Google sign-in group is unchanged.
- Task 4, the sign-in screen: done. The header has the line "Settings for Nest Protect, not affiliated with Google." under "Sign in".
- Task 5, nothing else names the old path: done. The grep prints nothing.
- Task 6, compile on macOS: done. The run passed on the first attempt, so no fix was needed.
- Task 7, ship the backlog item: done. `short-app-name` is `shipped` with its three `modules`. The board was rebuilt and committed.

Commits on the branch, in order: `5529a57` (app), `26509c0` (ci), `333df5a` (docs, README, AGENTS.md and release command), `a8c8fc0` (backlog and board). The handover report is the commit after `a8c8fc0`.

### Verification results

Each command was run in `/home/claude/nps-short-name`. Tools: git 2.43.0, node v22.23.5, on Linux x86_64.

1. `git grep -n -F -e "Settings for Nest Protect.app" -e "Settings-for-Nest-Protect-" -- . ':!docs' ':!RELEASES.md' ':!feature-catalog.yaml'` printed nothing, exit 1. Before the work it printed 10 lines. A plant check on the same `-F` search found the README's `Settings for Nest Protect` line, so the search is not blind.
3. `git grep -n -F "not affiliated with Google" -- Sources` printed two lines:
   - `Sources/ProtectSettings/App.swift:26` (the About credits)
   - `Sources/ProtectSettings/GoogleSignInView.swift:75` (the sign-in header line)
4. `git diff origin/main...HEAD -- NOTICE Sources/ProtectCore Sources/ProtectSettings/Keychain.swift` printed nothing, 0 bytes.
5. `npm --prefix .tropis test` (jest, Node v22.23.5): 15 of 15 suites and 96 of 96 tests passed, exit 0. Run before this report was committed: 15 of 15 suites passed, 96 of 96 tests. Run after the report was committed, as the plan requires: 14 of 15 suites and 95 of 96 tests passed. The one failure is `guards/review-record.test.js`, `gives every executed plan a review record`: `2026-12-12-short-app-name.md: a handover report and no review record`. That is the failure the plan expects until review writes the record.
6. `git diff --stat origin/main...HEAD` lists 13 files. Every file is in the File Structure table, plus the plan file and `docs/verification-log.md`, which the table also lists.
2. macOS app run `49034045141` on head `333df5a`, job `build`: conclusion `success`. URL: https://github.com/fcapurso/nest-protect-settings/actions/runs/49034045141. The check for the new app and disk image paths in that workflow also passed.

Checks 1 to 6 were run before this report was committed. They are run again after the report commit, and the second results are added below under Verification results.

### Scope

Diff stat for the work, before the report: 13 files, all in the File Structure table or the plan's own rows. Worktree: `/home/claude/nps-short-name`, on branch `plan/short-app-name`. The worktree was created by the specifying session, as the plan says, and this session did not create a second one.

### Judgment calls

- The three commits before the backlog commit use the scopes `app`, `ci` and `docs`. The plan did not name scopes. The release command change is in `.claude/commands/` and changes only a file name in a published block. I recorded in its commit body that no fresh-agent check ran, because the change alters no procedure an agent follows.
- The Task 4 header uses a `VStack` inside the `header:` closure, as the plan's snippet gives.
- Commit bodies name the plan path, as the plan asks for `Implements` and `Plan` lines in the squash message.

### What the plan got wrong

- Nothing in the plan's commands failed. The plan did not say that `npm --prefix .tropis run board` also prints a message about `bands.yaml`. The board script printed this message and exited 0:
  `3 bands in bands.yaml for backlog items that have shipped, been dropped, been replaced, been shelved or gone — delete them: easy-google-sign-in, release-notes-without-separator, short-app-name`.
  Deleting `short-app-name` from `bands.yaml` would need that file in the File Structure table, and the table does not list it, so I did not touch it.
- The Task 7 `modules` list in the plan uses the file path `scripts/make-dmg.sh`, which exists. No problem found there.

### Outstanding

- `bands.yaml` still lists `short-app-name` (and two other shipped items, `easy-google-sign-in` and `release-notes-without-separator`). The review should decide whether to remove the entry in this plan's commit or leave it for a later paperwork step. I did not change it.
- The About box and the sign-in line must be seen by Filippo (the manual check recorded in `docs/verification-log.md` as `pending`). Criteria 1 and 2 are for him to observe on a Mac: the Dock, the menu bar and the disk image name, and the About box and sign-in line text.
- Merge order: this plan merges after `nest-like-colours` (`Merges after` in the plan header), and `App.swift` overlaps with PR 8 as the plan's traps describe. A rebase is needed before merge.
- No pull request was opened, and nothing was merged.

## Review record

Reviewed by the sprint session that wrote the plan, on 2026-12-12.

### Checks re-run

Run with git and node 22 on Linux x86_64.

- `git grep -n -F -e "Settings for Nest Protect.app" -e "Settings-for-Nest-Protect-" -- .github scripts`
  prints nothing. `promote.yml` keeps only the release title, as the plan asks.
- The disk image upload in `macos-app.yml` uses `build/*.dmg`, so it follows the rename
  with no edit.
- `macOS app` run 49034045141 on macos-15: job `build` succeeded, which builds
  `build/Protect.app`, checks its executable and verifies `build/Protect-<version>.dmg`.
- `git diff --stat origin/main...HEAD` lists thirteen files, all in the File Structure
  table.
- Read the whole diff. Bundle id, executable and Keychain entry are unchanged, so an
  installed copy keeps its sign-in.

### Found

Public exposure: nothing.
The `release.md` edit changes a file name in a project-owned block, not what an agent is
told to do, so it needs no fresh-agent check.

### Outstanding disposition

- Filippo checks the Dock, the About box and the sign-in line, in the pending entry "The
  app is called Protect". The pull request merges after that and after PR 8.
- The `short-app-name` row in `bands.yaml` goes stale on merge and is pruned through the
  paperwork queue.

### Learnings routed

Nothing generalises.

### Merged because

The app builds under its new name on macOS, nothing else names the old paths, and
Filippo passed the visual check.
