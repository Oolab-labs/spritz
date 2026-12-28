#!/bin/bash
# Builds the media programs of the Windows app from pinned sources, on Linux, with the MinGW-w64 cross compiler:
# ffmpeg.exe, ffprobe.exe and libmpv-2.dll.
#
#   build/windows-media/build.sh <work folder> <output folder>
#
# Why not somebody's ready-made builds: they are GPL programs, and whoever passes one on has to offer the source it was
# made from. The builders of the ready-made ones do not record which revision of each library went in. Here every source
# is fetched by commit, and the output folder holds, beside the programs, all of them with this script (sources/), and
# the licence of each part (licenses/).
#
# What is left out is on purpose: only what Spritz uses is built in. docs/windows.md says how to run this.
set -euo pipefail
mkdir -p "$1" "$2"; WORK=$(cd "$1" && pwd); OUT=$(cd "$2" && pwd); HERE=$(cd "$(dirname "$0")" && pwd)
PREFIX="$WORK/prefix"; mkdir -p "$WORK/src" "$PREFIX/lib/pkgconfig"
T=x86_64-w64-mingw32
JOBS=$(nproc)
export PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig" PKG_CONFIG_PATH= SOURCE_DATE_EPOCH=1766880000
# Windows 10. A path of this machine in the programs helps nobody.
FLAGS="-O2 -D_WIN32_WINNT=0x0A00 -DWINVER=0x0A00 -I$PREFIX/include -ffile-prefix-map=$WORK=."
LINK="-L$PREFIX/lib -static -static-libgcc -static-libstdc++"

# get <name> <url> <commit> [submodules]
get() {
  local n="$1" d="$WORK/src/$1"
  grep -qsx "$1 $2 $3" "$WORK/SOURCES.txt" && [ -d "$d" ] && return 0
  rm -rf "$d"; git init -q "$d"
  git -C "$d" fetch -q --depth 1 "$2" "$3"; git -C "$d" checkout -q FETCH_HEAD
  [ "$(git -C "$d" rev-parse HEAD)" = "$3" ] || { echo "wrong commit for $n" >&2; exit 1; }
  echo "$1 $2 $3" >> "$WORK/SOURCES.txt"
  shift 3; [ $# = 0 ] || git -C "$d" submodule update -q --init --depth 1 "$@"
}
say() { echo "==== $1 ($(date -u +%T))"; }
run() { local n="$1"; shift; "$@" >> "$WORK/$n.log" 2>&1 || { tail -60 "$WORK/$n.log"; echo "failed: $n" >&2; exit 1; }; }
once() { [ ! -f "$WORK/$1.done" ]; }
done_() { touch "$WORK/$1.done"; }
mes() { # mes <name> [options]
  local n="$1"; shift; once "$n" || return 0; say "$n"; rm -rf "$WORK/src/$n/_b"
  run "$n" meson setup "$WORK/src/$n/_b" "$WORK/src/$n" --cross-file "$WORK/cross.ini" --prefix="$PREFIX" --libdir=lib --buildtype=release --default-library=static --wrap-mode=nodownload "$@"
  run "$n" ninja -C "$WORK/src/$n/_b" -j"$JOBS" install; done_ "$n"
}
cm() { # cm <build name> <source folder> [options]
  local n="$1" s="$2"; shift 2; once "$n" || return 0; say "$n"; rm -rf "$WORK/$n"
  run "$n" cmake -G Ninja -S "$WORK/src/$s" -B "$WORK/$n" -DCMAKE_TOOLCHAIN_FILE="$WORK/toolchain.cmake" -DCMAKE_INSTALL_PREFIX="$PREFIX" -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DBUILD_SHARED_LIBS=OFF "$@"
  run "$n" cmake --build "$WORK/$n" -j"$JOBS"; done_ "$n"
}

# -B: meson looks for a library without a pkg-config file (iconv) only where the compiler says it looks.
cat > "$WORK/cross.ini" <<INI
[binaries]
c = '$T-gcc-posix'
cpp = '$T-g++-posix'
ar = '$T-gcc-ar-posix'
strip = '$T-strip'
windres = '$T-windres'
dlltool = '$T-dlltool'
nasm = 'nasm'
pkg-config = 'pkg-config'
[built-in options]
c_args = [$(printf "'%s'," $FLAGS "-B$PREFIX/lib/")]
cpp_args = [$(printf "'%s'," $FLAGS "-B$PREFIX/lib/")]
c_link_args = [$(printf "'%s'," $LINK)]
cpp_link_args = [$(printf "'%s'," $LINK)]
[host_machine]
system = 'windows'
cpu_family = 'x86_64'
cpu = 'x86_64'
endian = 'little'
INI
cat > "$WORK/toolchain.cmake" <<CM
set(CMAKE_SYSTEM_NAME Windows)
set(CMAKE_SYSTEM_PROCESSOR x86_64)
set(CMAKE_C_COMPILER $T-gcc-posix)
set(CMAKE_CXX_COMPILER $T-g++-posix)
set(CMAKE_RC_COMPILER $T-windres)
set(CMAKE_C_FLAGS_INIT "$FLAGS")
set(CMAKE_CXX_FLAGS_INIT "$FLAGS")
set(CMAKE_FIND_ROOT_PATH $PREFIX /usr/$T)
set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
CM

say sources
get zlib https://github.com/madler/zlib da607da739fa6047df13e66a2af6b8bec7c2a498               # 1.3.2
get win-iconv https://github.com/win-iconv/win-iconv 70a279dcfe6318bbe63e019e33b3230b55c19762  # 0.0.11
get freetype https://github.com/freetype/freetype 526ec5c47b9ebccc4754c85ac0c0cdf7c85a5e9b     # 2.14.1
get fribidi https://github.com/fribidi/fribidi 68162babff4f39c4e2dc164a5e825af93bda9983        # 1.0.16
get harfbuzz https://github.com/harfbuzz/harfbuzz 0426759f2b03e479495e987608f10e0866e70180     # 12.2.0
get libass https://github.com/libass/libass bbb3c7f1570a4a021e52683f3fbdf74fe492ae84           # 0.17.4
get dav1d https://github.com/videolan/dav1d c720f4d3556a01916324aea155555d3efba842e8           # 1.5.2
get zimg https://github.com/sekrit-twc/zimg f819b14e8f39d1282400b0d9543e8ef73c1b2bbd           # 3.0.6
get x264 https://github.com/mirror/x264 31e19f92f00c7003fa115047ce50978bc98c3a0d               # stable
get x265 https://bitbucket.org/multicoreware/x265_git e444744c03978c1fb4e037168967020cf2648427 # 4.2
get shaderc https://github.com/google/shaderc b64fd42c4a2a9d501c47aca5d3571f7673a5e9cc         # 2026.4
get glslang https://github.com/KhronosGroup/glslang e1b562a8bed273a02f30b59b66a5d499793cede5   # these three as shaderc's DEPS names them
get spirv-tools https://github.com/KhronosGroup/SPIRV-Tools ef96ed763b43b59b33b31b362f09a02b729fa1c9
get spirv-headers https://github.com/KhronosGroup/SPIRV-Headers 04fd3caa1e8267e4d95c806cad901181728e1006
get spirv-cross https://github.com/KhronosGroup/SPIRV-Cross f11ba9f0b21ba8fc15153d50a2a1ae31ab1cf8f7 # sdk 1.4.363.0
get libplacebo https://github.com/haasn/libplacebo 275f7dea27924cdd34ab2e6c20e448b6bc4fab65 3rdparty/glad 3rdparty/jinja 3rdparty/markupsafe 3rdparty/fast_float 3rdparty/Vulkan-Headers # 7.387.0
get ffmpeg https://github.com/FFmpeg/FFmpeg 239f2c733de417201d7ad3b3b8b0d9b63285b2b1           # 8.1.1
get mpv https://github.com/mpv-player/mpv b0841e8c4d156b8403dc1876c4cbd9011eb583f3             # 0.42.0
if [ ! -d "$WORK/src/uchardet" ]; then # 0.0.8; its own site is the only place that has it
  U=https://www.freedesktop.org/software/uchardet/releases/uchardet-0.0.8.tar.xz H=e97a60cfc00a1c147a674b097bb1422abd9fa78a2d9ce3f3fdcc2e78a34ac5f0
  curl -sfL --retry 3 -o "$WORK/uchardet.tar.xz" "$U"; echo "$H  $WORK/uchardet.tar.xz" | sha256sum -c -
  mkdir -p "$WORK/src/uchardet"; tar xf "$WORK/uchardet.tar.xz" -C "$WORK/src/uchardet" --strip-components 1; echo "uchardet $U sha256:$H" >> "$WORK/SOURCES.txt"
fi
# The sources as they came, before anything is built in them.
if [ ! -f "$WORK/sources.tar.xz" ]; then
  cp "$HERE"/* "$WORK/"
  (cd "$WORK" && tar --exclude-vcs --sort=name --mtime="@$SOURCE_DATE_EPOCH" --owner=0 --group=0 -cf - SOURCES.txt build.sh src | xz -T0 -6 > sources.tar.xz.part && mv sources.tar.xz.part sources.tar.xz)
fi

if once zlib; then say zlib
  run zlib make -C "$WORK/src/zlib" -f win32/Makefile.gcc -j"$JOBS" CC=$T-gcc-posix AR=$T-ar RC=$T-windres CFLAGS="$FLAGS" libz.a
  cp "$WORK/src/zlib/libz.a" "$PREFIX/lib/"; mkdir -p "$PREFIX/include"; cp "$WORK/src/zlib/"{zlib,zconf}.h "$PREFIX/include/"
  printf 'prefix=%s
Name: zlib
Description: zlib
Version: 1.3.2
Libs: -L%s/lib -lz
Cflags: -I%s/include
' "$PREFIX" "$PREFIX" "$PREFIX" > "$PREFIX/lib/pkgconfig/zlib.pc"; done_ zlib
fi
if once win-iconv; then say win-iconv
  (cd "$WORK/src/win-iconv"; run win-iconv $T-gcc-posix $FLAGS -c win_iconv.c -o win_iconv.o; run win-iconv $T-ar rcs "$PREFIX/lib/libiconv.a" win_iconv.o; cp iconv.h "$PREFIX/include/"); done_ win-iconv
fi
mes freetype -Dharfbuzz=disabled -Dpng=disabled -Dbrotli=disabled -Dbzip2=disabled -Dzlib=system -Dtests=disabled
mes fribidi -Ddocs=false -Dtests=false -Dbin=false
mes harfbuzz -Dauto_features=disabled -Dfreetype=enabled -Dtests=disabled -Ddocs=disabled -Dutilities=disabled
mes libass -Dauto_features=disabled -Ddirectwrite=enabled -Dasm=enabled -Drequire-system-font-provider=true
mes dav1d -Denable_tools=false -Denable_tests=false
if once zimg; then say zimg
  (cd "$WORK/src/zimg"; run zimg ./autogen.sh; run zimg ./configure --host=$T CC=$T-gcc-posix CXX=$T-g++-posix CFLAGS="$FLAGS" CXXFLAGS="$FLAGS" --prefix="$PREFIX" --disable-shared --enable-static; run zimg make -j"$JOBS" install); done_ zimg
fi
if once x264; then say x264
  (cd "$WORK/src/x264"; CC=$T-gcc-posix run x264 ./configure --host=$T --cross-prefix=$T- --prefix="$PREFIX" --extra-cflags="$FLAGS" --enable-static --disable-cli --disable-lavf --disable-swscale --disable-ffms --disable-gpac --disable-lsmash; run x264 make -j"$JOBS" install); done_ x264
fi
# x265 in 8 and 10 bits, in one library. It writes its pkg-config file only when it finds a tag.
git -C "$WORK/src/x265" tag -f 4.2 > /dev/null
cm x265-10 x265/source -DENABLE_SHARED=OFF -DENABLE_CLI=OFF -DHIGH_BIT_DEPTH=ON -DEXPORT_C_API=OFF
if once x265-both; then
  cm x265-8 x265/source -DENABLE_SHARED=OFF -DENABLE_CLI=OFF -DEXTRA_LIB="$WORK/x265-10/libx265.a" -DLINKED_10BIT=ON
  (cd "$WORK/x265-8"; run x265-8 cmake --install .
   printf 'CREATE %s
ADDLIB libx265.a
ADDLIB ../x265-10/libx265.a
SAVE
END
' "$PREFIX/lib/libx265.a" | $T-ar -M)
  # It asks for the shared libgcc, which clashes with the static one that everything here is linked with.
  sed -i 's/-lgcc_s//g' "$PREFIX/lib/pkgconfig/x265.pc"; done_ x265-both
fi
if once uchardet; then cm uchardet-b uchardet -DBUILD_BINARY=OFF -DBUILD_STATIC=ON; run uchardet-b cmake --install "$WORK/uchardet-b"; done_ uchardet; fi
# What Direct3D 11 output needs: shaders are written once, made into SPIR-V (shaderc), then into HLSL (SPIRV-Cross).
if once shaderc; then
  for n in glslang spirv-tools spirv-headers; do ln -sfn "$WORK/src/$n" "$WORK/src/shaderc/third_party/$n"; done
  cm shaderc-b shaderc -DSHADERC_SKIP_TESTS=ON -DSHADERC_SKIP_EXAMPLES=ON -DSHADERC_SKIP_COPYRIGHT_CHECK=ON -DSPIRV_SKIP_EXECUTABLES=ON -DSPIRV_SKIP_TESTS=ON -DENABLE_GLSLANG_BINARIES=OFF -DSHADERC_ENABLE_WERROR_COMPILE=OFF -DSPIRV_WERROR=OFF
  mkdir -p "$PREFIX/include"; cp -r "$WORK/src/shaderc/libshaderc/include/shaderc" "$PREFIX/include/"
  cp "$WORK/shaderc-b/libshaderc/libshaderc_combined.a" "$PREFIX/lib/"
  printf 'Name: shaderc
Description: shaderc
Version: 2026.4
Libs: -L%s/lib -lshaderc_combined -lstdc++
Cflags: -I%s/include
' "$PREFIX" "$PREFIX" > "$PREFIX/lib/pkgconfig/shaderc.pc"; done_ shaderc
fi
if once spirv-cross; then
  cm spirv-cross-b spirv-cross -DSPIRV_CROSS_CLI=OFF -DSPIRV_CROSS_ENABLE_TESTS=OFF -DSPIRV_CROSS_SHARED=OFF -DSPIRV_CROSS_STATIC=ON
  run spirv-cross-b cmake --install "$WORK/spirv-cross-b"
  # libplacebo and mpv ask for the shared library's name; this answers with the static ones.
  printf 'Name: spirv-cross-c-shared
Description: SPIRV-Cross, static
Version: 0.68.0
Libs: -L%s/lib -lspirv-cross-c -lspirv-cross-hlsl -lspirv-cross-msl -lspirv-cross-cpp -lspirv-cross-reflect -lspirv-cross-glsl -lspirv-cross-util -lspirv-cross-core -lstdc++
Cflags: -I%s/include/spirv_cross
' "$PREFIX" "$PREFIX" > "$PREFIX/lib/pkgconfig/spirv-cross-c-shared.pc"; done_ spirv-cross
fi
mes libplacebo -Dauto_features=disabled -Dd3d11=enabled -Dshaderc=enabled -Dopengl=disabled -Dvulkan=disabled -Ddemos=false -Dtests=false

if once ffmpeg; then say ffmpeg
  (cd "$WORK/src/ffmpeg"
   run ffmpeg ./configure --prefix="$PREFIX" --arch=x86_64 --target-os=mingw32 --enable-cross-compile --cross-prefix=$T- --cc=$T-gcc-posix --cxx=$T-g++-posix --pkg-config=pkg-config      --disable-shared --enable-static --pkg-config-flags=--static --disable-autodetect --enable-gpl --enable-version3 --enable-w32threads      --enable-zlib --enable-iconv --enable-schannel --enable-d3d11va --enable-dxva2      --enable-libass --enable-libfreetype --enable-libfribidi --enable-libharfbuzz --enable-libzimg --enable-libx264 --enable-libx265 --enable-libdav1d      --disable-ffplay --disable-doc --disable-debug --extra-cflags="$FLAGS" --extra-cxxflags="$FLAGS" --extra-ldflags="$LINK" --extra-libs="-lstdc++"
   # The options are kept in the programs, and so is the folder ffmpeg looks for presets in: not one of this machine.
   sed -i "s#$WORK#/spritz-media#g" config.h
   run ffmpeg make -j"$JOBS"; run ffmpeg make install); done_ ffmpeg
fi
if once mpv; then say mpv
  rm -rf "$WORK/src/mpv/_b"
  run mpv meson setup "$WORK/src/mpv/_b" "$WORK/src/mpv" --cross-file "$WORK/cross.ini" --prefix="$PREFIX" --libdir=lib --buildtype=release --default-library=shared --prefer-static --wrap-mode=nodownload     -Dauto_features=disabled -Dlibmpv=true -Dcplayer=false -Dgpl=true -Dbuild-date=false -Dwin32-threads=enabled -Dwasapi=enabled -Diconv=enabled -Duchardet=enabled -Dzimg=enabled -Dzlib=enabled     -Dgl=disabled -Dd3d11=enabled -Dshaderc=enabled -Dspirv-cross=enabled -Dd3d-hwaccel=enabled
  sed -i "s#$WORK#/spritz-media#g" "$WORK/src/mpv/_b/config.h"
  run mpv ninja -C "$WORK/src/mpv/_b" -j"$JOBS" install; done_ mpv
fi

say "the output"
mkdir -p "$OUT/licenses"
for f in "$PREFIX/bin/ffmpeg.exe" "$PREFIX/bin/ffprobe.exe" "$PREFIX/bin/libmpv-2.dll"; do $T-strip -o "$OUT/$(basename "$f")" "$f"; done
cp "$WORK/sources.tar.xz" "$WORK/SOURCES.txt" "$OUT/"
sha256sum "$HERE/build.sh" | cut -d' ' -f1 > "$OUT/RECIPE"
# The licence and the notice of every part, under its name. A part with none is an error: its notice has to travel.
part() { # part <name> <file>...
  local n="$1" f; shift
  for f in "$@"; do [ -s "$f" ] || { echo "no licence file $f" >&2; exit 1; }; printf '===== %s =====\n\n' "$(basename "$f")"; cat "$f"; echo; done > "$OUT/licenses/media-$n.txt"
}
W="$WORK/src"
part ffmpeg "$W/ffmpeg/LICENSE.md" "$W/ffmpeg/COPYING.GPLv3" "$W/ffmpeg/COPYING.GPLv2" "$W/ffmpeg/COPYING.LGPLv3" "$W/ffmpeg/COPYING.LGPLv2.1"
part mpv "$W/mpv/Copyright" "$W/mpv/LICENSE.GPL" "$W/mpv/LICENSE.LGPL"
part x264 "$W/x264/AUTHORS" "$W/x264/COPYING"; part x265 "$W/x265/COPYING"
part libass "$W/libass/COPYING"; part fribidi "$W/fribidi/AUTHORS" "$W/fribidi/COPYING"; part harfbuzz "$W/harfbuzz/COPYING"
part freetype "$W/freetype/LICENSE.TXT" "$W/freetype/docs/FTL.TXT" "$W/freetype/docs/GPLv2.TXT"
part dav1d "$W/dav1d/COPYING"; part zimg "$W/zimg/COPYING"; part uchardet "$W/uchardet/AUTHORS" "$W/uchardet/COPYING"
part zlib "$W/zlib/LICENSE"; part win-iconv "$W/win-iconv/readme.txt"
part libplacebo "$W/libplacebo/LICENSE" "$W/libplacebo/3rdparty/fast_float/LICENSE-MIT" "$W/libplacebo/3rdparty/Vulkan-Headers/LICENSE.md"
part shaderc "$W/shaderc/LICENSE"; part glslang "$W/glslang/LICENSE.txt"
part spirv-tools "$W/spirv-tools/LICENSE"; part spirv-headers "$W/spirv-headers/LICENSE"; part spirv-cross "$W/spirv-cross/LICENSE"
# The compiler's own runtime is linked in too: MinGW-w64 and GCC's libgcc and libstdc++ (GPL with the runtime exception).
part mingw-w64 /usr/share/doc/mingw-w64-common/copyright; part gcc-runtime /usr/share/doc/gcc-mingw-w64-base/copyright
{ $T-gcc-posix --version | head -1; dpkg-query -W -f '${Package} ${Version}\n' mingw-w64-common gcc-mingw-w64-base nasm meson cmake 2>/dev/null || true; } > "$OUT/TOOLS.txt"

say check
for f in ffmpeg.exe ffprobe.exe libmpv-2.dll; do
  echo "$f $(stat -c %s "$OUT/$f") bytes, needs: $($T-objdump -p "$OUT/$f" | awk '/DLL Name/{print tolower($3)}' | sort -u | paste -sd' ')"
  if $T-objdump -p "$OUT/$f" | grep -iE "DLL Name: (lib|vulkan)"; then echo "  ^ not part of Windows" >&2; exit 1; fi
  if strings -a "$OUT/$f" | grep -F "$WORK"; then echo "  ^ a path of this machine" >&2; exit 1; fi
done
