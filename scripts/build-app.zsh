#!/bin/zsh
set -eu
cd "${0:A:h:h}"
node_bin="${LUMA_NODE:-node}"
"$node_bin" theme/rebuild.mjs
root="${LUMA_SOURCE:-$PWD}"
bundle="$PWD/dist/Codex Luma.app"
mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources" dist/Enhanced.iconset
clang -fobjc-arc -framework Cocoa launcher/main.m -o "$bundle/Contents/MacOS/CodexLuma"
clang -fobjc-arc -framework Cocoa launcher/icon.m -o dist/icon
(cd dist && ./icon && iconutil -c icns Enhanced.iconset -o "$bundle/Contents/Resources/Enhanced.icns")
cp locales/en.json "$bundle/Contents/Resources/"
cp launcher/Info.plist "$bundle/Contents/Info.plist"
plutil -insert LumaSourcePath -string "$root" "$bundle/Contents/Info.plist"
plutil -replace CFBundleShortVersionString -string "$("$node_bin" -p 'require("./package.json").version')" "$bundle/Contents/Info.plist"
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"
