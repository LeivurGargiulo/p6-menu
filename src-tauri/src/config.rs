//! Configuración del usuario: vive en `%APPDATA%\com.p6menu.app\` (el .exe es de solo lectura).
//! `user.json` (lo que edita la ventana de preferencias) y `backgrounds/` (el fondo elegido).

use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const MAX_JSON: usize = 1_000_000;
const MAX_BG: u64 = 300 * 1024 * 1024;
const BG_EXT: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "mp4", "webm"];

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

/// Texto de `user.json` guardado por el usuario, o `None` si aún no hay (se usa el de fábrica).
#[tauri::command]
pub fn get_user_config(app: AppHandle) -> Result<Option<String>, String> {
    let p = dir(&app)?.join("user.json");
    match fs::read_to_string(&p) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("no se pudo leer la configuración: {e}")),
    }
}

/// Guarda `user.json` (validado) y avisa al menú para que se recargue.
#[tauri::command]
pub fn save_user_config(app: AppHandle, json: String) -> Result<(), String> {
    if json.len() > MAX_JSON {
        return Err("configuración demasiado grande".into());
    }
    serde_json::from_str::<serde_json::Value>(&json).map_err(|e| format!("JSON no válido: {e}"))?;
    let d = dir(&app)?;
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    // Escritura atómica: si se corta la luz, queda el archivo anterior entero.
    let tmp = d.join("user.json.tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, d.join("user.json")).map_err(|e| e.to_string())?;
    let _ = app.emit("config-changed", ());
    Ok(())
}

/// Vuelve a la configuración de fábrica (borra `user.json` y el fondo copiado).
#[tauri::command]
pub fn reset_user_config(app: AppHandle) -> Result<(), String> {
    let d = dir(&app)?;
    let _ = fs::remove_file(d.join("user.json"));
    let _ = fs::remove_dir_all(d.join("backgrounds"));
    let _ = fs::remove_file(d.join("desktop.json"));
    let _ = fs::remove_dir_all(d.join("wallpapers"));
    let _ = app.emit("config-changed", ());
    crate::sync_monitors(&app);
    Ok(())
}

// ------------------------------------------------------------------------------------ modo Escritorio
// `desktop.json` aparte de `user.json`: { "mode": "menu"|"desktop", "monitors": { "<monitor>": { "bg": {...}, "widgets": [...] } } }
// Cada monitor tiene su propia ventana y las guarda por separado, por eso hay un cerrojo y una fusión en Rust.

static DESK_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn read_desktop(app: &AppHandle) -> serde_json::Value {
    dir(app)
        .ok()
        .and_then(|d| fs::read_to_string(d.join("desktop.json")).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .filter(|v: &serde_json::Value| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}))
}

fn write_desktop(app: &AppHandle, v: &serde_json::Value) -> Result<(), String> {
    let d = dir(app)?;
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let tmp = d.join("desktop.json.tmp");
    fs::write(&tmp, v.to_string()).map_err(|e| e.to_string())?;
    fs::rename(&tmp, d.join("desktop.json")).map_err(|e| e.to_string())
}

/// "menu" (por defecto) o "desktop".
pub fn current_mode(app: &AppHandle) -> String {
    match read_desktop(app).get("mode").and_then(|m| m.as_str()) {
        Some("desktop") => "desktop".into(),
        _ => "menu".into(),
    }
}

#[tauri::command]
pub fn get_desktop_config(app: AppHandle) -> String {
    read_desktop(&app).to_string()
}

/// Guarda el fondo y los widgets de UN monitor sin tocar los de los demás.
#[tauri::command]
pub fn save_monitor_layout(app: AppHandle, key: String, json: String) -> Result<(), String> {
    if json.len() > MAX_JSON || key.len() > 200 {
        return Err("diseño demasiado grande".into());
    }
    let layout: serde_json::Value = serde_json::from_str(&json).map_err(|e| format!("JSON no válido: {e}"))?;
    let _g = DESK_LOCK.lock().map_err(|e| e.to_string())?;
    let mut v = read_desktop(&app);
    v.as_object_mut().ok_or("desktop.json dañado")?
        .entry("monitors")
        .or_insert_with(|| serde_json::json!({}))
        .as_object_mut()
        .ok_or("desktop.json dañado")?
        .insert(key, layout);
    write_desktop(&app, &v)?;
    // Limpia los fondos importados que ya no usa ningún monitor.
    let mut used = std::collections::HashSet::new();
    if let Some(ms) = v.get("monitors").and_then(|m| m.as_object()) {
        for m in ms.values() {
            if let Some(p) = m.pointer("/bg/pkg").and_then(|p| p.as_str()) {
                used.insert(p.to_string());
            }
        }
    }
    crate::wall::gc(&app, &used);
    Ok(())
}

/// Cambia entre modo Menú y modo Escritorio (recarga las ventanas y crea/cierra las de los otros monitores).
pub fn set_mode_now(app: &AppHandle, mode: &str) -> Result<(), String> {
    if mode != "menu" && mode != "desktop" {
        return Err("modo no válido".into());
    }
    {
        let _g = DESK_LOCK.lock().map_err(|e| e.to_string())?;
        let mut v = read_desktop(app);
        v["mode"] = serde_json::json!(mode);
        write_desktop(app, &v)?;
    }
    let _ = app.emit("config-changed", ());
    crate::sync_monitors(app);
    Ok(())
}

#[tauri::command]
pub fn set_mode(app: AppHandle, mode: String) -> Result<(), String> {
    set_mode_now(&app, &mode)
}

/// Copia el archivo elegido (imagen, GIF o vídeo) a la carpeta de la app y devuelve la ruta copiada.
/// Se copia para que el fondo siga funcionando aunque el original se mueva o se borre.
#[tauri::command]
pub fn set_background(app: AppHandle, path: String) -> Result<String, String> {
    let src = PathBuf::from(&path);
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .filter(|e| BG_EXT.contains(&e.as_str()))
        .ok_or("formato no admitido (usa png, jpg, webp, gif, mp4 o webm)")?;
    let meta = fs::metadata(&src).map_err(|e| format!("no se pudo leer el archivo: {e}"))?;
    if !meta.is_file() || meta.len() > MAX_BG {
        return Err("el archivo no es válido o supera los 300 MB".into());
    }
    let bgdir = dir(&app)?.join("backgrounds");
    let _ = fs::remove_dir_all(&bgdir);
    fs::create_dir_all(&bgdir).map_err(|e| e.to_string())?;
    // Nombre único: así el menú no reutiliza la imagen anterior desde la caché.
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let dst = bgdir.join(format!("fondo-{stamp}.{ext}"));
    fs::copy(&src, &dst).map_err(|e| format!("no se pudo copiar el fondo: {e}"))?;
    Ok(dst.to_string_lossy().into_owned())
}

/// Abre (o trae al frente) la ventana de preferencias.
#[tauri::command]
pub async fn open_prefs(app: AppHandle) -> Result<(), String> {
    open_prefs_now(&app)
}

/// Crea la ventana. Debe llamarse fuera del hilo principal (comando asíncrono o hilo propio): crear una ventana
/// desde un comando síncrono en Windows bloquea el bucle de eventos y deja la ventana en blanco.
pub fn open_prefs_now(app: &AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("prefs") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(app, "prefs", WebviewUrl::App("prefs.html".into()))
        // WebView2 exige los MISMOS argumentos en todas las ventanas que comparten carpeta de datos; si no, falla.
        .additional_browser_args(crate::BROWSER_ARGS)
        .title("P6 Menu — Preferencias")
        .inner_size(820.0, 700.0)
        .min_inner_size(640.0, 480.0)
        .center()
        .focused(true)
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}
