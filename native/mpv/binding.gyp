{
  "targets": [
    {
      "target_name": "mpv_render",
      "include_dirs": [
        "<!@(node -p \"require('node-addon-api').include\")"
      ],
      "defines": [ "NAPI_CPP_EXCEPTIONS" ],
      "conditions": [
        [ "OS=='mac'", {
          "sources": [ "mpv_addon.mm" ],
          "include_dirs": [
            "/opt/homebrew/opt/mpv/include"
          ],
          "libraries": [
            "-L/opt/homebrew/opt/mpv/lib",
            "-lmpv",
            "-Wl,-rpath,/opt/homebrew/opt/mpv/lib",
            "-framework Cocoa",
            "-framework OpenGL",
            "-framework CoreVideo"
          ],
          "defines": [ "GL_SILENCE_DEPRECATION" ],
          "xcode_settings": {
            "CLANG_CXX_LANGUAGE_STANDARD": "c++17",
            "CLANG_ENABLE_OBJC_ARC": "NO",
            "MACOSX_DEPLOYMENT_TARGET": "12.0",
            "GCC_ENABLE_CPP_EXCEPTIONS": "YES",
            "OTHER_CPLUSPLUSFLAGS": [ "-fexceptions", "-ObjC++" ]
          }
        } ],
        [ "OS=='win'", {
          "sources": [ "win/mpv_addon_win.cc" ],
          "include_dirs": [
            "win/include"
          ],
          "libraries": [ "comctl32.lib", "dwmapi.lib" ],
          "defines": [ "_HAS_EXCEPTIONS=1", "UNICODE", "_UNICODE" ],
          "msvs_settings": {
            "VCCLCompilerTool": {
              "ExceptionHandling": 1,
              "AdditionalOptions": [ "/std:c++17", "/utf-8" ]
            }
          }
        } ]
      ]
    }
  ]
}
