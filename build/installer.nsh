; What the Windows installer adds to electron-builder's own script.
;
; Uninstalling takes away what Spritz wrote about itself while it ran (src/main/win-registration.js and
; Electron's setAsDefaultProtocolClient): its declaration as a program for magnet links, and the "open"
; commands for magnet: and spritz: where they are still this copy's. A magnet: command that another program
; wrote since is that program's and is left.
; An update runs the old version's uninstaller first: it leaves all of this in place, for the new version.
;
; Installing makes Spritz the default for the file types in package.json where the person has chosen none
; (electron-builder writes the extension's default value); its uninstaller leaves that value naming a type that is gone.
!macro spritzForgetType EXT CLASS
  ReadRegStr $0 HKCU "Software\Classes\.${EXT}" ""
  ${If} $0 == "${CLASS}"
    DeleteRegValue HKCU "Software\Classes\.${EXT}" ""
  ${EndIf}
!macroend
!macro customUnInstall
  ${IfNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\Spritz.magnet"
    DeleteRegKey HKCU "Software\Spritz\Capabilities"
    DeleteRegKey /ifempty HKCU "Software\Spritz"
    DeleteRegValue HKCU "Software\RegisteredApplications" "Spritz"
    ReadRegStr $0 HKCU "Software\Classes\magnet\shell\open\command" ""
    ${If} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
      DeleteRegKey HKCU "Software\Classes\magnet"
    ${EndIf}
    ReadRegStr $0 HKCU "Software\Classes\spritz\shell\open\command" ""
    ${If} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
      DeleteRegKey HKCU "Software\Classes\spritz"
    ${EndIf}
    !insertmacro spritzForgetType "mp4" "Spritz.Video"
    !insertmacro spritzForgetType "mkv" "Spritz.Video"
    !insertmacro spritzForgetType "webm" "Spritz.Video"
    !insertmacro spritzForgetType "mov" "Spritz.Video"
    !insertmacro spritzForgetType "avi" "Spritz.Video"
    !insertmacro spritzForgetType "m4v" "Spritz.Video"
    !insertmacro spritzForgetType "flv" "Spritz.Video"
    !insertmacro spritzForgetType "wmv" "Spritz.Video"
    !insertmacro spritzForgetType "mpg" "Spritz.Video"
    !insertmacro spritzForgetType "mpeg" "Spritz.Video"
    !insertmacro spritzForgetType "m3u" "Spritz.Video"
    !insertmacro spritzForgetType "m3u8" "Spritz.Video"
    !insertmacro spritzForgetType "pls" "Spritz.Video"
    !insertmacro spritzForgetType "torrent" "Spritz.Torrent"
  ${EndIf}
!macroend
