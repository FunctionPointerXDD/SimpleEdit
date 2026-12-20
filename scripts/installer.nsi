; 운전 영상 편집기 설치 프로그램 (NSIS 3, scripts/package.sh가 makensis로 만든다)
; 관리자 권한 없이 %LOCALAPPDATA%\Programs\운전영상편집기에 설치한다.
; 바탕화면·시작 메뉴 바로가기와 "앱 제거" 항목(HKCU)을 만든다.
; 다시 설치하면 bin\을 비우고 새로 넣어 지난 버전의 도구·모델이 남지 않는다.
; 앱이 켜져 있으면 실행 파일을 쓸 수 없으므로 닫을 때까지 다시 묻는다.
; 제거는 설치한 파일만 지우고, 받은 영상·설정 폴더는 물어보고 지운다.
; 정의 값: VERSION(예 0.2.1), SRC(dist\운전영상편집기 폴더), OUT(출력 파일), ICON

Unicode true
Target amd64-unicode
SetCompressor /SOLID lzma
ManifestDPIAware true
RequestExecutionLevel user

!define APP "운전영상편집기"
!define APPNAME "운전 영상 편집기"
!define EXE "${APP}.exe"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\simpleEdit"

Name "${APPNAME}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
BrandingText "${APPNAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIFileVersion "${VERSION}.0"
VIAddVersionKey /LANG=0 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=0 "FileDescription" "${APPNAME} 설치"
VIAddVersionKey /LANG=0 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "CompanyName" "FunctionPointerXDD"
VIAddVersionKey /LANG=0 "LegalCopyright" "Copyright (c) 2026 FunctionPointerXDD (MIT)"

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "${APPNAME} 설치"
!define MUI_WELCOMEPAGE_TEXT "유튜브 운전 영상을 자르고, 얼굴과 번호판을 가려 MP4로 저장하는 프로그램입니다.$\r$\n$\r$\n[다음]을 누르면 설치를 시작합니다."
!define MUI_FINISHPAGE_TITLE "설치가 끝났습니다"
!define MUI_FINISHPAGE_TEXT "바탕 화면의 [${APPNAME}] 아이콘을 두 번 눌러 실행하세요."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "지금 실행하기"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"

; 켜져 있는 exe는 쓰기로 열리지 않는다
!macro WaitAppClosed
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    retry:
    ClearErrors
    FileOpen $0 "$INSTDIR\${EXE}" a
    ${If} ${Errors}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${APPNAME}이(가) 켜져 있습니다.$\r$\n프로그램을 닫은 뒤 [다시 시도]를 눌러 주세요." IDRETRY retry
      Abort
    ${EndIf}
    FileClose $0
  ${EndIf}
!macroend

Section "Install"
  SetShellVarContext current
  !insertmacro WaitAppClosed
  RMDir /r "$INSTDIR\bin"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\제거.exe"

  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXE}"
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${EXE}"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME} 제거.lnk" "$INSTDIR\제거.exe"

  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "FunctionPointerXDD"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\제거.exe"'
  WriteRegStr HKCU "${UNKEY}" "URLInfoAbout" "https://functionpointerxdd.github.io/SimpleEdit/"
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" $0
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  !insertmacro WaitAppClosed
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  RMDir /r "$INSTDIR\bin"
  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\THIRD_PARTY_NOTICES.txt"
  Delete "$INSTDIR\제거.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNKEY}"
  ${If} ${FileExists} "$LOCALAPPDATA\${APP}\*.*"
    MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION "받아 둔 유튜브 영상과 설정도 지울까요?$\r$\n(저장한 MP4 파일은 지우지 않습니다.)" IDNO keep
    RMDir /r "$LOCALAPPDATA\${APP}"
    keep:
  ${EndIf}
SectionEnd
