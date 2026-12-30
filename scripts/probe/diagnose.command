#!/bin/zsh
set -eu
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
if [[ $(id -u) != 502 || $(id -un) != lumatest || $(stat -f %Su /dev/console) != lumatest ]]; then
  echo '请在 Luma Test 桌面执行。'
  exit 1
fi
app='/Applications/Codex Luma.app'
domain=io.github.asf5662004.codex-luma.startup
log=$(mktemp "$HOME/Public/Luma-status.XXXXXX")
chmod 644 "$log"
report(){ echo "$1" | tee -a "$log"; }
enabled(){ defaults read "$domain" enabled 2>/dev/null || echo unset; }
helper(){ ps -axo uid=,comm= | grep -Eq '^[[:space:]]*502 +/Applications/Codex Luma.app/Contents/Library/LoginItems/Luma Helper.app/Contents/MacOS/LumaHelper$'; }
report "启动设置：$(enabled)；助手运行：$(helper && echo yes || echo no)"
report '请在弹窗中勾选「打开 Codex 时加载增强」，点击保存。登录项可暂不勾选。'
open -n -W "$app" --args --settings
sleep 2
report "保存后设置：$(enabled)；助手运行：$(helper && echo yes || echo no)"
if [[ $(enabled) != 1 ]]; then report '未开启监听。'; exit 2; fi
if ! helper; then report '设置已打开，但助手没有运行。'; exit 3; fi
report '请直接点击官方 Codex 图标，出现提示后选择「重启并加载」。脚本最多等待 120 秒。'
for i in {1..60}; do
  if ! helper; then report '助手已退出。'; exit 4; fi
  if [[ $(stat -f %Su /dev/console) != lumatest ]]; then exit 5; fi
  if [[ -f "$HOME/Library/Application Support/Codex Luma/.watch" ]] && /Applications/ChatGPT.app/Contents/Resources/node "$app/Contents/Resources/engine/session.mjs" check 2>/dev/null | grep -q '阅读引擎已启用'; then
    report '检测到测试账号的阅读引擎已启用。请核对设置入口。';exit 0
  fi
  sleep 2
done
report '超时，未确认阅读引擎。'
