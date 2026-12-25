#!/bin/zsh -f
read -q 'answer?这会退出本机 Codex 共用的官方账号，确认退出？[y/N] ' || exit 0
print
exec /Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex logout
