#!/usr/bin/env bash
# Unit stage: the core's tests, with recorded answers and no network.
# On Linux only ProtectCore builds, because the app needs SwiftUI.
# The macOS build of the app runs in .github/workflows/macos-app.yml.
set -euo pipefail
if ! command -v swift >/dev/null 2>&1; then
  echo "swift is not on the path. GitHub's ubuntu-latest image ships it." >&2
  exit 1
fi
scripts/release-notes.test.sh
swift --version
swift test
