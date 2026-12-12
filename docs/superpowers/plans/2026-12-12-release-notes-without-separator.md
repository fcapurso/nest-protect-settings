# Release notes end cleanly: Implementation Plan

> **For agentic workers:** execute every task in order, in the worktree below. Do not
> decide anything the plan does not say. If a step cannot work as written, stop and say
> so in the handover report.

**Goal:** the notes the promote pipeline publishes for a version stop at that version's
last line of text, with no `---` separator.

**Backlog item:** `release-notes-without-separator` (type bug).

**Model tier: Small.** Every file's content is given verbatim.

**Merge authority: parent review.** The sprint session reviews and merges.

**Manual check owed:** no. The change has no screen. The next release's page shows it,
and the test below covers it before then.

## Why

`RELEASES.md` ends with a `---` line after the oldest version. The awk in
`.github/workflows/promote.yml` copies a version's section until the next `## [` heading,
so for the oldest version it copies the `---` too. The 0.1.0 release page ends with a
stray rule. Nothing tests the cut today, because it lives inside the workflow.

## Sources

None in particular. The script is this project's own, written from the awk already in
`promote.yml`.

## Delivers

release-notes-without-separator

## Repositories

| Checkout | Role | Isolation |
|---|---|---|
| `nest-protect-settings` | execute here | `git worktree add ../nps-release-notes -b plan/release-notes-without-separator origin/main` |

The specifying session has already created this worktree, with this plan and the backlog
edit committed, so do not run the command again. Work in `../nps-release-notes`.

## Global Constraints

- No Swift file changes, and no change to how a release is tagged or what it publishes
  besides the notes.
- The promote pipeline still fails when a version has no notes: keep the `grep` check
  that follows the cut in `promote.yml`.

## Traps

- `scripts/release-notes.test.sh` must fail on `main` as it is: the old awk copies the
  `---` after 0.1.0. Check 2 proves it. Do not weaken the fixture to make it pass.
- `promote.yml` checks out the release commit before this step, so the script is read
  from that commit. That is intended.

## File Structure

| File | Change |
|---|---|
| `scripts/release-notes.sh` | new: prints one version's notes |
| `scripts/release-notes.test.sh` | new: tests the cut |
| `pipeline/unit.sh` | runs the new test before `swift test` |
| `.github/workflows/promote.yml` | calls the script in place of the inline awk |
| `feature-catalog.yaml` | criteria, status, modules (already done for shaped and building) |
| `docs/superpowers/plans/2026-12-12-release-notes-without-separator.md` | this plan, its handover report |
| `docs/backlog-board/BOARD.md` | rebuilt by the board hook on commit |

## Task 1: the script

Create `scripts/release-notes.sh` with exactly this content, and `chmod +x` it:

```bash
#!/usr/bin/env bash
# Prints the notes of one version from RELEASES.md, as the release page shows them.
# Usage: scripts/release-notes.sh <version> [file]
# Leaves out the version's heading, the "Checked on staging" line, which is the
# developer's record only, and anything from the next "## [" heading or a "---"
# separator on. Trailing blank lines are dropped.
set -euo pipefail
version="${1:?usage: release-notes.sh <version> [file]}"
file="${2:-RELEASES.md}"
awk -v v="$version" '
  index($0, "## [" v "]") == 1 { found = 1; next }
  found && (/^## \[/ || /^---[[:space:]]*$/) { exit }
  found && !/^Checked on staging:/ { lines[++n] = $0 }
  END {
    while (n > 0 && lines[n] ~ /^[[:space:]]*$/) n--
    for (i = 1; i <= n; i++) print lines[i]
  }
' "$file"
```

## Task 2: the test

Create `scripts/release-notes.test.sh` with exactly this content, and `chmod +x` it:

```bash
#!/usr/bin/env bash
# Tests scripts/release-notes.sh against a made-up RELEASES.md.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
fixture="$(mktemp)"
trap 'rm -f "$fixture"' EXIT
cat > "$fixture" <<'EOF'
# Releases

---

## [Unreleased]

_Nothing yet._

## [0.2.0] — 2027-01-01

Newer notes.

Checked on staging: yes

## [0.1.0] — 2026-12-12

Oldest notes.

Checked on staging: no

---
EOF
fail=0
check() {
  local version="$1" expected="$2" actual
  actual="$("$here/release-notes.sh" "$version" "$fixture")"
  if [[ "$actual" != "$expected" ]]; then
    echo "release-notes $version: expected [$expected], got [$actual]" >&2
    fail=1
  fi
}
check 0.2.0 $'\nNewer notes.'
check 0.1.0 $'\nOldest notes.'
check 9.9.9 ''
if [[ "$fail" == 0 ]]; then echo "release-notes: 3 checks passed"; fi
exit "$fail"
```

## Task 3: run the test in the unit stage

In `pipeline/unit.sh`, insert this line directly above `swift --version`:

```bash
scripts/release-notes.test.sh
```

## Task 4: use the script in the promote pipeline

In `.github/workflows/promote.yml`, step *Read the version and the notes*, replace the
two comment lines and the whole `awk ... RELEASES.md > "$RUNNER_TEMP/notes.md"` command
(from `# The version's section` to `' RELEASES.md > "$RUNNER_TEMP/notes.md"`) with:

```yaml
          scripts/release-notes.sh "$VERSION" > "$RUNNER_TEMP/notes.md"
```

Keep the indentation of the surrounding lines. Change nothing else in the file.

## Task 5: ship the backlog item

In `feature-catalog.yaml`, in `release-notes-without-separator`, set `status: shipped`
and replace `modules: []` with:

```yaml
  modules:
    - scripts/release-notes.sh
    - .github/workflows/promote.yml
```

## Checks

Run each, after the handover report's own commit, and paste the command and its output:

1. `scripts/release-notes.test.sh` prints `release-notes: 3 checks passed` and exits 0.
2. Re-break it: in a scratch copy, delete `|| /^---[[:space:]]*$/` from the script and
   run the test against that copy. It must fail naming 0.1.0. Restore, do not commit.
3. `scripts/release-notes.sh 0.1.0` on the real `RELEASES.md` ends with the Install
   paragraph, not `---`.
4. `npm --prefix .tropis ci && npm --prefix .tropis test` passes.
5. `git diff --stat origin/main...HEAD` lists only files in the File Structure table.

`swift test` is not needed: no Swift file changes, and the unit stage runs it in CI.

## When done

Append `## Handover report` to this file with the six sections of
`.claude/rules/planning.md`, *Every plan ends with a handover report*, commit it, and push
the branch with `git push -u origin plan/release-notes-without-separator`. Do not open a
pull request and do not merge.
