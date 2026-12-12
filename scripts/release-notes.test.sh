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
