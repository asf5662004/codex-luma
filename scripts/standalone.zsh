#!/bin/zsh
set -euo pipefail
cd "${0:A:h:h}"
version=$(node -p 'require("./package.json").version')
sparkle=2.11.0
archive="dist/Sparkle-$sparkle.tar.xz"
mkdir -p dist
if [[ ! -f $archive ]]; then
  curl --fail --location --retry 3 "https://github.com/sparkle-project/Sparkle/releases/download/$sparkle/Sparkle-$sparkle.tar.xz" -o "$archive.part"
  mv "$archive.part" "$archive"
fi
echo "34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e  $archive" | shasum -a 256 -c -
rm -rf dist/sparkle dist/standalone
mkdir -p dist/sparkle
tar -xf "$archive" -C dist/sparkle
app="dist/standalone/Codex Luma.app"
contents="$app/Contents"
res="$contents/Resources"
engine="$res/engine"
plist="$contents/Info.plist"
mkdir -p "$contents"/{MacOS,Frameworks} "$engine/theme" dist/standalone/Enhanced.iconset
node theme/rebuild.mjs
cp trial.mjs session.mjs paths.mjs control.mjs connection.mjs runtime.mjs reader.js verify.js package.json LICENSE "$engine/"
cp launcher/installed-upgrade.mjs "$engine/upgrade.mjs"
cp theme/{visual.js,bridge.mjs,language.mjs,reset-calendar.mjs,quota-service.mjs,quota-store.mjs,quota-forecast.mjs,usage.mjs,stream-clock.mjs,performance.mjs,NOTICE,LICENSE,THIRD_PARTY_NOTICES.md} "$engine/theme/"
mkdir -p "$engine/scripts"
cp scripts/{assistant-model.mjs,role-memory.mjs,project-context.mjs,activity.mjs,launcher-account.mjs,dev-route.mjs,diagnostics.mjs,quota-guard.mjs,update-check.mjs,model-sort.mjs,providers.mjs,route-migration.mjs,route-profiles.mjs,provider-settings.mjs,skydive.mjs,voice-relay.mjs,managed-codex,dev-login.command,dev-logout.command} "$engine/scripts/"
cp -R scripts/toml "$engine/scripts/"
cp -R vendor "$engine/"
cp dist/sparkle/LICENSE "$res/Sparkle-LICENSE.txt"
ditto dist/sparkle/Sparkle.framework "$contents/Frameworks/Sparkle.framework"
clang -fobjc-arc -framework Cocoa launcher/icon.m -o dist/standalone/icon
(cd dist/standalone && ./icon && iconutil -c icns Enhanced.iconset -o 'Codex Luma.app/Contents/Resources/Enhanced.icns')
clang -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 -DSTANDALONE -fobjc-arc -framework Cocoa -Fdist/sparkle -framework Sparkle -Wl,-rpath,@executable_path/../Frameworks -framework ServiceManagement launcher/{main,update,settings}.m -o "$contents/MacOS/CodexLuma"
helper="$contents/Library/LoginItems/Luma Helper.app"
mkdir -p "$helper/Contents/MacOS" "$helper/Contents/Resources"
cp locales/en.json "$contents/Resources/"
cp locales/en.json "$helper/Contents/Resources/"
clang -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 -fobjc-arc -framework Cocoa launcher/helper.m -o "$helper/Contents/MacOS/LumaHelper"
hp="$helper/Contents/Info.plist"
cp launcher/Info.plist "$hp"
plutil -replace CFBundleIdentifier -string io.github.asf5662004.codex-luma.helper "$hp"
plutil -replace CFBundleExecutable -string LumaHelper "$hp"
plutil -replace CFBundleName -string "Luma Helper" "$hp"
plutil -replace CFBundleDisplayName -string "Luma Helper" "$hp"
plutil -replace CFBundleShortVersionString -string "$version" "$hp"
plutil -replace CFBundleVersion -string "$version" "$hp"
mkdir -p "$helper/Contents/Resources"
cp "$res/Enhanced.icns" "$helper/Contents/Resources/"
cp launcher/Info.plist "$plist"
plutil -replace CFBundleShortVersionString -string "$version" "$plist"
plutil -replace CFBundleVersion -string "$version" "$plist"
plutil -insert LSMinimumSystemVersion -string 12.0 "$plist"
plutil -insert SUEnableAutomaticChecks -bool YES "$plist"
plutil -insert SUAllowsAutomaticUpdates -bool NO "$plist"
plutil -insert SUFeedURL -string https://github.com/asf5662004/codex-luma/releases/latest/download/appcast.xml "$plist"
plutil -insert SUPublicEDKey -string "${LUMA_TEST_PUBLIC_KEY:-a8ErVds7uGivAezfVJ+mRicsUFAx0xvDiHJmYMa7Iqo=}" "$plist"
if [[ -n ${LUMA_SIGN_ID:-} ]]; then
  sign=(codesign --force --sign "$LUMA_SIGN_ID" --options runtime --timestamp)
  framework="$contents/Frameworks/Sparkle.framework"
  base="$framework/Versions/B"
  for target in "$base"/XPCServices/*.xpc "$base/Autoupdate" "$base/Updater.app" "$framework" "$helper" "$app"; do
    "${sign[@]}" "$target"
  done
else
  codesign --force --sign - "$helper"
  codesign --force --sign - "$app"
fi
codesign --verify --deep --strict "$app"
