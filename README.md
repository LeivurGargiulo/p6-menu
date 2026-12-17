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

## Presets y motor universal
Un preset es una carpeta en `web/presets/<id>/` con `preset.json` (paleta, `theme`, `scene`, huecos del menú), una fuente
propia `fonts/font.ttf` (+ `OFL.txt`) y un `style.css` opcional. El motor (`web/engine/`) es único:
`base.css` (estructura con variables de tema), `layers.js` (capas: fill, gradient, ribbons, waves, bands, rays, particles,
stripes, circles, polygons, silhouette, grid, scanlines, vignette, grain, text, eq) y `core.js`.
Opciones de rendimiento por preset: `sceneFps` (fps del fondo), `bob:false` (letras quietas), `beat:false` (el texto no late con la música),
`wipe.type:"fade"`. Las capas estáticas se dibujan una vez; una escena sin movimiento no cuesta nada por cuadro.
Los 14 presets nuevos son diseños originales *inspirados* en la paleta y el ambiente de los vídeos de referencia (no se incluye ningún asset ni música de los juegos).
Probar uno en el navegador: `npm run web` y abrir `index.html?preset=<id>&screen=menu`.

## Modo Escritorio (estilo Wallpaper Engine)

Además del menú Persona hay un segundo modo: un **fondo animado con widgets** que se colocan libremente. Se elige en
*Preferencias → Modo* o desde la bandeja, y se edita con *Editar escritorio…* (arrastrar, redimensionar, panel de opciones).

- **Un diseño por monitor** (una ventana por pantalla, abajo de todo; la barra de tareas sigue visible). Se guarda en
  `%APPDATA%\com.p6menu.app\desktop.json`.
- **Fondos**: imagen/GIF/vídeo (mp4, webm), **shaders WebGL** incluidos (7) o propios (GLSL / Shadertoy `mainImage`),
  páginas **HTML** y fondos de **Wallpaper Engine** de tipo *Vídeo* y *Web* (la app los busca en Steam y los copia;
  se emula `wallpaperPropertyListener`, el audio y las propiedades). Los *Scene* y *Application* no se admiten.
- **Widgets**: reloj (digital/analógico), clima, sistema, lanzador de apps, música (con ecualizador y teclas multimedia).
  Cada widget tiene fondo, color, letra y opacidad. Se añaden nuevos tipos en `web/desktop/widgets.js`.
- **Rendimiento**: los fondos se pausan con juegos a pantalla completa; si una ventana tapa un monitor solo se pausa ese.
  Los shaders se dibujan a escala y fps ajustables (por defecto 60 % de resolución, 30 fps).
- Archivos: `web/desktop/` (motor, fondos, widgets, edición) y `src-tauri/src/wall.rs` (protocolo `wall://` e importador).

## Hoja de ruta
Decisión (dic 2026): **app superpuesta**, no reemplazo del shell. Debe respetar la barra de tareas, abrir en el monitor derecho
(ocupando el área de trabajo, sin taparla) y desinstalarse como cualquier programa. Reemplazar el shell queda como opción futura.
1. ✅ Prototipo web
2. ✅ Envoltorio Tauri + comando `launch` (apps, URIs `ms-settings:`, energía) · ✅ formato de presets (preset 1: P6 psicodélico)
3. ✅ Fondo persistente en capa inferior · pausa inteligente · datos en vivo (CPU/RAM/disco/red, audio, canción, clima)
4. ✅ Ventana de preferencias (configuración en `%APPDATA%`, fondo imagen/GIF/vídeo, favoritos, inicio con Windows) · español · panel de desarrollo (solo desde Preferencias → Avanzado)
5. Modo claro/oscuro por tema (se hará junto con los temas nuevos)
6. Presets nuevos (hacen falta más de tres): P3 Reload (azul/diagonal), P4 Revival (amarillo/texto gigante), Aperture (HUD ámbar) + motor de diseño por capas
7. **Al terminar el desarrollo — instalador/desinstalador** (ya configurado en `tauri.conf.json` + `src-tauri/installer/hooks.nsh`:
   NSIS por usuario, en español, quita el inicio con Windows al desinstalar). Solo falta `sudo apt install nsis` y
   `npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis`; probar instalar/desinstalar en la VM.
   Antes: ocultar/quitar cualquier resto de pruebas, revisar icono y nombre, y firmar el `.exe` si se puede (SmartScreen).
