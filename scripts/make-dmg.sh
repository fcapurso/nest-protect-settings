#!/usr/bin/env bash
# Packs build/Settings for Nest Protect.app into a disk image with a link to
# /Applications, so it installs by drag and drop. Run scripts/build-app.sh first.
set -euo pipefail

cd "$(dirname "$0")/.."
APP_NAME="Settings for Nest Protect"
VERSION="${VERSION:-$(tr -d '[:space:]' < VERSION)}"
APP="build/$APP_NAME.app"
DMG="build/Settings-for-Nest-Protect-$VERSION.dmg"

if [ ! -d "$APP" ]; then
  echo "$APP is missing. Run scripts/build-app.sh first." >&2
  exit 1
fi

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"

rm -f "$DMG"
hdiutil create -volname "$APP_NAME" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov "$DMG"
codesign --force --sign - --timestamp=none "$DMG"
shasum -a 256 "$DMG" | sed 's#build/##' > "$DMG.sha256"
echo "Built $DMG"
