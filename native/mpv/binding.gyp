{
  "targets": [
    {
      "target_name": "mpv_render",
      "sources": [ "mpv_addon.mm" ],
      "variables": {
        "mpv_prefix%": "<!(node -p \"process.env.SPRITZ_MPV_PREFIX || '/opt/homebrew/opt/mpv'\")"
      },
      "include_dirs": [
        "<!@(node -p \"require('node-addon-api').include\")",
        "<(mpv_prefix)/include"
      ],
      "libraries": [
        "-L<(mpv_prefix)/lib",
        "-lmpv",
        "-Wl,-rpath,<(mpv_prefix)/lib",
        "-framework Cocoa",
        "-framework OpenGL",
        "-framework CoreVideo"
      ],
      "defines": [ "NAPI_CPP_EXCEPTIONS", "GL_SILENCE_DEPRECATION" ],
      "xcode_settings": {
        "CLANG_CXX_LANGUAGE_STANDARD": "c++17",
        "CLANG_ENABLE_OBJC_ARC": "NO",
        "MACOSX_DEPLOYMENT_TARGET": "12.0",
        "GCC_ENABLE_CPP_EXCEPTIONS": "YES",
        "OTHER_CPLUSPLUSFLAGS": [ "-fexceptions", "-ObjC++" ]
      }
    }
  ]
}
