; Paso de la app de Electron a la de Rust: se quita la vieja (sin tocar tus datos, que la nueva
; copia la primera vez que se abre) y al terminar se abre Onda sola.
Var OndaFromElectron

!macro NSIS_HOOK_PREINSTALL
  StrCpy $OndaFromElectron "0"
  ${If} ${FileExists} "$LOCALAPPDATA\Programs\onda-desktop\Uninstall Onda.exe"
    StrCpy $OndaFromElectron "1"
    ; si la vieja sigue abierta, se cierra
    nsExec::Exec `powershell -NoProfile -NonInteractive -WindowStyle Hidden -Command "Get-Process -Name Onda -ErrorAction SilentlyContinue | Where-Object { $$_.Path -like '*\Programs\onda-desktop\*' } | Stop-Process -Force; Start-Sleep -Milliseconds 800"`
    Pop $0
    ; «_?=» hace que el desinstalador viejo trabaje aquí mismo y termine antes de seguir (si no, se
    ; copiaría a otra carpeta y podría borrar los accesos directos nuevos después de crearlos)
    ExecWait '"$LOCALAPPDATA\Programs\onda-desktop\Uninstall Onda.exe" /S /currentuser _?=$LOCALAPPDATA\Programs\onda-desktop'
    RMDir /r "$LOCALAPPDATA\Programs\onda-desktop"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $OndaFromElectron == "1"
    Exec '"$INSTDIR\Onda.exe"'
  ${EndIf}
!macroend
