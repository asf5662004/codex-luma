#!/bin/zsh -f
print '请在官方授权页面输入终端显示的一次性设备码，不要转发给他人。'
exec /Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex login --device-auth
