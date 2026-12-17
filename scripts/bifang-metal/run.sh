#!/bin/bash
set -eu
cd "$(dirname "$0")"
: "${SIM:=iPhone 17 Pro}"
: "${LAB:=${TMPDIR:-/tmp}/bifang-metal}"
APP="$LAB/BifangLab.app"
ID=com.openbitfun.lab.bifangmetal
mkdir -p "$APP"
if [[ ${1:-} != --reuse-assets || ! -f "$APP/scene.json" ]]; then
    node assets.mjs "$APP"
fi
cp Cabin.metal "$APP/"
cat > "$APP/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>$ID</string>
<key>CFBundleName</key><string>Bifang Lab</string>
<key>CFBundleDisplayName</key><string>毕方对比</string>
<key>CFBundleExecutable</key><string>BifangLab</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>MinimumOSVersion</key><string>18.0</string>
<key>UIDeviceFamily</key><array><integer>1</integer></array>
<key>UILaunchScreen</key><dict/>
</dict></plist>
EOF
xcrun --sdk iphonesimulator swiftc -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" \
    -target "$(uname -m)-apple-ios18.0-simulator" -O App.swift Renderer.swift -o "$APP/BifangLab"
codesign --force --sign - "$APP"
xcrun simctl bootstatus "$SIM" -b
xcrun simctl install "$SIM" "$APP"
xcrun simctl launch --terminate-running-process "$SIM" "$ID"
