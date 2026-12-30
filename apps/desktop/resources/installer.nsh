; Custom NSIS behavior for 笺术:
; 1. Before installing, detect an existing installation and confirm upgrade.
; 2. Before writing files, detect a running old instance and ask to terminate it.
; 3. Finish page keeps electron-builder's default "run app" checkbox checked.

!macro customInit
  ${IfNot} ${Silent}
    Push $R0
    Push $R1

    StrCpy $R0 ""
    ReadRegStr $R0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $R0 == ""
      ReadRegStr $R0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${EndIf}

    ${If} $R0 != ""
      StrCpy $R1 ""
      ReadRegStr $R1 HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
      ${If} $R1 == ""
        ReadRegStr $R1 HKLM "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
      ${EndIf}
      ${If} $R1 == ""
        StrCpy $R1 "未知版本"
      ${EndIf}

      MessageBox MB_OKCANCEL|MB_ICONQUESTION "检测到本机已安装 ${PRODUCT_NAME}（版本：$R1）。$\r$\n$\r$\n点击“确定”将覆盖安装到原目录，已有用户文档、附件和资产目录不会被删除或更改；点击“取消”退出安装。" IDOK localnotes_upgrade_ok IDCANCEL localnotes_upgrade_cancel

localnotes_upgrade_cancel:
      Quit

localnotes_upgrade_ok:
    ${EndIf}

    Pop $R1
    Pop $R0
  ${EndIf}
!macroend

!macro customCheckAppRunning
  Push $R0
  Push $R1
  StrCpy $R1 0

  nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
  Pop $R0
  ${If} $R0 == 0
    ${If} ${Silent}
      Goto localnotes_kill_app
    ${EndIf}
    MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "检测到 ${PRODUCT_NAME} 正在运行。$\r$\n$\r$\n请先关闭正在运行的程序，否则无法继续正常安装。$\r$\n$\r$\n点击“确定”将结束旧版程序进程并继续安装；点击“取消”退出安装。" IDOK localnotes_kill_app IDCANCEL localnotes_cancel_install
  ${EndIf}
  Goto localnotes_check_done

localnotes_cancel_install:
  Quit

localnotes_kill_app:
  DetailPrint "正在结束正在运行的 ${PRODUCT_NAME} 进程..."
  nsExec::Exec `"$SYSDIR\cmd.exe" /C taskkill /T /IM "${APP_EXECUTABLE_FILENAME}" /FI "USERNAME eq %USERNAME%" > NUL 2>&1`
  Sleep 500
  StrCpy $R1 0

localnotes_kill_loop:
  IntOp $R1 $R1 + 1
  nsExec::Exec `"$SYSDIR\cmd.exe" /C taskkill /F /T /IM "${APP_EXECUTABLE_FILENAME}" /FI "USERNAME eq %USERNAME%" > NUL 2>&1`
  Sleep 500
  nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
  Pop $R0
  ${If} $R0 == 0
    ${If} $R1 < 5
      Goto localnotes_kill_loop
    ${EndIf}
    MessageBox MB_OK|MB_ICONSTOP "无法结束正在运行的 ${PRODUCT_NAME} 进程。$\r$\n请手动关闭程序后重新运行安装包。"
    Quit
  ${EndIf}

localnotes_check_done:
  Pop $R1
  Pop $R0
!macroend
