; ============================================================================
; Neutral Desktop Installer Script (NSIS 3.x + MUI2)
; Product: Block Manufacturing
; Output: KFB-Setup.exe
; ============================================================================

!include "MUI2.nsh"
!include "x64.nsh"

!define PRODUCT_NAME "Block Manufacturing"
!define PRODUCT_VERSION "4.26"
!define PRODUCT_PUBLISHER "Block Manufacturing"
!define PRODUCT_EXE "KFB.exe"
!define PUBLISH_DIR "..\App.Desktop\bin\Release\net10.0-windows\win-x64\publish"
!define UNINSTALL_REG_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_NAME}"

!if /fileexists "${PUBLISH_DIR}\${PRODUCT_EXE}"
!else
  !error "Published desktop binary not found at '${PUBLISH_DIR}\${PRODUCT_EXE}'. Run 'npm run build' in the project root, then run 'dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=false' inside App.Desktop before compiling the installer."
!endif

!if /fileexists "${PUBLISH_DIR}\frontend\index.html"
!else
  !warning "Bundled frontend not found at '${PUBLISH_DIR}\frontend\index.html'. Run 'npm run build' before 'dotnet publish' so the desktop app includes the web UI."
!endif

Name "${PRODUCT_NAME} ${PRODUCT_VERSION}"
OutFile "KFB-Setup.exe"
InstallDir "$PROGRAMFILES64\${PRODUCT_NAME}"
InstallDirRegKey HKLM "${UNINSTALL_REG_KEY}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
Unicode true

VIProductVersion "4.2.6.0"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "${PRODUCT_NAME}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "${PRODUCT_NAME} Windows Installer"
VIAddVersionKey /LANG=${LANG_ENGLISH} "CompanyName" "${PRODUCT_PUBLISHER}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductVersion" "${PRODUCT_VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "4.2.6.0"

!define MUI_ICON "app.ico"
!define MUI_UNICON "app.ico"
!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${PRODUCT_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Launch ${PRODUCT_NAME}"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${If} ${RunningX64}
    SetRegView 64
  ${Else}
    MessageBox MB_OK|MB_ICONSTOP "This application requires 64-bit Windows."
    Abort
  ${EndIf}
FunctionEnd

Section "MainApplication" SEC01
  SetOutPath "$INSTDIR"
  File /r "${PUBLISH_DIR}\*.*"

  ; Optional bundled offline WebView2 Evergreen Standalone Installer (x64)
  ; Place MicrosoftEdgeWebView2RuntimeInstallerX64.exe inside installer\WebView2Runtime\ before compiling
  !if /fileexists "WebView2Runtime\MicrosoftEdgeWebView2RuntimeInstallerX64.exe"
    SetOutPath "$INSTDIR\WebView2Runtime"
    File "WebView2Runtime\MicrosoftEdgeWebView2RuntimeInstallerX64.exe"
    ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
    ${If} $0 == ""
      ExecWait '"$INSTDIR\WebView2Runtime\MicrosoftEdgeWebView2RuntimeInstallerX64.exe" /silent /install'
    ${EndIf}
  !endif

  ; Reset working directory so shortcuts always start inside $INSTDIR
  SetOutPath "$INSTDIR"

  ; Start Menu Shortcuts
  SetShellVarContext all
  CreateDirectory "$SMPROGRAMS\${PRODUCT_NAME}"
  CreateShortcut "$SMPROGRAMS\${PRODUCT_NAME}\${PRODUCT_NAME}.lnk" "$INSTDIR\${PRODUCT_EXE}" "" "$INSTDIR\Resources\app.ico"
  CreateShortcut "$SMPROGRAMS\${PRODUCT_NAME}\Uninstall ${PRODUCT_NAME}.lnk" "$INSTDIR\Uninstall.exe"

  ; Desktop Shortcut
  CreateShortcut "$DESKTOP\${PRODUCT_NAME}.lnk" "$INSTDIR\${PRODUCT_EXE}" "" "$INSTDIR\Resources\app.ico"

  ; Uninstaller & Add/Remove Programs Registration
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKLM "${UNINSTALL_REG_KEY}" "DisplayName" "${PRODUCT_NAME}"
  WriteRegStr HKLM "${UNINSTALL_REG_KEY}" "DisplayVersion" "${PRODUCT_VERSION}"
  WriteRegStr HKLM "${UNINSTALL_REG_KEY}" "Publisher" "${PRODUCT_PUBLISHER}"
  WriteRegStr HKLM "${UNINSTALL_REG_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTALL_REG_KEY}" "DisplayIcon" "$INSTDIR\${PRODUCT_EXE}"
  WriteRegStr HKLM "${UNINSTALL_REG_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKLM "${UNINSTALL_REG_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTALL_REG_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetRegView 64
  SetShellVarContext all

  ; Remove shortcuts
  Delete "$DESKTOP\${PRODUCT_NAME}.lnk"
  Delete "$SMPROGRAMS\${PRODUCT_NAME}\${PRODUCT_NAME}.lnk"
  Delete "$SMPROGRAMS\${PRODUCT_NAME}\Uninstall ${PRODUCT_NAME}.lnk"
  RMDir "$SMPROGRAMS\${PRODUCT_NAME}"

  ; Remove program files ONLY — preserve %LOCALAPPDATA%\BlockManufacturing database & backups
  RMDir /r "$INSTDIR"
  DeleteRegKey HKLM "${UNINSTALL_REG_KEY}"
SectionEnd
