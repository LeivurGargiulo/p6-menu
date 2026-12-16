# P6 Menu — prototipo (fase 1)

Réplica de la UI **"Persona 6 UI – Psychedelic Main Menu"** (concepto fanmade, estilo carteles psicodélicos de los 70),
**sin el personaje**. Es solo HTML/CSS/JS: no hay que instalar nada.

## Probarlo
Abre `index.html` con **Chrome, Brave o Firefox** (doble clic). Funciona a pantalla completa con **F11**.

| Tecla | Acción |
|---|---|
| `Espacio` / `Enter` / clic | Abrir el menú desde el "escritorio" |
| `↑ ↓` / `W S` / rueda / mouse | Elegir entrada |
| `Enter` / clic | Abrir lista · usar elemento |
| `Q` / `E` (o `←` `→`) | Cambiar pestaña dentro de una lista |
| `Esc` / `Backspace` | Volver |
| `M` | Reaccionar al **audio real** de una pestaña (elige la pestaña y marca "Compartir audio") |
| `N` | Volver al audio simulado |

## Personalizar
Todo en `config.js`: entradas, textos, colores, listas, fondo (`background`), idioma de fecha (`locale`) y sonidos (`sfx`).
Las posiciones/inclinación de las 8 entradas están en `SLOTS` dentro de `app.js`.
Modo captura para pruebas: `index.html?screen=menu&entry=2&still=1` o `?screen=list&entry=1&row=2&still=1`.

## Qué es de verdad y qué es demo
- Las entradas hoy **solo muestran un aviso** ("▶ Firefox (firefox)"); no lanzan nada. Eso lo hace la app de la fase 2 con el campo `cmd`.
- El fondo es una escena de ejemplo; en la app real será tu escritorio/wallpaper difuminado.
- Los valores de STATUS (CPU, RAM…) son de ejemplo.
- El audio reactivo del navegador usa captura de pestaña; la app real usará audio por proceso (Firefox/Chrome/Brave) de Windows.

## Créditos y licencias
- Diseño original: concepto fanmade "Persona 6 UI – Psychedelic Main Menu" (arte del personaje por KhannCha; **no incluido**).
  Persona es marca de Atlus. Proyecto sin fines de lucro, uso personal.
- Fuente: **Bagel Fat One** (SIL OFL 1.1) — ver `fonts/OFL.txt`.

## Hoja de ruta
1. ✅ Prototipo web (esta carpeta)
2. Tauri (MIT/Apache): ventana sin bordes por monitor, lanzar apps, búsqueda, fondo = wallpaper difuminado
3. AutoHotkey v2: la tecla Win abre este menú · audio por proceso (solo Firefox/Chrome/Brave) · pausa al jugar
4. Instalador + inicio automático; luego reemplazo de la barra de tareas
