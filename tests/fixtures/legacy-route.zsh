#!/bin/zsh -f
# DEV only. Never pass credentials as arguments or fall back to the default provider.
set -eu
cli=/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex
home=${CODEX_HOME:-$HOME/.codex}
for arg in "$@"; do
  case "$arg" in
    (model_provider=*|model_providers.*|openai_base_url=*|--profile|-p|--oss)
      print -u2 'Luma DEV: conflicting model routing option'; exit 64;;
  esac
done
export LUMA_CLIPROXY_KEY="$(<"$home/cliproxyapi.key")"
[[ -n "$LUMA_CLIPROXY_KEY" && "$LUMA_CLIPROXY_KEY" != *[[:space:]]* ]] || { print -u2 'Luma DEV: missing proxy key'; exit 78; }
base='https://proxy.invalid/v1'
# An explicit built-in provider must fail locally, never send a ChatGPT bearer to the gateway.
deny='file:///dev/null'
req_auth=false
if [[ -r "$home/auth.json" ]]; then
  auth_json="$(<"$home/auth.json")"
  if [[ "$auth_json" == *'"auth_mode"'*'"chatgpt"'* && "$auth_json" =~ '"access_token"[[:space:]]*:[[:space:]]*"[^"]+' ]]; then
    req_auth=true
  fi
fi
exec "$cli" \
  -c 'model_provider="luma_cliproxyapi"' \
  -c "model_providers.luma_cliproxyapi={name=\"CLIProxyAPI\",base_url=\"$base\",wire_api=\"responses\",requires_openai_auth=$req_auth,env_key=\"LUMA_CLIPROXY_KEY\",request_max_retries=1,stream_max_retries=1}" \
  -c "model_providers.api={name=\"Disabled\",base_url=\"$deny\",wire_api=\"responses\",env_key=\"LUMA_DISABLED_PROVIDER\"}" \
  -c "openai_base_url=\"$deny\"" \
  -c "experimental_realtime_ws_base_url=\"http://127.0.0.1:0/v1\"" \
  -c "experimental_realtime_webrtc_call_base_url=\"http://127.0.0.1:0/v1\"" \
  -c 'shell_environment_policy.exclude=["LUMA_CLIPROXY_KEY"]' \
  -c "model_catalog_json=\"$home/model-catalog.json\"" \
  -c 'model="test-model"' "$@"
