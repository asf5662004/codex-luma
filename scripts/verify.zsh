#!/bin/zsh
set -euo pipefail
cd "${0:A:h:h}"
mode=${1:-release}
[[ $mode == test || $mode == release ]] || exit 2
out="$PWD/dist/$mode"
version=$(node -p 'require("./package.json").version')
name=Codex-Luma-$version
(cd "$out" && shasum -a 256 -c SHA256SUMS.txt)
tmp=$(mktemp -d "$PWD/dist/verify.XXXXXX")
mount="$tmp/image"
cleanup(){
  if [[ -d "$mount/Codex Luma.app" ]]; then hdiutil detach "$mount" || return 1; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
mkdir "$mount"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$out/$name.dmg"
[[ $(readlink "$mount/Applications") == /Applications ]]
ditto "$mount/Codex Luma.app" "$tmp/Codex Luma.app"
ditto -x -k "$out/$name.zip" "$tmp/unpacked"
app="$tmp/Codex Luma.app"
diff --no-dereference -qr "$app" "$tmp/unpacked/Codex Luma.app"
plist="$app/Contents/Info.plist"
[[ $(plutil -extract CFBundleShortVersionString raw "$plist") == "$version" ]]
! plutil -extract LumaSourcePath raw "$plist" >/dev/null 2>&1 || exit 1
[[ $(plutil -extract SUEnableAutomaticChecks raw "$plist") == true ]]
[[ $(plutil -extract SUAllowsAutomaticUpdates raw "$plist") == false ]]
[[ $(plutil -extract SUFeedURL raw "$plist") == https://github.com/asf5662004/codex-luma/releases/latest/download/appcast.xml ]]
archs=$(lipo -archs "$app/Contents/MacOS/CodexLuma")
[[ $archs == *arm64* && $archs == *x86_64* ]]
codesign --verify --deep --strict "$app"
helper="$app/Contents/Library/LoginItems/Luma Helper.app"
codesign --verify --strict "$helper"
[[ $(plutil -extract LSUIElement raw "$helper/Contents/Info.plist") == true ]]
[[ $(plutil -extract CFBundleShortVersionString raw "$helper/Contents/Info.plist") == "$version" ]]
[[ -x "$helper/Contents/MacOS/LumaHelper" ]]
[[ $(plutil -extract CFBundleIconFile raw "$helper/Contents/Info.plist") == Enhanced.icns ]]
cmp "$app/Contents/Resources/Enhanced.icns" "$helper/Contents/Resources/Enhanced.icns"
key=$(plutil -extract SUPublicEDKey raw "$plist")
node scripts/verify-update.mjs "$out" "$version" "$key"
if [[ $mode == release ]]; then
  xcrun stapler validate "$out/$name.dmg"
  xcrun stapler validate "$app"
  spctl --assess --type execute --verbose "$app"
fi
[[ $(plutil -extract CFBundleIdentifier raw "$helper/Contents/Info.plist") == io.github.asf5662004.codex-luma.helper ]]
helper_archs=$(lipo -archs "$helper/Contents/MacOS/LumaHelper")
[[ $helper_archs == *arm64* && $helper_archs == *x86_64* ]]
HOME="$tmp" "$app/Contents/MacOS/CodexLuma" --verify-helper | grep -Fx LUMA_MENU_VERIFIED
HOME="$tmp" "$app/Contents/MacOS/CodexLuma" --verify-updater
if [[ -x /Applications/ChatGPT.app/Contents/Resources/node ]]; then
  (cd "$tmp" && HOME="$tmp" PATH=/usr/bin:/bin:/usr/sbin:/sbin "$app/Contents/MacOS/CodexLuma" --preflight)
  [[ -d "$tmp/Library/Application Support/Codex Luma" ]]
  codesign --verify --deep --strict "$app"
else
  echo 'Codex client unavailable, skipping host preflight'
fi
echo "Verified $mode $version"
