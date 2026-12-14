# No line across the title bar: Implementation Plan

> **For agentic workers:** execute every task in order, in the worktree below. The code
> is given verbatim. If a step cannot work as written, stop and say so in the handover
> report.

**Goal:** the Protect window's title bar never shows a line across it, in any state of
the app.

**Backlog item:** `title-bar-line` (bug).

**Model tier: Medium.** The code is given, but the executor reads the compile log and
adjusts SwiftUI calls where the toolchain disagrees.

**Merge authority: parent review.** The specifying session reviews and merges after
Filippo checks it on his Mac.

**Manual check owed:** yes, written by the specifying session to
`docs/verification-log.md` as `pending` once the build is ready.

## Why

On 13 December 2026 Filippo saw a thin dark line across the whole title bar, through the
title and the refresh button. A first fix on `plan/background-app` turned the toolbar's
two items into one, Filippo's look at that build passed, and the line came back in
release 0.2.0 the same evening. So that fix did not address the cause.

His screenshot, taken at twice the size, shows the line 57 pixels below the window's top
edge, which is 28.5 points. 28 points is the height of a plain macOS title bar without a
toolbar, and the window with its toolbar is 52 points tall. The line is where a plain
title bar's bottom edge would be.

In `Sources/ProtectSettings/ContentView.swift` the `.toolbar` is attached to `MainView`
only, which shows when the phase is `.ready`. While the app signs in and reads
(`.loading`), on the sign-in screen and on the failure screen, the window has no
toolbar and a 28 point title bar. When the read finishes, the toolbar appears and the
title bar grows to 52 points. The line is most likely the plain title bar's separator,
left drawn when the title bar grows. That fits the line coming and going between builds
and launches: it depends on whether the window was first drawn before or after the read
finished, which changed when `plan/open-at-login` moved activation into the app delegate.

This is a hypothesis from the measurement, not proven. So the fix removes both possible
causes, and the manual check covers every phase the window can show.

## Sources

Apple's SwiftUI documentation for `toolbar(content:)` and
`windowToolbarStyle(_:)`. Nothing copied from another project.

## Delivers

title-bar-line

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-titlebar -b plan/title-bar-line origin/main` |

The specifying session has already created this worktree, with this plan and the
backlog edit committed, so do not run the command again. Work in `../nps-titlebar`.

## Global Constraints

- **Change only the files in the File Structure table.**
- **The window keeps its look.** Same title, same refresh button in the same place, same
  spinner while busy.
- **No change to reads, writes or sign-in.**

## Traps

- **The app does not build on Linux.** Compile through the `macOS app` workflow
  (Task 3).
- **The toolbar moves, it is not added twice.** After Task 1 `MainView` has no
  `.toolbar` of its own. Two toolbars would put two refresh buttons in the window.
- **No toolbar while signing in would bring the jump back.** The toolbar item is always
  there. On the sign-in screen the button is disabled rather than hidden.

## File Structure

| File | Change |
|---|---|
| `Sources/ProtectSettings/ContentView.swift` | the toolbar moves from `MainView` to `ContentView`, present in every phase |
| `Sources/ProtectSettings/App.swift` | the window states its unified toolbar style |
| `feature-catalog.yaml` | the item, building (done), shipped and modules (Task 4) |
| `docs/backlog-board/bands.yaml` | the item's band (done) |
| `docs/superpowers/plans/2026-12-13-title-bar-line.md` | this plan, its handover report |
| `docs/verification-log.md` | the manual check (specifying session) |
| `docs/backlog-board/BOARD.md` | rebuilt by the board hook on commit |

## Task 1: one toolbar for every phase

In `Sources/ProtectSettings/ContentView.swift`:

1. In `MainView`, delete the whole `.toolbar { ... }` modifier, its comment included.
2. In `ContentView`, after the closing brace of `Group { ... }`, add this modifier:

```swift
        // The toolbar is present in every phase, so the title bar keeps one height. When it
        // appeared only once the alarm was read, the title bar grew from 28 to 52 points and
        // a line stayed where the shorter title bar had ended (macOS 26).
        .toolbar {
            ToolbarItem {
                if model.busy {
                    ProgressView()
                        .progressViewStyle(.circular)
                        .controlSize(.small)
                } else {
                    Button { Task { await model.refresh() } } label: {
                        Label("Refresh", systemImage: "arrow.clockwise")
                    }
                    .disabled(model.phase == .needsSignIn)
                }
            }
        }
```

## Task 2: the window's toolbar style

In `Sources/ProtectSettings/App.swift`, add `.windowToolbarStyle(.unified)` to the
`Window("Protect", id: "main")` scene, directly after `.windowResizability(.contentMinSize)`.

## Task 3: compile on macOS

Commit and push the branch, then start the `macOS app` workflow on it:

```bash
gh api -X POST repos/fcapurso/nest-protect-settings/actions/workflows/macos-app.yml/dispatches -f ref=plan/title-bar-line
```

Find the run with
`gh api 'repos/fcapurso/nest-protect-settings/actions/runs?branch=plan/title-bar-line&per_page=5'`
and wait until it completes. It passes when the job `build` concludes `success`. On a
failure, read the job log with
`gh api repos/fcapurso/nest-protect-settings/actions/jobs/<job id>/logs`, fix, push and
run again. Stop after three failed runs and report.

## Task 4: ship the item

In `feature-catalog.yaml`, set `title-bar-line` to `status: shipped` with `modules` as a
YAML list of `Sources/ProtectSettings/ContentView.swift` and
`Sources/ProtectSettings/App.swift`.

## Checks

Run each after the handover report's own commit and paste the command and its output:

1. The `macOS app` run on the pushed Swift code: `build` concludes `success`, URL given.
2. `npm --prefix .tropis test`: all pass except, until review, the review-record guard
   for this plan.
3. `git diff --stat origin/main...HEAD` lists only files in the File Structure table.
4. `git grep -n -F ".toolbar {" -- Sources/ProtectSettings/ContentView.swift` prints
   exactly one line. Before the work it also prints one line, inside `MainView`, so
   also read that the line now falls inside `ContentView`, before `struct FailedView`.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, commit it, and
push. Do not open a pull request and do not merge.

## Handover report

### Task completion

- Task 1 done: the `.toolbar` left `MainView` and sits on `ContentView` after the `Group`, as given, with the button disabled while the phase is `.needsSignIn`.
- Task 2 done: `.windowToolbarStyle(.unified)` follows `.windowResizability(.contentMinSize)`.
- Task 3 done: the `macOS app` workflow ran on the pushed Swift code at the first attempt.
- Task 4 done: `title-bar-line` is `shipped` with the two modules.
- The manual check is owed by the specifying session and was not touched.

### Verification results

Run with git 2.43.0 and Node 22.23 on Linux x86_64 (the app itself compiled on GitHub's macOS runner).

1. macOS app run https://github.com/fcapurso/nest-protect-settings/actions/runs/49154333553 on commit 77c5a75: status `completed`, conclusion `success`, job `build` `success`.
2. `npm --prefix .tropis test`: `Test Suites: 15 passed, 15 total`, `Tests: 101 passed, 101 total` (run before the report commit, run again after it, see the last line of this section).
3. `git diff --stat origin/main...HEAD`: App.swift (1), ContentView.swift (33), docs/backlog-board/BOARD.md (34), feature-catalog.yaml (6).
4. `git grep -n -F ".toolbar {" -- Sources/ProtectSettings/ContentView.swift` printed `Sources/ProtectSettings/ContentView.swift:24:        .toolbar {`, which is inside `ContentView` (lines 4 to 39), before `struct FailedView` at line 41.

### Scope

All files are in the File Structure table (BOARD.md is rebuilt by the board hook on commit). The plan file and bands.yaml were already on `origin/main`. Worktree used: `/home/claude/nps-titlebar`.

### Judgment calls

None of substance. The Swift code was applied verbatim and compiled unchanged.

### What the plan got wrong

Nothing found. The compile cannot show whether the line is gone, which the plan already leaves to the manual check.

### Outstanding

- The manual check on Filippo's Mac across every phase (sign-in, loading, failed, ready, refresh, window reopened from the menu bar).
- Review record and merge, by the specifying session.

## Review record

Reviewed by the specifying session of the Sprint 2 thread on 14 December 2026, after Filippo's combined Sprint 2 check.

### Checks re-run

Not re-run by hand. The host runs the pipeline and the `macOS app` workflow again on this branch, brought up to date with `main`, before the merge, and the required `pipeline / gate` must pass. The branch was also built and tested together with the rest of Sprint 2 on `check/sprint-2`: `macOS app` run 49252636849 and `Android app` run 49252641055, both success, on GitHub runners (macos-15, ubuntu-26.04).

### Found

Public exposure: the diff was read for names, home paths and hostnames. The handover names the container worktree by its absolute path, which is a container path and holds nothing personal. Nothing else.

Filippo's combined check, steps 1 to 3, passed: no line in any state and refresh in the same place. He also found that the Mac app has no Forget Google sign-in he could find. The plan's step and the handover assumed the app menu item exists, so it is filed as its own fix, not as a defect of this item, whose two criteria passed.

### Outstanding disposition

- The missing Forget Google sign-in on the Mac: filed as a backlog fix after this merge.

### Learnings routed

Nothing generalises beyond this plan.

### Merged because

Its checks are green and Filippo passed the combined Sprint 2 check on 14 December 2026 (`docs/verification-log.md`, entry "Sprint 2 combined check, Mac and Android").

### Tests changed

None. The plan marks no existing test.
