#!/usr/bin/env bash
# Unit stage: the core's tests, with recorded answers and no network.
# On Linux only ProtectCore builds, because the app needs SwiftUI.
# The macOS build of the app runs in .github/workflows/macos-app.yml.
# The Kotlin core under kotlin/ builds with Gradle 8.14, which cannot run on the JDK 25
# that ubuntu-latest puts first, so the step below picks the image's JDK 17 or 21.
set -euo pipefail
if ! command -v swift >/dev/null 2>&1; then
  echo "swift is not on the path. GitHub's ubuntu-latest image ships it." >&2
  exit 1
fi
scripts/release-notes.test.sh
swift --version
swift test
for version in 17 21; do
  var="JAVA_HOME_${version}_X64"
  if [ -n "${!var:-}" ] && [ -d "${!var}" ]; then
    export JAVA_HOME="${!var}"
    export PATH="$JAVA_HOME/bin:$PATH"
    break
  fi
done
java -version
echo "JAVA_HOME=${JAVA_HOME:-unset}"
kotlin/gradlew -p kotlin --no-daemon check
