#!/bin/zsh
# 本机源码启动器，独立于安装版及其更新机制。
set -eu
cd "${0:A:h:h}"
bundle="$HOME/Applications/Codex Luma DEV.app"
identifier=io.github.asf5662004.codex-luma.dev
helper="$bundle/Contents/Library/LoginItems/Luma Helper.app"
if [[ -e "$bundle" && "$(plutil -extract CFBundleIdentifier raw "$bundle/Contents/Info.plist")" != "$identifier" ]]; then
  echo "目标目录已有其他应用，停止构建" >&2
  exit 1
fi
version=$(node -p 'require("./package.json").version')
for target in "$bundle" "$helper"; do
  mkdir -p "$target/Contents/"{MacOS,Resources}
  cp locales/en.json "$target/Contents/Resources/"
  plist="$target/Contents/Info.plist"
  cp launcher/Info.plist "$plist"
  cp "dist/Codex Luma.app/Contents/Resources/Enhanced.icns" "$target/Contents/Resources/"
  plutil -replace CFBundleShortVersionString -string "$version" "$plist"
  plutil -replace CFBundleVersion -string "$version" "$plist"
  if [[ "$target" == "$bundle" ]]; then
    plutil -insert LumaSourcePath -string "$PWD" "$plist"
    name="Codex Luma DEV"
    executable=CodexLuma
    clang -DLUMA_DEV -fobjc-arc -framework Cocoa launcher/main.m launcher/settings.m -o "$target/Contents/MacOS/$executable"
  else
    identifier="$identifier.helper"
    name="Luma Helper DEV"
    executable=LumaHelper
    clang -DLUMA_DEV -fobjc-arc -framework Cocoa launcher/helper.m -o "$target/Contents/MacOS/$executable"
  fi
  plutil -replace CFBundleIdentifier -string "$identifier" "$plist"
  plutil -replace CFBundleExecutable -string "$executable" "$plist"
  plutil -replace CFBundleName -string "$name" "$plist"
  plutil -replace CFBundleDisplayName -string "$name" "$plist"
done
codesign --force --sign - "$helper"
codesign --force --sign - "$bundle"
codesign --verify --deep --strict "$bundle"
