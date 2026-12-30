#!/bin/zsh
set -euo pipefail
cd "${0:A:h:h:h}"
target=$(mktemp -d /Users/Shared/LumaProbe.XXXXXX)
mkdir -p "$target/scripts/probe"
cp scripts/probe/run.command "$target/开始验证.command"
chmod 755 "$target/开始验证.command"
cp runtime.mjs startup.mjs "$target/"
cp scripts/probe/check.mjs "$target/scripts/probe/"
clang -fobjc-arc -framework Cocoa scripts/probe/launch.m -o "$target/scripts/probe/probe-launch"
ditto "dist/standalone/Codex Luma.app" "$target/scripts/probe/Codex Luma.app"
codesign --verify --strict --deep "$target/scripts/probe/Codex Luma.app"
chmod 755 "$target"
echo "$target"
