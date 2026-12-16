// ============================================================
//  CONFIGURACIÓN — todo lo personalizable vive aquí.
//  Edita este archivo con el Bloc de notas y recarga la página (F5).
// ============================================================
window.P6_CONFIG = {

  // Idioma de fecha/hora del HUD ("en-US" = WED, "es-ES" = MIÉ)
  locale: "en-US",

  // Imagen de fondo (tu captura de escritorio o wallpaper). Vacío = escena de ejemplo.
  // Ejemplo: "backgrounds/mi_fondo.jpg"
  background: "",

  // Sonidos sintéticos al navegar (true/false)
  sfx: true,

  // Colores (hex)
  palette: {
    yellow:  "#FCB515",
    orange:  "#F6A425",
    amber:   "#CC7A10",
    turquoise: "#35BCCC",
    pink:    "#FF3D8B",   // color de la entrada seleccionada
    rose:    "#E8467C",
    blue:    "#5784B5",
    blueDeep:"#336DC2",
    brown:   "#5C3A21",
    green:   "#343C32",
    white:   "#FFFEFB"
  },

  // Entradas del menú principal (máx. 8 recomendado). Cada una abre una lista.
  //   label : texto grande         desc  : texto pequeño turquesa
  //   title : título de la lista   tabs  : pestañas (Q / E para cambiar)
  //   items : { name, value, icon, cmd }  → "cmd" es lo que ejecutará la app real
  entries: [
    { label: "SKILL", desc: "SHORTCUTS", title: "WHICH SHORTCUT?",
      tabs: [{ name: "SYSTEM", items: [
        { name: "Task Manager", value: "Ctrl+Shift+Esc", icon: "#35BCCC", cmd: "taskmgr" },
        { name: "Screenshot",   value: "Win+Shift+S",    icon: "#FF3D8B", cmd: "snip" },
        { name: "Calculator",   value: "calc",           icon: "#FCB515", cmd: "calc" },
        { name: "Notepad",      value: "notepad",        icon: "#5784B5", cmd: "notepad" }
      ]}] },

    { label: "ITEM", desc: "APPS", title: "WHICH APP?",
      tabs: [
        { name: "FAVORITES", items: [
          { name: "Firefox",  value: "x01", icon: "#FF7A18", cmd: "firefox" },
          { name: "Brave",    value: "x01", icon: "#FB542B", cmd: "brave" },
          { name: "Spotify",  value: "x01", icon: "#1DB954", cmd: "spotify" },
          { name: "Discord",  value: "x01", icon: "#5865F2", cmd: "discord" },
          { name: "Steam",    value: "x01", icon: "#1B2838", cmd: "steam" },
          { name: "VS Code",  value: "x01", icon: "#007ACC", cmd: "code" },
          { name: "Explorer", value: "x01", icon: "#FCB515", cmd: "explorer" },
          { name: "Terminal", value: "x01", icon: "#343C32", cmd: "wt" }
        ]},
        { name: "ALL APPS", items: [
          { name: "Calculator", value: "x01", icon: "#FCB515", cmd: "calc" },
          { name: "Notepad",    value: "x01", icon: "#5784B5", cmd: "notepad" },
          { name: "Paint",      value: "x01", icon: "#FF3D8B", cmd: "mspaint" },
          { name: "Settings",   value: "x01", icon: "#35BCCC", cmd: "ms-settings:" }
        ]}
      ] },

    { label: "STATUS", desc: "SYSTEM INFO", title: "HOW'S THE PC?",
      tabs: [{ name: "LIVE", items: [
        { name: "CPU",     value: "37%",   icon: "#FF3D8B" },
        { name: "RAM",     value: "11 GB", icon: "#35BCCC" },
        { name: "GPU",     value: "24%",   icon: "#FCB515" },
        { name: "Disk",    value: "212 GB",icon: "#5784B5" },
        { name: "Network", value: "OK",    icon: "#1DB954" }
      ]}] },

    { label: "EQUIP", desc: "SETTINGS", title: "WHICH SETTING?",
      tabs: [{ name: "WINDOWS", items: [
        { name: "Display",    value: "", icon: "#35BCCC", cmd: "ms-settings:display" },
        { name: "Sound",      value: "", icon: "#FF3D8B", cmd: "ms-settings:sound" },
        { name: "Network",    value: "", icon: "#5784B5", cmd: "ms-settings:network" },
        { name: "Wallpaper",  value: "", icon: "#FCB515", cmd: "ms-settings:personalization" }
      ]}] },

    { label: "CALENDAR", desc: "SCHEDULE", title: "WHAT'S TODAY?",
      tabs: [{ name: "TODAY", items: [
        { name: "Open Calendar", value: "", icon: "#FCB515", cmd: "outlookcal:" },
        { name: "Alarms & Clock", value: "", icon: "#FF3D8B", cmd: "ms-clock:" }
      ]}] },

    { label: "CONFIDANT", desc: "FRIENDS", title: "WHO TO CALL?",
      tabs: [{ name: "CHATS", items: [
        { name: "Discord",  value: "", icon: "#5865F2", cmd: "discord" },
        { name: "WhatsApp", value: "", icon: "#25D366", cmd: "whatsapp:" },
        { name: "Mail",     value: "", icon: "#35BCCC", cmd: "mailto:" }
      ]}] },

    { label: "PERSONA", desc: "GAMES", title: "WHICH GAME?",
      tabs: [{ name: "LIBRARY", items: [
        { name: "Steam Library", value: "", icon: "#1B2838", cmd: "steam://open/games" },
        { name: "Epic Games",    value: "", icon: "#2A2A2A", cmd: "epic" },
        { name: "Game Pass",     value: "", icon: "#107C10", cmd: "xbox:" }
      ]}] },

    { label: "SYSTEM", desc: "POWER", title: "REALLY?",
      tabs: [{ name: "POWER", items: [
        { name: "Sleep",    value: "", icon: "#5784B5", cmd: "sleep" },
        { name: "Sign out", value: "", icon: "#FCB515", cmd: "logoff" },
        { name: "Restart",  value: "", icon: "#35BCCC", cmd: "restart" },
        { name: "Shut down",value: "", icon: "#FF3D8B", cmd: "shutdown" }
      ]}] }
  ]
};
