; What the Windows installer adds to electron-builder's own script.
;
; Uninstalling takes away what Spritz wrote about itself while it ran (src/main/win-registration.js and
; Electron's setAsDefaultProtocolClient): its declaration as a program for magnet links, and the "open"
; commands for magnet: and spritz: where they are still this copy's. A magnet: command that another program
; wrote since is that program's and is left.
!macro customUnInstall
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
!macroend
