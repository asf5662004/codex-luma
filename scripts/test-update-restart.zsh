#!/bin/zsh
set -eu
cd "${0:A:h:h}"
tmp=$(mktemp -d "$PWD/dist/update-test.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
clang -fobjc-arc -Fdist/sparkle -framework Cocoa -framework Sparkle \
  -Wl,-rpath,"$PWD/dist/sparkle" tests/update-restart.m -o "$tmp/test"
"$tmp/test"
