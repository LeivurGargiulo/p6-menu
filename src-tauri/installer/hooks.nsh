; Al desinstalar: quitar el inicio automático con Windows (lo crea el interruptor de Preferencias).
!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "P6 Menu"
!macroend
