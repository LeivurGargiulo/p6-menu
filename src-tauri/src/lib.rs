mod config;
mod live;
mod wall;

/// Argumentos de WebView2 (iguales en todas las ventanas). Se repiten los de wry, que este valor reemplaza.
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --force_high_performance_gpu";

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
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

/// Teclas multimedia (reproducir/pausa, anterior, siguiente) para el widget de música.
#[tauri::command]
fn media_key(kind: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Input::KeyboardAndMouse::*;
        let vk = match kind.as_str() {
            "playpause" => VK_MEDIA_PLAY_PAUSE,
            "next" => VK_MEDIA_NEXT_TRACK,
            "prev" => VK_MEDIA_PREV_TRACK,
            _ => return Err("tecla no válida".into()),
        };
        let key = |flags: KEYBD_EVENT_FLAGS| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
        };
        let inputs = [key(KEYBD_EVENT_FLAGS(0)), key(KEYEVENTF_KEYUP)];
        unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = kind;
        Err("las teclas multimedia solo funcionan en Windows".into())
    }
}

/// `true` mientras el menú está subido al frente (bandeja). Por defecto vive en la capa inferior.
struct Raised(AtomicBool);
/// `true` mientras se edita el escritorio (lo consultan las ventanas al arrancar, por si se recargan).
struct Editing(AtomicBool);

// ---------------------------------------------------------------------------------------------- monitores

/// Monitores de izquierda a derecha.
fn sorted_monitors(app: &AppHandle) -> Vec<Monitor> {
    let mut m = app.available_monitors().unwrap_or_default();
    m.sort_by_key(|m| (m.position().x, m.position().y));
    m
}

fn monitor_key(m: &Monitor) -> String {
    m.name().cloned().unwrap_or_else(|| format!("{},{}", m.position().x, m.position().y))
}

/// Monitor que le corresponde a cada ventana: `main` ocupa el de la derecha; `desk<i>` los demás, de izquierda a derecha.
fn monitor_for(app: &AppHandle, label: &str) -> Option<Monitor> {
    let mons = sorted_monitors(app);
    if label == "main" {
        return mons.into_iter().last().or_else(|| app.primary_monitor().ok().flatten());
    }
    let i: usize = label.strip_prefix("desk")?.parse().ok()?;
    mons.into_iter().take(sorted_monitors(app).len().saturating_sub(1)).nth(i)
}

fn overlay_windows(app: &AppHandle) -> Vec<WebviewWindow> {
    let mut v: Vec<WebviewWindow> = app
        .webview_windows()
        .into_iter()
        .filter(|(l, _)| l == "main" || l.starts_with("desk"))
        .map(|(_, w)| w)
        .collect();
    v.sort_by_key(|w| w.label().to_string());
    v
}

/// Ocupa el *área de trabajo* del monitor (excluye la barra de tareas), nunca la pantalla completa.
fn place_overlay(win: &WebviewWindow) {
    if let Some(m) = monitor_for(win.app_handle(), win.label()) {
        let wa = m.work_area();
        let _ = win.set_size(PhysicalSize::new(wa.size.width, wa.size.height));
        let _ = win.set_position(PhysicalPosition::new(wa.position.x, wa.position.y));
    }
}

/// Avisa a `live.rs` de las áreas que hay que vigilar para la pausa inteligente.
fn update_areas(app: &AppHandle) {
    let areas = overlay_windows(app)
        .iter()
        .filter_map(|w| monitor_for(app, w.label()))
        .map(|m| {
            let wa = m.work_area();
            (monitor_key(&m), (wa.position.x, wa.position.y, wa.position.x + wa.size.width as i32, wa.position.y + wa.size.height as i32))
        })
        .collect();
    live::set_areas(areas);
}

/// Datos de la ventana que lo pide: clave del monitor (para guardar su diseño) y tamaño.
#[tauri::command]
fn monitor_info(app: AppHandle, window: WebviewWindow) -> serde_json::Value {
    match monitor_for(&app, window.label()) {
        Some(m) => serde_json::json!({
            "key": monitor_key(&m), "width": m.work_area().size.width, "height": m.work_area().size.height,
            "count": sorted_monitors(&app).len(),
        }),
        None => serde_json::json!({ "key": "principal", "width": 0, "height": 0, "count": 1 }),
    }
}

/// Crea (o cierra) las ventanas de los demás monitores según el modo. En modo Menú solo existe `main`.
pub fn sync_monitors(app: &AppHandle) {
    let app = app.clone();
    // Crear ventanas desde el hilo principal bloquea el bucle de eventos en Windows: se hace desde un hilo propio.
    std::thread::spawn(move || {
        let desktop = config::current_mode(&app) == "desktop";
        let n = sorted_monitors(&app).len();
        let want: Vec<String> = if desktop { (0..n.saturating_sub(1)).map(|i| format!("desk{i}")).collect() } else { vec![] };
        for w in overlay_windows(&app) {
            if w.label() != "main" && !want.contains(&w.label().to_string()) {
                let _ = w.destroy();
            }
        }
        for label in want {
            if app.get_webview_window(&label).is_some() {
                continue;
            }
            let built = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
                .additional_browser_args(BROWSER_ARGS)
                .title("P6 Menu")
                .decorations(false)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .visible(false)
                .always_on_bottom(true)
                .background_color(tauri::window::Color(0, 0, 0, 255))
                .inner_size(1280.0, 720.0)
                .build();
            match built {
                Ok(w) => {
                    place_overlay(&w);
                    // Si se está editando (ventanas arriba), la nueva ventana nace arriba también.
                    let raised = app.state::<Raised>().0.load(Ordering::SeqCst);
                    set_no_activate(&w, !raised);
                    if raised {
                        let _ = w.set_always_on_bottom(false);
                        let _ = w.set_always_on_top(true);
                    }
                    let _ = w.show();
                }
                Err(e) => log::error!("ventana {label}: {e}"),
            }
        }
        for w in overlay_windows(&app) {
            place_overlay(&w);
        }
        update_areas(&app);
    });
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

/// Sube el menú (todas sus ventanas) al frente y le da el foco a una (para alcanzarlo cuando hay ventanas encima).
fn raise_overlay(app: &AppHandle) {
    let wins = overlay_windows(app);
    for w in &wins {
        place_overlay(w);
        set_no_activate(w, false);
        let _ = w.show();
        let _ = w.set_always_on_bottom(false);
        let _ = w.set_always_on_top(true);
    }
    if let Some(w) = app.get_webview_window("main").or_else(|| wins.first().cloned()) {
        let _ = w.set_focus();
    }
    app.state::<Raised>().0.store(true, Ordering::SeqCst);
    let _ = app.emit("overlay-shown", ());
}

/// Devuelve el menú a la capa inferior: sigue visible, como un fondo, y las ventanas quedan encima.
fn lower_overlay(app: &AppHandle) {
    for w in overlay_windows(app) {
        set_no_activate(&w, true);
        let _ = w.set_always_on_top(false);
        let _ = w.set_always_on_bottom(true);
    }
    app.state::<Raised>().0.store(false, Ordering::SeqCst);
    if app.state::<Editing>().0.swap(false, Ordering::SeqCst) {
        let _ = app.emit("edit-mode", false);
    }
    let _ = app.emit("overlay-hidden", ());
}

fn toggle_overlay(app: &AppHandle) {
    if app.state::<Raised>().0.load(Ordering::SeqCst) {
        lower_overlay(app)
    } else {
        raise_overlay(app)
    }
}

/// Empieza a editar el escritorio: cambia a modo Escritorio si hace falta y sube todas las ventanas.
fn start_editing(app: &AppHandle) {
    app.state::<Editing>().0.store(true, Ordering::SeqCst);
    if config::current_mode(app) != "desktop" {
        if let Err(e) = config::set_mode_now(app, "desktop") {
            log::error!("modo escritorio: {e}");
        }
    }
    raise_overlay(app);
    let _ = app.emit("edit-mode", true);
}

#[tauri::command]
fn enter_edit(app: AppHandle) {
    std::thread::spawn(move || start_editing(&app));
}

/// ¿Se está editando? Lo consulta cada ventana al cargar (puede haberse recargado al cambiar de modo).
#[tauri::command]
fn get_editing(app: AppHandle) -> bool {
    app.state::<Editing>().0.load(Ordering::SeqCst)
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
        .manage(Editing(AtomicBool::new(false)))
        .plugin(tauri_plugin_dialog::init())
        // Inicio con Windows: arranca en segundo plano (el menú queda como fondo, sin robar el foco).
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ))
        // wall://  → fondos importados (vídeo, web, imágenes) con soporte de Range y el shim de Wallpaper Engine.
        .register_asynchronous_uri_scheme_protocol("wall", |ctx, req, responder| {
            let app = ctx.app_handle().clone();
            std::thread::spawn(move || responder.respond(wall::serve(&app, &req)));
        })
        .invoke_handler(tauri::generate_handler![
            launch,
            lower_menu,
            media_key,
            monitor_info,
            enter_edit,
            get_editing,
            config::get_user_config,
            config::save_user_config,
            config::reset_user_config,
            config::set_background,
            config::open_prefs,
            config::get_desktop_config,
            config::save_monitor_layout,
            config::set_mode,
            wall::import_wallpaper,
            wall::scan_we
        ])
        .on_window_event(|win, ev| {
            // Cerrar la ventana (Alt+F4) no cierra la app: solo la manda al fondo. Se sale desde la bandeja.
            // La ventana de preferencias, en cambio, se cierra normalmente.
            if let WindowEvent::CloseRequested { api, .. } = ev {
                if win.label() == "main" || win.label().starts_with("desk") {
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

            let show_i = MenuItem::with_id(app, "show", "Mostrar", true, None::<&str>)?;
            let edit_i = MenuItem::with_id(app, "edit", "Editar escritorio…", true, None::<&str>)?;
            let mode_i = MenuItem::with_id(app, "mode", "Cambiar modo (menú ⇄ escritorio)", true, None::<&str>)?;
            let prefs_i = MenuItem::with_id(app, "prefs", "Preferencias…", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &edit_i, &mode_i, &prefs_i, &quit_i])?;
            let mut tray = TrayIconBuilder::new()
                .tooltip("P6 Menu")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, ev| match ev.id.as_ref() {
                    "show" => raise_overlay(app),
                    "edit" => {
                        let app = app.clone();
                        std::thread::spawn(move || start_editing(&app));
                    }
                    "mode" => {
                        let new = if config::current_mode(app) == "desktop" { "menu" } else { "desktop" };
                        let app = app.clone();
                        std::thread::spawn(move || {
                            if let Err(e) = config::set_mode_now(&app, new) {
                                log::error!("modo: {e}");
                            }
                        });
                    }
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
            sync_monitors(app.handle()); // modo Escritorio: una ventana por monitor (también fija las áreas de pausa)

            // Datos en vivo + pausa inteligente (por monitor).
            update_areas(app.handle());
            live::start(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
