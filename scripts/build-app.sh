#!/usr/bin/env bash
# Builds "Settings for Nest Protect.app" into build/, for Apple silicon Macs.
# Needs macOS 14 or later and Xcode or the Xcode Command Line Tools.
set -euo pipefail

cd "$(dirname "$0")/.."
APP_NAME="Settings for Nest Protect"
BUNDLE_ID="io.github.fcapurso.nest-protect-settings"
VERSION="${VERSION:-$(tr -d '[:space:]' < VERSION)}"
APP="build/$APP_NAME.app"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "build-app.sh builds a macOS app and only runs on macOS." >&2
  exit 1
fi

swift build -c release --arch arm64 --product ProtectSettings
BIN="$(swift build -c release --arch arm64 --show-bin-path)/ProtectSettings"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/ProtectSettings"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$APP_NAME</string>
  <key>CFBundleDisplayName</key><string>$APP_NAME</string>
  <key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
  <key>CFBundleExecutable</key><string>ProtectSettings</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.utilities</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

# Ad hoc signature: enough to run on the Mac that built it. Not notarised.
codesign --force --sign - --timestamp=none "$APP"
echo "Built $APP"
