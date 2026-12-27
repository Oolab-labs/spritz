#!/bin/bash
# Trial only. Builds libmpv, ffmpeg and ffprobe for Intel Macs on macOS 11 (Big Sur), from pinned sources.
#
#   build/intel-big-sur/build-media.sh <work folder> <prefix>
#
# Homebrew's libraries are built for the macOS of the machine they are on, and Homebrew no longer supports macOS 11,
# so everything is built here with a deployment target of 11.0. Two things keep it honest:
#   - calls newer than macOS 11 without a check around them are compile errors, not a crash on the old Mac;
#   - nothing is taken from Homebrew's prefix (/usr/local on Intel, which clang searches by itself): features are
#     switched on by name, and the result is checked at the end.
# Each source is fetched by commit and kept, with what it was built with, for whoever gets the binaries.
set -euo pipefail
WORK="$1"; PREFIX="$2"
mkdir -p "$WORK/src" "$PREFIX"
export MACOSX_DEPLOYMENT_TARGET=11.0
export PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig"
export PATH="$PREFIX/bin:$PATH"
JOBS=$(sysctl -n hw.ncpu)
GUARD="-Werror=unguarded-availability -Werror=unguarded-availability-new"
export CFLAGS="-O2 -I$PREFIX/include $GUARD" CXXFLAGS="-O2 -I$PREFIX/include $GUARD" OBJCFLAGS="-O2 -I$PREFIX/include $GUARD" LDFLAGS="-L$PREFIX/lib"

# get <name> <url> <commit> [the submodules it needs]
get() {
  local N="$1"
  echo "::group::source $1"
  if [ ! -d "$WORK/src/$1" ]; then
    git init -q "$WORK/src/$1"
    git -C "$WORK/src/$1" fetch -q --depth 1 "$2" "$3"
    git -C "$WORK/src/$1" checkout -q FETCH_HEAD
    echo "$1 $2 $3" >> "$WORK/SOURCES.txt"
    [ "$(git -C "$WORK/src/$1" rev-parse HEAD)" = "$3" ] || { echo "wrong commit for $1" >&2; exit 1; }
    shift 3; [ $# = 0 ] || git -C "$WORK/src/$N" submodule update -q --init --depth 1 "$@"
  fi
  echo "::endgroup::"
}
say() { echo; echo "==== $1"; }
mes() { # mes <name> [options]: a static library with meson
  local n="$1"; shift; say "$n"
  (cd "$WORK/src/$n" && meson setup _b --prefix="$PREFIX" --libdir=lib --buildtype=release --default-library=static --wrap-mode=nodownload "$@" && ninja -C _b -j"$JOBS" install) > "$WORK/$n.log" 2>&1 || { tail -80 "$WORK/$n.log"; exit 1; }
}
cm() { # cm <name> <source subfolder> <build folder> [options]
  local n="$1" s="$2" b="$3"; shift 3; say "$n ($b)"
  cmake -S "$WORK/src/$n/$s" -B "$WORK/$b" -DCMAKE_INSTALL_PREFIX="$PREFIX" -DCMAKE_BUILD_TYPE=Release -DCMAKE_OSX_DEPLOYMENT_TARGET=11.0 \
    -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DBUILD_SHARED_LIBS=OFF "$@" > "$WORK/$b.log" 2>&1 && cmake --build "$WORK/$b" -j"$JOBS" >> "$WORK/$b.log" 2>&1 || { tail -80 "$WORK/$b.log"; exit 1; }
}
run() { local n="$1"; shift; "$@" >> "$WORK/$n.log" 2>&1 || { tail -80 "$WORK/$n.log"; exit 1; }; }

get openssl https://github.com/openssl/openssl c1eeb9406b6142148f267594197d853403d10208        # 3.5.4
get freetype https://github.com/freetype/freetype 526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b     # 2.14.1
get fribidi https://github.com/fribidi/fribidi 68162babff4f39c4e2dc164a5e825af93bda9983        # 1.0.16
get harfbuzz https://github.com/harfbuzz/harfbuzz 0426759f2b03e479495e987608f10e0866e70180     # 12.2.0
get libass https://github.com/libass/libass bbb3c7f1570a4a021e52683f3fbdf74fe492ae84           # 0.17.4
get dav1d https://github.com/videolan/dav1d c720f4d3556a01916324aea155555d3efba842e8           # 1.5.2
get zimg https://github.com/sekrit-twc/zimg f819b14e8f39d1282400b0d9543e8ef73c1b2bbd           # 3.0.6
get x264 https://github.com/mirror/x264 31e19f92f00c7003fa115047ce50978bc98c3a0d               # stable
get x265 https://bitbucket.org/multicoreware/x265_git 1d117bed4747758b51bd2c124d738527e30392cb # 4.1
get libplacebo https://github.com/haasn/libplacebo 3188549fba13bbdf3a5a98de2a38c2e71f04e21e 3rdparty/glad 3rdparty/jinja 3rdparty/markupsafe 3rdparty/fast_float 3rdparty/Vulkan-Headers # 7.351.0
get ffmpeg https://github.com/FFmpeg/FFmpeg 239f2c733de417201d7ad3b3b8b0d9b63285b2b1           # 8.1.1
get mpv https://github.com/mpv-player/mpv 41f6a645068483470267271e1d09966ca3b9f413             # 0.41.0
if [ ! -d "$WORK/src/uchardet" ]; then
  U=https://www.freedesktop.org/software/uchardet/releases/uchardet-0.0.8.tar.xz H=e97a60cfc00a1c147a674b097bb1422abd9fa78a2d9ce3f3fdcc2e78a34ac5f0
  curl -sfL --retry 3 -o "$WORK/uchardet.tar.xz" "$U"; echo "$H  $WORK/uchardet.tar.xz" | shasum -a 256 -c -
  mkdir -p "$WORK/src/uchardet"; tar xf "$WORK/uchardet.tar.xz" -C "$WORK/src/uchardet" --strip-components 1; echo "uchardet $U sha256:$H" >> "$WORK/SOURCES.txt"
fi
# The sources as they came, before anything is built in them.
[ -f "$WORK/sources.tar.gz" ] || (cp "$0" "$WORK/build-media.sh"; cd "$WORK" && tar --exclude .git -czf sources.tar.gz SOURCES.txt build-media.sh src)

say openssl
(cd "$WORK/src/openssl"; run openssl ./Configure darwin64-x86_64-cc no-shared no-tests no-docs no-apps --prefix="$PREFIX" --libdir=lib --openssldir=/etc/ssl; run openssl make -j"$JOBS"; run openssl make install_sw)
mes freetype -Dharfbuzz=disabled -Dpng=disabled -Dbrotli=disabled -Dbzip2=disabled -Dzlib=system -Dtests=disabled
mes fribidi -Ddocs=false -Dtests=false -Dbin=false
mes harfbuzz -Dauto_features=disabled -Dfreetype=enabled -Dtests=disabled -Ddocs=disabled -Dutilities=disabled
mes libass -Dauto_features=disabled -Dcoretext=enabled -Dasm=enabled -Drequire-system-font-provider=true
mes dav1d -Denable_tools=false -Denable_tests=false
say zimg
(cd "$WORK/src/zimg"; run zimg ./autogen.sh; run zimg ./configure --prefix="$PREFIX" --disable-shared --enable-static; run zimg make -j"$JOBS" install)
say x264
(cd "$WORK/src/x264"; run x264 ./configure --prefix="$PREFIX" --enable-static --enable-pic --disable-cli --disable-lavf --disable-swscale --disable-ffms --disable-gpac --disable-lsmash; run x264 make -j"$JOBS" install)
# x265 in 8 and 10 bits, in one library. CMake 4 refuses its oldest compatibility settings; with the new ones the compiler
# is called AppleClang, which x265 has to be told is Clang. It writes its pkg-config file only when it finds a tag.
git -C "$WORK/src/x265" tag -f 4.1 >/dev/null
sed -i '' 's/if(${CMAKE_CXX_COMPILER_ID} STREQUAL "Clang")/if(CMAKE_CXX_COMPILER_ID MATCHES "Clang")/' "$WORK/src/x265/source/CMakeLists.txt"
grep -q 'CMAKE_CXX_COMPILER_ID MATCHES "Clang"' "$WORK/src/x265/source/CMakeLists.txt"
sed -i '' -E 's/cmake_policy\(SET (CMP0025|CMP0054) OLD\)/cmake_policy(SET \1 NEW)/' "$WORK/src/x265/source/CMakeLists.txt"
cm x265 source x265-10 -DENABLE_SHARED=OFF -DENABLE_CLI=OFF -DHIGH_BIT_DEPTH=ON -DEXPORT_C_API=OFF
mkdir -p "$WORK/x265-8"; cp "$WORK/x265-10/libx265.a" "$WORK/x265-8/libx265_main10.a"
cm x265 source x265-8 -DENABLE_SHARED=OFF -DENABLE_CLI=OFF -DEXTRA_LIB="x265_main10.a" -DEXTRA_LINK_FLAGS=-L. -DLINKED_10BIT=ON
(cd "$WORK/x265-8"; mv libx265.a libx265_main.a; libtool -static -o libx265.a libx265_main.a libx265_main10.a 2>/dev/null; run x265-8 cmake --install .)
[ -f "$PREFIX/lib/pkgconfig/x265.pc" ]
cm uchardet . uchardet-b -DBUILD_BINARY=OFF -DBUILD_STATIC=ON; run uchardet-b cmake --install "$WORK/uchardet-b"
mes libplacebo -Dauto_features=disabled -Dopengl=enabled -Dvulkan=disabled -Ddemos=false -Dtests=false

say ffmpeg
(cd "$WORK/src/ffmpeg"
 run ffmpeg ./configure --prefix="$PREFIX" --cc=clang --disable-shared --enable-static --pkg-config-flags=--static --disable-autodetect \
   --enable-gpl --enable-version3 --enable-pthreads --enable-zlib --enable-bzlib --enable-iconv \
   --enable-videotoolbox --enable-audiotoolbox --enable-openssl \
   --enable-libass --enable-libfreetype --enable-libfribidi --enable-libharfbuzz --enable-libzimg \
   --enable-libx264 --enable-libx265 --enable-libdav1d --disable-ffplay --disable-doc --disable-debug \
   --extra-cflags="-I$PREFIX/include $GUARD" --extra-ldflags="-L$PREFIX/lib" --extra-libs="-lc++"
 run ffmpeg make -j"$JOBS"; run ffmpeg make install)

say mpv
# The two sound outputs need utils-mac.c, which mpv only builds with its own Cocoa window. b_lundef makes a missing symbol an
# error here, where mpv would leave it for the app to trip over.
sed -i '' "s#files('audio/out/ao_coreaudio_chmap.c',#files('osdep/utils-mac.c', 'audio/out/ao_coreaudio_chmap.c',#" "$WORK/src/mpv/meson.build"
grep -q "files('osdep/utils-mac.c', 'audio" "$WORK/src/mpv/meson.build"
(cd "$WORK/src/mpv" && LDFLAGS="$LDFLAGS -liconv -lc++ -lobjc -framework Foundation -framework CoreFoundation" meson setup _b --prefix="$PREFIX" --libdir=lib --buildtype=release --default-library=shared --prefer-static --wrap-mode=nodownload \
   -Dauto_features=disabled -Db_lundef=true -Dlibmpv=true -Dcplayer=false -Dgpl=true -Dbuild-date=false \
   -Dgl=enabled -Dplain-gl=enabled -Davfoundation=enabled -Dcoreaudio=enabled -Diconv=enabled -Duchardet=enabled -Dzimg=enabled -Dzlib=enabled \
   && ninja -C _b -j"$JOBS" install) > "$WORK/mpv.log" 2>&1 || { tail -100 "$WORK/mpv.log"; exit 1; }

# Homebrew's libraries name themselves by their full path, and build/bundle-dylibs.sh follows full paths.
install_name_tool -id "$PREFIX/lib/libmpv.2.dylib" "$PREFIX/lib/libmpv.2.dylib"

say "check"
bad=0
for f in "$PREFIX/bin/ffmpeg" "$PREFIX/bin/ffprobe" "$PREFIX/lib/libmpv.2.dylib"; do
  min=$(otool -l "$f" | awk '/LC_BUILD_VERSION|LC_VERSION_MIN_MACOSX/{s=1} s&&/minos|^ *version/{print $2; exit}')
  echo "$(basename "$f"): built for macOS $min, $(lipo -archs "$f")"
  [ "$min" = 11.0 ] || bad=1
  if otool -L "$f" | tail -n +2 | awk '{print $1}' | grep -vE "^(/usr/lib/|/System/|$PREFIX/lib/libmpv)"; then echo "  ^ not part of macOS"; bad=1; fi
done
if nm -um "$PREFIX/lib/libmpv.2.dylib" | grep "dynamically looked up"; then echo "  ^ missing from libmpv"; bad=1; fi
[ "$bad" = 0 ]
"$PREFIX/bin/ffmpeg" -hide_banner -version | head -3
