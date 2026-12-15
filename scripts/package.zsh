#!/bin/zsh
set -euo pipefail
cd "${0:A:h:h}"
mode=${1:?test or release}
update_key=${LUMA_ED_KEY:-}
unset LUMA_ED_KEY
version=$(node -p 'require("./package.json").version')
name="Codex-Luma-$version"
out="dist/$mode"
app="dist/standalone/Codex Luma.app"
account=io.github.asf5662004.codex-luma
case "$mode" in
  release)
    unset LUMA_TEST_PUBLIC_KEY
    : "${LUMA_SIGN_ID:?Developer ID Application required}"
    : "${LUMA_NOTARY_PROFILE:?Notary keychain profile required}"
    security find-identity -v -p codesigning | grep -F 'Developer ID Application:' | grep -Fq "$LUMA_SIGN_ID" || exit 1
    ;;
  test)
    unset LUMA_SIGN_ID
    # A disposable key prevents test archives from being trusted by production clients.
    pair=$(node -e 'const pair=require("node:crypto").generateKeyPairSync("ed25519")
      for(const [key,type] of [[pair.privateKey,"pkcs8"],[pair.publicKey,"spki"]])
        console.log(key.export({type,format:"der"}).subarray(-32).toString("base64"))')
    update_key=${pair%%$'\n'*}
    export LUMA_TEST_PUBLIC_KEY=${pair##*$'\n'}
    ;;
  *) exit 2 ;;
esac
zsh scripts/standalone.zsh
mkdir -p "$out"
stage=$(mktemp -d "$out/.package.XXXXXX")
trap 'rm -rf "$stage"' EXIT
notarize(){
  xcrun notarytool submit "$1" --keychain-profile "$LUMA_NOTARY_PROFILE" --wait --output-format plist > "$stage/result.plist"
  [[ $(plutil -extract status raw "$stage/result.plist") == Accepted ]] || { plutil -p "$stage/result.plist"; exit 1; }
  xcrun stapler staple "$2"
  xcrun stapler validate "$2"
}
if [[ $mode == release ]]; then
  ditto -c -k --keepParent "$app" "$stage/notary.zip"
  notarize "$stage/notary.zip" "$app"
  rm "$stage/notary.zip"
fi
ditto -c -k --keepParent "$app" "$stage/$name.zip"
prefix="https://github.com/asf5662004/codex-luma/releases/download/v$version/"
cp "releases/$version.html" "$stage/$name.html"
opts=(--maximum-deltas 0 --download-url-prefix "$prefix" --embed-release-notes)
if [[ -n $update_key ]]; then
  print -r -- "$update_key" | dist/sparkle/bin/generate_appcast --ed-key-file - "${opts[@]}" "$stage"
else
  [[ $(dist/sparkle/bin/generate_keys --account "$account" -p) == $(plutil -extract SUPublicEDKey raw "$app/Contents/Info.plist") ]]
  dist/sparkle/bin/generate_appcast --account "$account" "${opts[@]}" "$stage"
fi
clang -fobjc-arc -framework Cocoa launcher/background.m -o dist/background
dist/background
if [[ ! -x dist/dmg-env/bin/dmgbuild ]]; then
  python3 -m venv dist/dmg-env
  dist/dmg-env/bin/pip install dmgbuild==2.0.0 ds_store==1.3.4 mac_alias==2.2.4
fi
dist/dmg-env/bin/dmgbuild -s scripts/dmg.py "Codex Luma" "$stage/$name.dmg"
if [[ $mode == release ]]; then
  codesign --sign "$LUMA_SIGN_ID" --timestamp "$stage/$name.dmg"
  notarize "$stage/$name.dmg" "$stage/$name.dmg"
fi
(cd "$stage" && shasum -a 256 "$name.dmg" "$name.zip" appcast.xml > SHA256SUMS.txt)
mv "$stage"/{"$name.dmg","$name.zip",appcast.xml,SHA256SUMS.txt} "$out/"
