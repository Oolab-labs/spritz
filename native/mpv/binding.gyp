{
  "targets": [
    {
      "target_name": "mpv_render",
      "sources": [ "mpv_addon.mm" ],
      "include_dirs": [
        "<!@(node -p \"require('node-addon-api').include\")",
        "<!@(node -p "process.env.SPRITZ_ARCH === 'x64' ? '/opt/local/include' : '/opt/homebrew/opt/mpv/include'")"
      ],
      "libraries": [
        "-L<!@(node -p "process.env.SPRITZ_ARCH === 'x64' ? '/opt/local/lib' : '/opt/homebrew/opt/mpv/lib'")",
        "-lmpv",
        "-Wl,-rpath,<!@(node -p "process.env.SPRITZ_ARCH === 'x64' ? '/opt/local/lib' : '/opt/homebrew/opt/mpv/lib'")",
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
