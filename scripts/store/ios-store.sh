#!/usr/bin/env bash
# `npm run ios:store`: build the iPhone app on a Mac with Xcode and upload it to App Store Connect.
# Needs the publisher's Apple ID signed in to Xcode.
set -euo pipefail
cd "$(dirname "$0")/../.."

die() { echo "ios:store: $*" >&2; exit 1; }
for tool in git curl node npm xcodebuild pod; do
  command -v "$tool" >/dev/null || die "'$tool' is missing (Node 26, Xcode, and 'brew install cocoapods')."
done

[ -z "$(git status --porcelain)" ] || die "the checkout has changes: a store build is of a commit."
git fetch --quiet origin main || die "could not fetch origin/main."
sha=$(git rev-parse HEAD)
[ "$sha" = "$(git rev-parse FETCH_HEAD)" ] || die "HEAD is not origin/main: 'git switch main && git pull' first."
checks=$(curl -fsS --max-time 30 "https://api.github.com/repos/metasito/murlan/commits/$sha/check-runs?check_name=CI%20gate") ||
  die "GitHub did not say whether CI passed on $sha."
gate=$(node -p 'const [run] = JSON.parse(process.argv[1]).check_runs; run ? run.conclusion ?? run.status : "missing"' "$checks")
[ "$gate" = success ] || die "CI gate is '$gate' on $sha: a store build needs it green."
[ "$(node -p 'require("./deploy/runtime.json").launched')" = true ] ||
  echo "ios:store: WARNING: deploy/runtime.json says launched false: stored data and the wire may still change shape under this build (docs/operations/HOSTING.md § Before launch)." >&2

# Only eas.json's settings reach the build: Expo inlines any EXPO_PUBLIC_* of the shell's or of a .env file, test switches too.
for name in $(compgen -e | grep '^EXPO_PUBLIC_' || true); do unset "$name"; done
export EXPO_NO_DOTENV=1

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
# React Native's bundling step writes the source map here, and only when asked.
export SOURCEMAP_FILE="$out/main.jsbundle.map"
xcodebuild -workspace "$workspace" -scheme "$scheme" -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$out/app.xcarchive" \
  -allowProvisioningUpdates DEVELOPMENT_TEAM="$team" CODE_SIGN_STYLE=Automatic archive

app=$(echo "$out"/app.xcarchive/Products/Applications/*.app)
[ -s "$app/EXUpdates.bundle/fingerprint" ] || die "the build holds no fingerprint, so it could never get an app update."
unmapped=
node scripts/store/crash.mjs keep "$out" || unmapped=1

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
node tools/release/appUpdate.mjs record "$app" "$sha" ||
  die "uploaded, but its fingerprint is not recorded, so app updates will refuse this build. Once 'git push' works here: node tools/release/appUpdate.mjs record '$app' $sha"
[ -z "$unmapped" ] || echo "ios:store: WARNING: no source map was kept: this build's crashes cannot be read (docs/operations/OPERATIONS.md § App crashes)." >&2
