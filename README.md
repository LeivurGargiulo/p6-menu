# P6 Menu — prototipo (fase 1)

Réplica de la UI **"Persona 6 UI – Psychedelic Main Menu"** (concepto fanmade, estilo carteles psicodélicos de los 70),
**sin el personaje**. Es solo HTML/CSS/JS: no hay que instalar nada.

## Probarlo
```
npm install
npm run web        # → http://localhost:1420  (Chrome, Brave o Firefox; F11 = pantalla completa)
```
Ya **no** se puede abrir con doble clic: el navegador bloquea `fetch()` de los JSON en `file://`.
La app de escritorio (Tauri) no tiene ese límite: `npx tauri dev`.

| Tecla | Acción |
|---|---|
| `Espacio` / `Enter` / clic | Abrir el menú desde el "escritorio" |
| `↑ ↓` / `W S` / rueda / mouse | Elegir entrada |
| `Enter` / clic | Abrir lista · usar elemento |
| `Q` / `E` (o `←` `→`) | Cambiar pestaña dentro de una lista |
| `Esc` / `Backspace` | Volver |
| `M` | Reaccionar al **audio real** de una pestaña (elige la pestaña y marca "Compartir audio") |
| `N` | Volver al audio simulado |

## Presets y personalización
- `web/user.json` — **lo del usuario**: preset activo, idioma, sonidos y las entradas/apps del menú. Cambiar de preset no lo toca.
- `web/presets/<id>/` — **el aspecto**: `preset.json` (renderer, paleta, fondo, posiciones de las entradas), `style.css` y sus fuentes.
- `web/renderers/<nombre>.js` — el motor de diseño que un preset elige (`fan` = abanico psicodélico P6).
- Probar otro preset sin tocar `user.json`: `?preset=<id>`. Modo captura: `?screen=menu&entry=2&still=1` o `?screen=list&entry=1&row=2&still=1`.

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
Decisión (dic 2026): **app superpuesta**, no reemplazo del shell. Debe respetar la barra de tareas, abrir en el monitor derecho
(ocupando el área de trabajo, sin taparla) y desinstalarse como cualquier programa. Reemplazar el shell queda como opción futura.
1. ✅ Prototipo web
2. ✅ Envoltorio Tauri + comando `launch` (apps, URIs `ms-settings:`, energía) · ✅ formato de presets (preset 1: P6 psicodélico)
3. Presets nuevos: P3 Reload (azul/diagonal), P4 Revival (amarillo/texto gigante), Aperture (HUD ámbar)
4. Ventana por monitor y área de trabajo · ecualizador · widgets (música, clima, fecha, notas) · modo noche · español
5. GUI de preferencias con vista previa en vivo · instalador + desinstalador
