#!/usr/bin/env bash
# `npm run ios:store`: build the iPhone app on a Mac with Xcode and upload it to App Store Connect.
# Needs the publisher's Apple ID signed in to Xcode.
set -euo pipefail
cd "$(dirname "$0")/../.."

die() { echo "ios:store: $*" >&2; exit 1; }
for tool in node npm xcodebuild pod; do
  command -v "$tool" >/dev/null || die "'$tool' is missing (Node 26, Xcode, and 'brew install cocoapods')."
done

# The store build's settings live in eas.json's production profile, which only EAS reads by itself.
eval "$(node -e 'for(const[k,v]of Object.entries(require("./eas.json").build.production.env))console.log(`export ${k}=${JSON.stringify(v)}`)')"
team=$(node -p 'require("./app.json").expo.ios.appleTeamId')
channel=$(node -p 'require("./eas.json").build.production.channel')

npm ci
npx expo prebuild --platform ios --clean

workspace=$(echo ios/*.xcworkspace)
[ -d "$workspace" ] || die "prebuild left no workspace under ios/."
scheme=$(basename "$workspace" .xcworkspace)

# EAS writes the update channel into the build; without it the app never gets an over-the-air update.
plist="ios/$scheme/Supporting/Expo.plist"
/usr/libexec/PlistBuddy -c "Delete :EXUpdatesRequestHeaders" "$plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :EXUpdatesRequestHeaders dict" \
  -c "Add :EXUpdatesRequestHeaders:expo-channel-name string $channel" "$plist"

out=$(mktemp -d)
xcodebuild -workspace "$workspace" -scheme "$scheme" -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$out/app.xcarchive" \
  -allowProvisioningUpdates DEVELOPMENT_TEAM="$team" CODE_SIGN_STYLE=Automatic archive

# manageAppVersionAndBuildNumber: App Store Connect picks the next build number.
cat > "$out/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>teamID</key><string>$team</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><true/>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$out/app.xcarchive" -exportPath "$out/export" \
  -exportOptionsPlist "$out/export.plist" -allowProvisioningUpdates

echo "Uploaded. It appears under TestFlight in App Store Connect in a few minutes. Archive: $out/app.xcarchive"
