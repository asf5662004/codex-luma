#!/bin/zsh
cd -- "${0:A:h}" || exit 1
exec /Applications/ChatGPT.app/Contents/Resources/node session.mjs check
