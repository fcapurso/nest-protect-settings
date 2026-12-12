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
