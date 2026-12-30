#!/bin/zsh
set -eu
cd "${0:A:h}"
if [[ $(id -u) != 502 || $(id -un) != lumatest || $(stat -f %Su /dev/console) != lumatest ]]; then
  echo '仅允许在 Luma Test 桌面执行。'
  exit 1
fi
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
echo '仅用于空闲测试账号。会正常退出本次启动的 Codex 一次，再打开增强版。不要在测试期间输入内容。'
echo '按回车运行 A 自动切换，输入 B 运行确认模式，其他输入取消。'
read -r answer
case "$answer" in
  '') mode=auto ;;
  B|b) mode=ask ;;
  *) exit 0 ;;
esac
/Applications/ChatGPT.app/Contents/Resources/node ./scripts/probe/check.mjs "$mode"
