mod config;
mod live;

/// Argumentos de WebView2 (iguales en todas las ventanas). Se repiten los de wry, que este valor reemplaza.
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --force_high_performance_gpu";

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent,
};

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

/// En la capa de fondo la ventana acepta clics pero NO se activa: así un clic en el menú no la sube
/// por encima de las demás ventanas (WS_EX_NOACTIVATE). Al subirla al frente se quita, para usar el teclado.
#[cfg(windows)]
fn set_no_activate(w: &WebviewWindow, on: bool) {
    use windows::Win32::UI::WindowsAndMessaging::{GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_NOACTIVATE};
    if let Ok(hwnd) = w.hwnd() {
        unsafe {
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let flag = WS_EX_NOACTIVATE.0 as isize;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, if on { ex | flag } else { ex & !flag });
        }
    }
}
#[cfg(not(windows))]
fn set_no_activate(_w: &WebviewWindow, _on: bool) {}

/// Sube el menú al frente y le da el foco (para alcanzarlo cuando hay ventanas encima).
fn raise_overlay(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        place_overlay(&w);
        set_no_activate(&w, false);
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
        set_no_activate(&w, true);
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
    // Sin consola en la versión final: los fallos graves quedan escritos en %APPDATA%\com.p6menu.app\p6-menu.log
    std::panic::set_hook(Box::new(|info| {
        if let Some(dir) = std::env::var_os("APPDATA").map(|d| std::path::PathBuf::from(d).join("com.p6menu.app")) {
            let _ = std::fs::create_dir_all(&dir);
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("p6-menu.log")) {
                use std::io::Write;
                let _ = writeln!(f, "[panic] {info}");
            }
        }
    }));
    tauri::Builder::default()
        // Segunda instancia: no abre otra, solo sube la que ya corre.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| raise_overlay(app)))
        .manage(Raised(AtomicBool::new(false)))
        .plugin(tauri_plugin_dialog::init())
        // Inicio con Windows: arranca en segundo plano (el menú queda como fondo, sin robar el foco).
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ))
        .invoke_handler(tauri::generate_handler![
            launch,
            lower_menu,
            config::get_user_config,
            config::save_user_config,
            config::reset_user_config,
            config::set_background,
            config::open_prefs
        ])
        .on_window_event(|win, ev| {
            // Cerrar la ventana (Alt+F4) no cierra la app: solo la manda al fondo. Se sale desde la bandeja.
            // La ventana de preferencias, en cambio, se cierra normalmente.
            if let WindowEvent::CloseRequested { api, .. } = ev {
                if win.label() == "main" {
                    api.prevent_close();
                    lower_overlay(win.app_handle());
                }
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
            let prefs_i = MenuItem::with_id(app, "prefs", "Preferencias…", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &prefs_i, &quit_i])?;
            let mut tray = TrayIconBuilder::new()
                .tooltip("P6 Menu")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, ev| match ev.id.as_ref() {
                    "show" => raise_overlay(app),
                    "prefs" => {
                        let app = app.clone();
                        std::thread::spawn(move || {
                            if let Err(e) = config::open_prefs_now(&app) {
                                log::error!("preferencias: {e}");
                            }
                        });
                    }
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

            // Siempre arranca visible en la capa de fondo (como un fondo de pantalla): los programas se abren
            // por encima. Para traerlo al frente: solo desde el icono de la bandeja (no hay atajo de teclado).
            if let Some(w) = app.get_webview_window("main") {
                place_overlay(&w);
                let _ = w.show();
            }
            lower_overlay(app.handle());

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
