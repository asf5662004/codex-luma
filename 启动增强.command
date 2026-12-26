#!/bin/zsh
cd -- "${0:A:h}" || exit 1
if [[ ! -x 'dist/Codex Luma.app/Contents/MacOS/CodexLuma' ]]; then
  npm run build:app || exit 1
fi
exec /usr/bin/open -n 'dist/Codex Luma.app'
