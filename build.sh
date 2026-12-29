#!/bin/sh
# Builds dist/nyt-games-library-pass-<version>-{firefox,chrome}.zip
set -eu
cd "$(dirname "$0")"

version() { sed -n 's/^  "version": "\(.*\)",$/\1/p' "$1"; }
V=$(version manifest.json)
if [ -z "$V" ] || [ "$V" != "$(version chrome/manifest.json)" ]; then
  echo "manifest.json and chrome/manifest.json must have the same version" >&2
  exit 1
fi

SHARED="background.js compat.js content.js favicon.js icon.js toast.js options.html options.js icons README.txt"
OUT="$PWD/dist"
rm -rf "$OUT"
mkdir -p "$OUT/firefox" "$OUT/chrome"
for target in firefox chrome; do
  cp -R $SHARED "$OUT/$target/"
done
cp manifest.json "$OUT/firefox/"
cp chrome/manifest.json chrome/service-worker.js "$OUT/chrome/"

for target in firefox chrome; do
  (cd "$OUT/$target" && zip -qr -X "../nyt-games-library-pass-$V-$target.zip" . -x '.*' '*/.*')
done
ls "$OUT"/*.zip
