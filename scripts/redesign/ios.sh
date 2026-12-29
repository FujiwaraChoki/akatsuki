#!/usr/bin/env bash
# iOS loop for the redesigned mobile apps, run from Linux against a Mac over ssh (AKATSUKI_MAC_HOST, default `mac-mini`).
#
#   ios.sh native focus|page                 sync, install, prebuild, pods, compile a Release simulator app (~3 min; once,
#                                            and again only after native dependencies or app.config.ts change)
#   ios.sh js     focus|page                 sync and re-bundle the JavaScript into that app, install it (~20 s)
#   ios.sh shot   focus|page PATH OUT [light|dark] [WAIT]
#                                            launch at an in-app path such as "/thread/abc?demo=ai-off", save a PNG
#   ios.sh log    focus|page                 the app's log lines from the last minute (JS errors included)
#   ios.sh errors focus|page                 only what the JavaScript logged as an error in the last 10 minutes
#
# Each version has its own checkout, app and simulator on the mini, so both can be used at once. One caller per version.
set -euo pipefail
host=${AKATSUKI_MAC_HOST:-mac-mini}
cmd=${1:?command}; ui=${2:?focus or page}
case $ui in focus) sim="Akatsuki Focus" ;; page) sim="Akatsuki Page" ;; *) echo "focus or page" >&2; exit 2 ;; esac
root=$(cd "$(dirname "$0")/../.." && pwd); dir=dev/akatsuki-redesign-$ui; app=vc.akatsuki.app.$ui
on() { ssh -o BatchMode=yes -o ServerAliveInterval=20 "$host" "bash -s" ; }
pre="set -e; . ~/dev/akatsuki-redesign-tools/env.sh; cd ~/$dir; export AKATSUKI_UI=$ui EXPO_PUBLIC_UI=$ui EXPO_PUBLIC_DEMO=1 DD=\$T/dd-$ui
export APP=\$DD/Build/Products/Release-iphonesimulator
SIM=\$(xcrun simctl list devices | sed -n 's/^ *$sim (\\([0-9A-F-]*\\)).*/\\1/p' | head -1)"
sync_tree() {
  ssh -o BatchMode=yes "$host" "mkdir -p ~/$dir"
  rsync -az --delete --include='.env.example' --exclude='.env*' --exclude='*.pem' --exclude='*.key' --exclude='*.p8' \
    --exclude='*.local.md' --exclude='.git' --exclude='node_modules' --exclude='target' --exclude='.turbo' --exclude='.expo' \
    --exclude='/apps/mobile/ios' --exclude='/apps/mobile/android' --exclude='/apps/*/dist*' --exclude='test-results' \
    --exclude='/report' "$root/" "$host:$dir/"
}
case $cmd in
  native)
    sync_tree
    on <<REMOTE
$pre
pnpm install --frozen-lockfile </dev/null 2>&1 | tail -1
pnpm exec turbo run build --filter='./packages/*' </dev/null 2>&1 | grep -E 'Tasks|Failed'
cd apps/mobile; npx expo prebuild --platform ios --clean --no-install </dev/null >\$T/prebuild-$ui.log 2>&1
(cd ios && pod install </dev/null >\$T/pods-$ui.log 2>&1)
W=\$(ls -d ios/*.xcworkspace); xcodebuild -workspace "\$W" -scheme "\$(basename "\$W" .xcworkspace)" -configuration Release \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath \$DD ARCHS=arm64 ONLY_ACTIVE_ARCH=YES \
  COMPILER_INDEX_STORE_ENABLE=NO CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM= build </dev/null >\$T/build-$ui.log 2>&1 \
  || { grep -E 'error:|build commands failed' -A4 \$T/build-$ui.log | cut -c1-300 | head -30; exit 1; }
xcrun simctl boot \$SIM 2>/dev/null || true; xcrun simctl bootstatus \$SIM >/dev/null
xcrun simctl install \$SIM "\$(ls -d \$APP/*.app | head -1)"; echo "native ok: $ui"
REMOTE
    ;;
  js)
    sync_tree
    on <<REMOTE
$pre
pnpm install --frozen-lockfile --prefer-offline </dev/null 2>&1 | tail -1
A="\$(ls -d \$APP/*.app | head -1)"; cd apps/mobile
npx expo export:embed --platform ios --dev false --minify true --entry-file "\$(node -p 'require.resolve("expo-router/entry")')" \
  --bundle-output "\$A/main.jsbundle" --assets-dest "\$A" </dev/null >\$T/bundle-$ui.log 2>&1 || { tail -30 \$T/bundle-$ui.log; exit 1; }
E=\$(mktemp); codesign -d --entitlements :- "\$A" >\$E 2>/dev/null || true
if [ -s \$E ]; then codesign -f -s - --entitlements \$E "\$A"; else codesign -f -s - "\$A"; fi 2>/dev/null
xcrun simctl boot \$SIM 2>/dev/null || true; xcrun simctl bootstatus \$SIM >/dev/null
xcrun simctl terminate \$SIM $app 2>/dev/null || true; xcrun simctl install \$SIM "\$A"; echo "js ok: $ui"
REMOTE
    ;;
  shot)
    path=${3:?path}; out=${4:?output png}; mode=${5:-light}; wait=${6:-3}
    on <<REMOTE
$pre
xcrun simctl boot \$SIM 2>/dev/null || true
xcrun simctl ui \$SIM appearance $mode
xcrun simctl status_bar \$SIM override --time 9:12 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4
xcrun simctl terminate \$SIM $app 2>/dev/null || true
xcrun simctl launch \$SIM $app -akDemoPath '$path' >/dev/null; sleep $wait
xcrun simctl io \$SIM screenshot /tmp/ak-$ui.png >/dev/null 2>&1
REMOTE
    scp -q -o BatchMode=yes "$host:/tmp/ak-$ui.png" "$out"; echo "$out" ;;
  log)
    on <<REMOTE
$pre
xcrun simctl spawn \$SIM log show --last 1m --style compact --predicate 'subsystem == "com.facebook.react.log" OR (processImagePath CONTAINS "Akatsuki" AND messageType >= 16)' | tail -40
REMOTE
    ;;
  errors)
    on <<REMOTE
$pre
xcrun simctl spawn \$SIM log show --last 10m --style compact --predicate 'subsystem == "com.facebook.react.log" AND category == "javascript"' 2>/dev/null | tail -n +2 | tail -200
REMOTE
    ;;
  *) echo "unknown command $cmd" >&2; exit 2 ;;
esac
