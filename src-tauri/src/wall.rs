//! Fondos animados del modo Escritorio: paquetes en `%APPDATA%\com.p6menu.app\wallpapers\<paquete>\`.
//!
//! * Protocolo `wall://`: sirve esos archivos al WebView (con soporte de `Range` para vídeo) y, a las páginas
//!   HTML, les inyecta `wall_shim.js` (la API `wallpaperPropertyListener` de Wallpaper Engine).
//! * Importación: un archivo suelto (imagen/GIF/vídeo/shader) o una carpeta (fondo web o de Wallpaper Engine).
//! * `scan_we`: busca en Steam los fondos de Wallpaper Engine que el usuario ya tiene.
//!
//! Solo se admiten fondos tipo *Video* y *Web*: los *Scene* usan un formato propio (.pkg/.tex) y los
//! *Application* son ejecutables, que esta app no lanza.

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager};

const SHIM: &str = include_str!("wall_shim.js");
const MAX_IMPORT: u64 = 3 * 1024 * 1024 * 1024; // 3 GB por fondo
const MAX_DEPTH: usize = 12;
const CHUNK: u64 = 8 * 1024 * 1024; // tope de una respuesta parcial (Range)
const MAX_WHOLE: u64 = 256 * 1024 * 1024;
const VIDEO_EXT: &[&str] = &["mp4", "webm", "m4v", "ogv"];
const IMAGE_EXT: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp"];

pub fn root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("wallpapers"))
}

fn safe_slug(s: &str) -> bool {
    !s.is_empty() && s.len() <= 80 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn mime(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("html" | "htm") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("avif") => "image/avif",
        Some("svg") => "image/svg+xml",
        Some("ico") => "image/x-icon",
        Some("bmp") => "image/bmp",
        Some("mp4" | "m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("ogv") => "video/ogg",
        Some("mp3") => "audio/mpeg",
        Some("ogg" | "oga") => "audio/ogg",
        Some("wav") => "audio/wav",
        Some("woff") => "font/woff",
        Some("woff2") => "font/woff2",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        Some("wasm") => "application/wasm",
        Some("glsl" | "frag" | "vert" | "txt") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn plain(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header("Access-Control-Allow-Origin", "*")
        .body(msg.as_bytes().to_vec())
        .unwrap()
}

/// Resuelve `/<paquete>/<ruta>` dentro de `wallpapers/`, sin salirse de la carpeta del paquete.
fn resolve(app: &AppHandle, uri_path: &str) -> Option<PathBuf> {
    let dec = pct_decode(uri_path);
    let mut parts = dec.split('/').filter(|s| !s.is_empty());
    let slug = parts.next()?;
    if !safe_slug(slug) {
        return None;
    }
    let mut p = root(app).ok()?.join(slug);
    for c in parts {
        if c == ".." || c == "." || c.contains(['\\', ':', '\0']) {
            return None;
        }
        p.push(c);
    }
    // Evita enlaces simbólicos que apunten fuera de la carpeta.
    if p.components().any(|c| matches!(c, Component::ParentDir)) {
        return None;
    }
    Some(p)
}

/// Inserta el shim justo tras `<head>` (o al principio) para que exista antes que cualquier script del fondo.
fn inject(html: &[u8]) -> Vec<u8> {
    let text = String::from_utf8_lossy(html).into_owned();
    let tag = format!("<script>{SHIM}</script>");
    let lower = text.to_ascii_lowercase();
    let at = lower
        .find("<head")
        .and_then(|i| lower[i..].find('>').map(|j| i + j + 1))
        .unwrap_or(0);
    let mut out = String::with_capacity(text.len() + tag.len());
    out.push_str(&text[..at]);
    out.push_str(&tag);
    out.push_str(&text[at..]);
    out.into_bytes()
}

pub fn serve(app: &AppHandle, req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if req.method() == "OPTIONS" {
        return plain(StatusCode::NO_CONTENT, "");
    }
    let Some(path) = resolve(app, req.uri().path()) else {
        return plain(StatusCode::BAD_REQUEST, "ruta no válida");
    };
    let Ok(meta) = fs::metadata(&path) else {
        return plain(StatusCode::NOT_FOUND, "no encontrado");
    };
    if !meta.is_file() {
        return plain(StatusCode::NOT_FOUND, "no encontrado");
    }
    let total = meta.len();
    let ty = mime(&path);
    let is_html = ty.starts_with("text/html");

    // Range: bytes=a-b (vídeo). Se responde con un trozo como máximo de CHUNK.
    let range = req
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("bytes="))
        .and_then(|v| {
            let (a, b) = v.split_once('-')?;
            let start: u64 = a.trim().parse().ok()?;
            let end: Option<u64> = b.trim().parse().ok();
            Some((start, end))
        });

    let mut f = match fs::File::open(&path) {
        Ok(f) => f,
        Err(_) => return plain(StatusCode::NOT_FOUND, "no se pudo abrir"),
    };
    let base = Response::builder()
        .header(header::CONTENT_TYPE, ty)
        .header("Access-Control-Allow-Origin", "*")
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, if is_html { "no-cache" } else { "max-age=3600" });

    if let (Some((start, end)), false) = (range, is_html) {
        if start >= total {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{total}"))
                .header("Access-Control-Allow-Origin", "*")
                .body(Vec::new())
                .unwrap();
        }
        let last = end.unwrap_or(total - 1).min(total - 1).min(start + CHUNK - 1);
        let mut buf = vec![0u8; (last - start + 1) as usize];
        if f.seek(SeekFrom::Start(start)).is_err() || f.read_exact(&mut buf).is_err() {
            return plain(StatusCode::INTERNAL_SERVER_ERROR, "error de lectura");
        }
        return base
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, format!("bytes {start}-{last}/{total}"))
            .body(buf)
            .unwrap();
    }
    if total > MAX_WHOLE {
        return plain(StatusCode::PAYLOAD_TOO_LARGE, "archivo demasiado grande sin Range");
    }
    let mut buf = Vec::with_capacity(total as usize);
    if f.read_to_end(&mut buf).is_err() {
        return plain(StatusCode::INTERNAL_SERVER_ERROR, "error de lectura");
    }
    if is_html {
        buf = inject(&buf);
    }
    base.status(StatusCode::OK).body(buf).unwrap()
}

// ------------------------------------------------------------------------------------------ importación

#[derive(serde::Serialize)]
pub struct Imported {
    pkg: String,
    /// "image" | "video" | "web" | "shader"
    kind: String,
    /// Archivo principal dentro del paquete (ruta relativa con `/`).
    file: String,
    title: String,
    /// Propiedades editables de Wallpaper Engine (`general.properties`), tal cual.
    props: serde_json::Value,
}

fn stamp() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn slugify(title: &str, prefix: &str) -> String {
    let mut s: String = title
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    s.truncate(24);
    let s = s.trim_matches('-').to_string();
    format!("{prefix}-{}{}", stamp(), if s.is_empty() { String::new() } else { format!("-{s}") })
}

fn ext_of(p: &Path) -> String {
    p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).unwrap_or_default()
}

/// Copia una carpeta entera (sin enlaces simbólicos), con tope de tamaño y de profundidad.
fn copy_dir(src: &Path, dst: &Path, depth: usize, total: &mut u64) -> Result<(), String> {
    if depth > MAX_DEPTH {
        return Err("carpeta demasiado profunda".into());
    }
    fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    for ent in fs::read_dir(src).map_err(|e| e.to_string())? {
        let ent = ent.map_err(|e| e.to_string())?;
        let ty = ent.file_type().map_err(|e| e.to_string())?;
        if ty.is_symlink() {
            continue;
        }
        let to = dst.join(ent.file_name());
        if ty.is_dir() {
            copy_dir(&ent.path(), &to, depth + 1, total)?;
        } else if ty.is_file() {
            *total += ent.metadata().map(|m| m.len()).unwrap_or(0);
            if *total > MAX_IMPORT {
                return Err("el fondo supera los 3 GB".into());
            }
            fs::copy(ent.path(), &to).map_err(|e| format!("{}: {e}", ent.path().display()))?;
        }
    }
    Ok(())
}

/// Lee `project.json` de Wallpaper Engine: (título, tipo en minúsculas, archivo principal, propiedades).
fn read_project(dir: &Path) -> Option<(String, String, String, serde_json::Value)> {
    let txt = fs::read_to_string(dir.join("project.json")).ok()?;
    let txt = txt.trim_start_matches('\u{feff}');
    let v: serde_json::Value = serde_json::from_str(txt).ok()?;
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let props = v
        .pointer("/general/properties")
        .cloned()
        .unwrap_or(serde_json::Value::Null);
    Some((s("title"), s("type").to_lowercase(), s("file"), props))
}

fn import_dir(app: &AppHandle, dir: &Path) -> Result<Imported, String> {
    let (title, ty, file, props) = match read_project(dir) {
        Some((t, ty, f, p)) => (t, ty, f, p),
        None if dir.join("index.html").is_file() => (
            dir.file_name().and_then(|n| n.to_str()).unwrap_or("Fondo web").to_string(),
            "web".into(),
            "index.html".into(),
            serde_json::Value::Null,
        ),
        None => return Err("la carpeta no tiene project.json ni index.html".into()),
    };
    let kind = match ty.as_str() {
        "scene" => return Err("Este fondo es de tipo «Scene» (formato propio de Wallpaper Engine): todavía no es compatible.".into()),
        "application" => return Err("Este fondo es una aplicación (.exe): no se admite.".into()),
        "video" => "video",
        _ if ext_of(Path::new(&file)) == "html" || ext_of(Path::new(&file)) == "htm" || ty == "web" => "web",
        _ => return Err(format!("tipo de fondo no admitido: «{ty}»")),
    };
    // El archivo principal debe existir y quedarse dentro de la carpeta.
    if file.is_empty() || file.contains("..") || Path::new(&file).is_absolute() {
        return Err("el project.json apunta a un archivo no válido".into());
    }
    let main = dir.join(&file);
    if !main.is_file() {
        return Err(format!("no se encuentra «{file}» en la carpeta del fondo"));
    }
    if kind == "video" && !VIDEO_EXT.contains(&ext_of(&main).as_str()) {
        return Err(format!("formato de vídeo no admitido (.{}): usa mp4 o webm", ext_of(&main)));
    }
    let slug = slugify(&title, "we");
    let dst = root(app)?.join(&slug);
    let mut total = 0u64;
    if let Err(e) = copy_dir(dir, &dst, 0, &mut total) {
        let _ = fs::remove_dir_all(&dst);
        return Err(e);
    }
    Ok(Imported {
        pkg: slug,
        kind: kind.into(),
        file: file.replace('\\', "/"),
        title: if title.is_empty() { "Fondo".into() } else { title },
        props,
    })
}

fn import_file(app: &AppHandle, src: &Path) -> Result<Imported, String> {
    let ext = ext_of(src);
    let kind = if VIDEO_EXT.contains(&ext.as_str()) {
        "video"
    } else if IMAGE_EXT.contains(&ext.as_str()) {
        "image"
    } else if matches!(ext.as_str(), "glsl" | "frag" | "txt") {
        "shader"
    } else {
        return Err("formato no admitido (imagen, GIF, mp4, webm o shader .glsl)".into());
    };
    let meta = fs::metadata(src).map_err(|e| format!("no se pudo leer el archivo: {e}"))?;
    let limit = if kind == "shader" { 512 * 1024 } else { 1024 * 1024 * 1024 };
    if !meta.is_file() || meta.len() > limit {
        return Err("el archivo no es válido o es demasiado grande".into());
    }
    let title = src.file_stem().and_then(|n| n.to_str()).unwrap_or("Fondo").to_string();
    let slug = slugify(&title, "f");
    let dst = root(app)?.join(&slug);
    fs::create_dir_all(&dst).map_err(|e| e.to_string())?;
    let name = format!("fondo.{ext}");
    fs::copy(src, dst.join(&name)).map_err(|e| format!("no se pudo copiar: {e}"))?;
    Ok(Imported { pkg: slug, kind: kind.into(), file: name, title, props: serde_json::Value::Null })
}

/// Importa un archivo (imagen, GIF, vídeo, shader) o una carpeta (fondo web / Wallpaper Engine).
#[tauri::command]
pub async fn import_wallpaper(app: AppHandle, path: String) -> Result<Imported, String> {
    let p = PathBuf::from(path);
    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(root(&app)?).map_err(|e| e.to_string())?;
        if p.is_dir() { import_dir(&app, &p) } else { import_file(&app, &p) }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Borra los paquetes que ningún monitor usa (y que llevan más de 10 minutos, por si se está importando uno).
pub fn gc(app: &AppHandle, used: &std::collections::HashSet<String>) {
    let Ok(r) = root(app) else { return };
    let Ok(rd) = fs::read_dir(r) else { return };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let old = e
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .map(|d| d.as_secs() > 600)
            .unwrap_or(false);
        if old && !used.contains(&name) && e.path().is_dir() {
            let _ = fs::remove_dir_all(e.path());
        }
    }
}

// ------------------------------------------------------------------------------- Wallpaper Engine / Steam

#[derive(serde::Serialize)]
pub struct WeItem {
    path: String,
    title: String,
    kind: String,
    supported: bool,
    /// Miniatura como data URL (solo si es pequeña).
    preview: Option<String>,
}

fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        s.push(T[(n >> 18) as usize & 63] as char);
        s.push(T[(n >> 12) as usize & 63] as char);
        s.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        s.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    s
}

fn steam_libraries() -> Vec<PathBuf> {
    let mut bases: Vec<PathBuf> = Vec::new();
    for var in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Some(p) = std::env::var_os(var) {
            bases.push(PathBuf::from(p).join("Steam"));
        }
    }
    for d in b'C'..=b'Z' {
        let l = d as char;
        for sub in ["Steam", "SteamLibrary", "Games\\Steam", "Games\\SteamLibrary", "Program Files (x86)\\Steam"] {
            bases.push(PathBuf::from(format!("{l}:\\{sub}")));
        }
    }
    let mut libs: Vec<PathBuf> = Vec::new();
    let add = |p: PathBuf, libs: &mut Vec<PathBuf>| {
        if p.join("steamapps").is_dir() && !libs.contains(&p) {
            libs.push(p);
        }
    };
    for b in bases {
        if !b.join("steamapps").is_dir() {
            continue;
        }
        add(b.clone(), &mut libs);
        // libraryfolders.vdf lista las demás bibliotecas: líneas  "path"  "D:\\SteamLibrary"
        if let Ok(txt) = fs::read_to_string(b.join("steamapps").join("libraryfolders.vdf")) {
            for line in txt.lines() {
                let t = line.trim();
                if let Some(rest) = t.strip_prefix("\"path\"") {
                    let v = rest.trim().trim_matches('"').replace("\\\\", "\\");
                    add(PathBuf::from(v), &mut libs);
                }
            }
        }
    }
    libs
}

/// Busca fondos de Wallpaper Engine ya instalados (suscripciones del Workshop y proyectos propios).
#[tauri::command]
pub async fn scan_we() -> Result<Vec<WeItem>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut dirs: Vec<PathBuf> = Vec::new();
        for lib in steam_libraries() {
            let sa = lib.join("steamapps");
            if let Ok(rd) = fs::read_dir(sa.join("workshop").join("content").join("431960")) {
                dirs.extend(rd.flatten().map(|e| e.path()));
            }
            let proj = sa.join("common").join("wallpaper_engine").join("projects");
            for sub in ["myprojects", "defaultprojects"] {
                if let Ok(rd) = fs::read_dir(proj.join(sub)) {
                    dirs.extend(rd.flatten().map(|e| e.path()));
                }
            }
        }
        let mut out = Vec::new();
        for d in dirs.into_iter().take(2000) {
            let Some((title, ty, file, _)) = read_project(&d) else { continue };
            let kind = if ty == "web" || ext_of(Path::new(&file)) == "html" { "web".to_string() } else { ty };
            let supported = kind == "web" || kind == "video";
            let preview = ["preview.jpg", "preview.png", "preview.gif"].iter().find_map(|n| {
                let p = d.join(n);
                let m = fs::metadata(&p).ok()?;
                if m.len() > 400 * 1024 {
                    return None;
                }
                let data = fs::read(&p).ok()?;
                Some(format!("data:{};base64,{}", mime(&p), b64(&data)))
            });
            out.push(WeItem { path: d.to_string_lossy().into_owned(), title, kind, supported, preview });
        }
        out.sort_by(|a, b| b.supported.cmp(&a.supported).then(a.title.to_lowercase().cmp(&b.title.to_lowercase())));
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}
