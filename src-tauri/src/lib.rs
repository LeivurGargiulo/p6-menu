mod live;

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/// Acciones de energía/sistema. Solo existen en Windows: en otros sistemas
/// (p. ej. mientras desarrollas en Linux) se rechazan para no apagar tu PC por error.
#[cfg(windows)]
fn system_action(cmd: &str) -> Option<Result<(), String>> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let (prog, args): (&str, &[&str]) = match cmd {
        "shutdown" => ("shutdown", &["/s", "/t", "0"]),
        "restart" => ("shutdown", &["/r", "/t", "0"]),
        "logoff" => ("shutdown", &["/l"]),
        "sleep" => ("rundll32.exe", &["powrprof.dll,SetSuspendState", "0,1,0"]),
        "snip" => ("explorer.exe", &["ms-screenclip:"]),
        _ => return None,
    };
    Some(
        Command::new(prog)
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("{prog}: {e}")),
    )
}

#[cfg(not(windows))]
fn system_action(cmd: &str) -> Option<Result<(), String>> {
    match cmd {
        "shutdown" | "restart" | "logoff" | "sleep" | "snip" => {
            Some(Err(format!("«{cmd}» solo funciona en Windows")))
        }
        _ => None,
    }
}

/// Lanza el `cmd` de una entrada de config.js: un ejecutable ("firefox"),
/// un URI ("ms-settings:sound", "steam://...") o una acción de sistema ("shutdown").
#[tauri::command]
fn launch(cmd: String) -> Result<(), String> {
    let cmd = cmd.trim();
    if cmd.is_empty() || cmd.len() > 512 || cmd.contains(['\n', '\r', '\0']) {
        return Err("comando no válido".into());
    }
    if let Some(res) = system_action(cmd) {
        return res;
    }
    // ShellExecute: resuelve PATH, "App Paths" del registro y protocolos URI.
    // No pasa por `cmd /C`, así que no hay inyección de comandos.
    open::that_detached(cmd).map_err(|e| format!("no se pudo abrir «{cmd}»: {e}"))
}

/// Manda el menú al fondo (lo llama el frontend: Esc en el menú, o tras lanzar una app).
#[tauri::command]
fn lower_menu(app: AppHandle) {
    lower_overlay(&app);
}

/// `true` mientras el menú está subido al frente (atajo/bandeja). Por defecto vive en la capa inferior.
struct Raised(AtomicBool);

/// Monitor de la derecha (mayor posición X). Con un solo monitor es ese.
fn target_monitor(win: &WebviewWindow) -> Option<Monitor> {
    win.available_monitors()
        .ok()
        .and_then(|m| m.into_iter().max_by_key(|m| m.position().x))
        .or_else(|| win.primary_monitor().ok().flatten())
}

/// Ocupa el *área de trabajo* del monitor (excluye la barra de tareas), nunca la pantalla completa.
fn place_overlay(win: &WebviewWindow) {
    if let Some(m) = target_monitor(win) {
        let wa = m.work_area();
        let _ = win.set_size(PhysicalSize::new(wa.size.width, wa.size.height));
        let _ = win.set_position(PhysicalPosition::new(wa.position.x, wa.position.y));
    }
}

/// Sube el menú al frente y le da el foco (para alcanzarlo cuando hay ventanas encima).
fn raise_overlay(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        place_overlay(&w);
        let _ = w.show();
        let _ = w.set_always_on_bottom(false);
        let _ = w.set_always_on_top(true);
        let _ = w.set_focus();
        app.state::<Raised>().0.store(true, Ordering::SeqCst);
        let _ = app.emit("overlay-shown", ());
    }
}

/// Devuelve el menú a la capa inferior: sigue visible, como un fondo, y las ventanas quedan encima.
fn lower_overlay(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_always_on_top(false);
        let _ = w.set_always_on_bottom(true);
        app.state::<Raised>().0.store(false, Ordering::SeqCst);
        let _ = app.emit("overlay-hidden", ());
    }
}

fn toggle_overlay(app: &AppHandle) {
    if app.state::<Raised>().0.load(Ordering::SeqCst) {
        lower_overlay(app)
    } else {
        raise_overlay(app)
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Segunda instancia: no abre otra, solo sube la que ya corre.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| raise_overlay(app)))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, ev| {
                    if ev.state() == ShortcutState::Pressed {
                        toggle_overlay(app);
                    }
                })
                .build(),
        )
        .manage(Raised(AtomicBool::new(false)))
        .invoke_handler(tauri::generate_handler![launch, lower_menu])
        .on_window_event(|win, ev| {
            // Cerrar la ventana (Alt+F4) no cierra la app: solo la manda al fondo. Se sale desde la bandeja.
            if let WindowEvent::CloseRequested { api, .. } = ev {
                api.prevent_close();
                lower_overlay(win.app_handle());
            }
        })
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let show_i = MenuItem::with_id(app, "show", "Mostrar menú", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;
            let mut tray = TrayIconBuilder::new()
                .tooltip("P6 Menu")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, ev| match ev.id.as_ref() {
                    "show" => raise_overlay(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, ev| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = ev
                    {
                        toggle_overlay(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            // Si el atajo ya lo usa otro programa, seguimos sin él (queda la bandeja).
            if let Err(e) = app.global_shortcut().register("Ctrl+Shift+Space") {
                log::warn!("no se pudo registrar Ctrl+Shift+Space: {e}");
            }

            // Siempre arranca visible en el fondo. Sin `--background` (arranque manual) además se sube
            // al frente para que se vea; con `--background` (inicio con Windows) se queda abajo.
            if let Some(w) = app.get_webview_window("main") {
                place_overlay(&w);
                let _ = w.set_always_on_bottom(true);
                let _ = w.show();
            }
            if !std::env::args().any(|a| a == "--background") {
                raise_overlay(app.handle());
            }

            // Datos en vivo + pausa inteligente (se calcula contra el área de trabajo del monitor elegido).
            let area = app.get_webview_window("main").and_then(|w| target_monitor(&w)).map(|m| {
                let wa = m.work_area();
                (wa.position.x, wa.position.y, wa.position.x + wa.size.width as i32, wa.position.y + wa.size.height as i32)
            });
            live::start(app.handle().clone(), area);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
