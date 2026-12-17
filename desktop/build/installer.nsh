; Instalador de Onda: al actualizar, Onda puede seguir abierta (o a medio cerrar). En vez de pedir
; que la cierres a mano (y, en modo silencioso, cancelar la instalación sin avisar), se cierra sola.
; Sin /T: con /T se cerraba también todo lo que «cuelga» de Onda, y al actualizar desde la app el
; propio instalador cuelga de ella, así que se cerraba a sí mismo y no se instalaba nada.
!macro customCheckAppRunning
  nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
  Pop $0
  ; tiempo para que Windows suelte los archivos
  Sleep 1500
  nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
  Pop $0
  Sleep 500
!macroend
