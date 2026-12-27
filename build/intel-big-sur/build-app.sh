#!/bin/bash
# Trial only. Packages Spritz for Intel Macs on macOS 11, from what build-media.sh made.
#   build/intel-big-sur/build-app.sh <prefix> <work folder>
# Run in a checkout made for this: it changes the add-ons' build files in place (the normal build is for macOS 12 and
# Homebrew's libmpv) and puts an older Electron in node_modules. Electron 38 and later need macOS 12.
set -euo pipefail
PREFIX="$1"; WORK="$2"; ELECTRON=37.10.3
cd "$(dirname "$0")/../.."
export MACOSX_DEPLOYMENT_TARGET=11.0

npm ci --ignore-scripts
npm install --no-save --ignore-scripts "electron@$ELECTRON"
node node_modules/electron/install.js
[ "$(node -p "require('electron/package.json').version")" = "$ELECTRON" ]

# Its ready-made copies need macOS 12. Its only user (random-access-file) does without it when it is missing.
rm -rf node_modules/fs-native-extensions/prebuilds/darwin-*

echo "==== torrent component: its ready-made x64 binary needs macOS 15"
NDC="$WORK/node-datachannel"
rm -rf "$NDC"; cp -R node_modules/node-datachannel "$NDC"; mkdir -p "$NDC/node_modules"; cp -R node_modules/node-addon-api "$NDC/node_modules/"
(cd "$NDC" && npx --yes cmake-js@7.3.1 build --CDCMAKE_OSX_DEPLOYMENT_TARGET=11.0 --CDOPENSSL_ROOT_DIR="$PREFIX" --CDCMAKE_POLICY_VERSION_MINIMUM=3.5) > "$WORK/ndc.log" 2>&1 || { tail -60 "$WORK/ndc.log"; exit 1; }
mkdir -p node_modules/node-datachannel/build/Release
cp "$NDC/build/Release/node_datachannel.node" node_modules/node-datachannel/build/Release/

echo "==== add-ons"
sed -i '' "s#/opt/homebrew/opt/mpv#$PREFIX#g" native/mpv/binding.gyp
sed -i '' -e 's/"MACOSX_DEPLOYMENT_TARGET": "12.0"/"MACOSX_DEPLOYMENT_TARGET": "11.0"/' -e 's/"-fexceptions", "-ObjC++"/"-fexceptions", "-ObjC++", "-Werror=unguarded-availability", "-Werror=unguarded-availability-new"/' native/*/binding.gyp
for d in native/mpv native/airplay native/nowplaying; do
  grep -q '"11.0"' "$d/binding.gyp"
  (cd "$d" && npx node-gyp rebuild --target="$ELECTRON" --arch=x64 --dist-url=https://electronjs.org/headers)
done
sed "s#^PREFIX='/opt/homebrew'#PREFIX='$PREFIX'#" build/bundle-dylibs.sh > "$WORK/bundle-dylibs.sh"
bash "$WORK/bundle-dylibs.sh" "$WORK/mpvstage" native/mpv/build/Release/mpv_render.node
cp -R "$WORK/mpvstage/" native/mpv/build/Release/

echo "==== helper programs"
mkdir -p bin; cp "$PREFIX/bin/ffmpeg" "$PREFIX/bin/ffprobe" bin/; chmod u+w bin/*
Y=https://github.com/yt-dlp/yt-dlp/releases/latest/download
curl -sfL --retry 3 -o bin/yt-dlp "$Y/yt-dlp_macos"
curl -sfL --retry 3 "$Y/SHA2-256SUMS" | awk '$2=="yt-dlp_macos"{print $1"  bin/yt-dlp"}' | shasum -a 256 -c -
chmod +x bin/yt-dlp

echo "==== package"
npm install -g @webos-tools/cli >/dev/null
node build/package-receiver.js
node build/collect-licenses.js
mkdir -p dist-licenses/media-libraries
cp "$WORK/SOURCES.txt" dist-licenses/media-libraries/
for d in "$WORK"/src/*/; do
  for f in "$d"LICENSE* "$d"COPYING* "$d"Copyright "$d"LICENSE.TXT; do [ -f "$f" ] && cp "$f" "dist-licenses/media-libraries/$(basename "$d")-$(basename "$f")"; done
done || true
node build/preflight-dist.js
node build/check-torrent-runtime.js
npx electron-builder --mac dmg --x64 --publish never -c.npmRebuild=false -c.mac.minimumSystemVersion=11.0 \
  -c.dmg.artifactName='Spritz-TRIAL-intel-macos11.${ext}'
node -e "
const p = require('./build/verify-package.js').verify(require('path').resolve('dist/mac/Spritz.app'));
for (const x of p) console.error('  ✗ ' + x.what + '\n    → ' + x.fix);
if (p.length) process.exit(1); console.log('package verified, macOS 11.0, x64');"
# verify-package.js looks for Homebrew's Apple Silicon folder only. On this Mac Homebrew is in /usr/local.
# (Electron's libEGL and libGLESv2 name themselves ./lib….)
LEAKS=$(find dist/mac/Spritz.app -type f \( -name '*.dylib' -o -name '*.node' -o -perm -u+x \) -print0 | while IFS= read -r -d '' f; do
  { otool -L "$f" 2>/dev/null || true; } | awk -v f="$f" '/^[[:space:]]/ && $1 !~ /^(\/usr\/lib\/|\/System\/|@rpath\/|@loader_path\/|@executable_path\/|\.\/lib(EGL|GLESv2)\.dylib$)/ {print f": "$1}'
done)
[ -z "$LEAKS" ] || { echo "taken from outside the app:"; echo "$LEAKS"; exit 1; }
