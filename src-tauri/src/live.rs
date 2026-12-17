//! Datos en vivo para el fondo: pausa inteligente, uso del sistema, audio del sistema y canción en reproducción.
//!
//! Cada fuente corre en su propio hilo y envía eventos al frontend (`app.emit`). Cuando el menú está
//! pausado (`PAUSED`: pantalla completa, ventana encima, sesión bloqueada) los hilos no hacen trabajo
//! ni envían nada: es lo que mantiene el consumo cerca de cero mientras juegas.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// `true` cuando el menú no se ve: el frontend deja de animar y estos hilos dejan de trabajar.
pub static PAUSED: AtomicBool = AtomicBool::new(false);

/// Rectángulo en pantalla: (izquierda, arriba, derecha, abajo), en píxeles físicos.
pub type Area = (i32, i32, i32, i32);

/// Áreas de trabajo de las ventanas activas (clave del monitor + rectángulo). Las actualiza `lib.rs`.
static AREAS: std::sync::Mutex<Vec<(String, Area)>> = std::sync::Mutex::new(Vec::new());

pub fn set_areas(areas: Vec<(String, Area)>) {
    if let Ok(mut a) = AREAS.lock() {
        *a = areas;
    }
}

/// Mensaje de diagnóstico que el frontend muestra en su panel de depuración (tecla D).
pub fn log(app: &AppHandle, msg: impl Into<String>) {
    let _ = app.emit("native-log", msg.into());
}

pub fn start(app: AppHandle) {
    spawn_sysinfo(app.clone());
    #[cfg(windows)]
    {
        spawn_pause(app.clone());
        spawn_audio(app.clone());
        spawn_nowplaying(app);
    }
    #[cfg(not(windows))]
    {
        log(&app, "pausa/audio/canción: solo en Windows");
    }
}

// ----------------------------------------------------------------------------------- uso del sistema

fn spawn_sysinfo(app: AppHandle) {
    std::thread::spawn(move || {
        use sysinfo::{Disks, Networks, System};
        const EVERY: u64 = 2;
        let mut sys = System::new();
        let mut disks = Disks::new_with_refreshed_list();
        let mut nets = Networks::new_with_refreshed_list();
        sys.refresh_cpu_usage(); // la primera lectura de CPU es solo la línea base
        loop {
            std::thread::sleep(Duration::from_secs(EVERY));
            if PAUSED.load(Ordering::Relaxed) {
                continue;
            }
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            disks.refresh(true);
            nets.refresh(true);
            let (mut down, mut up) = (0u64, 0u64);
            for (_, n) in nets.iter() {
                down += n.received();
                up += n.transmitted();
            }
            let (mut d_used, mut d_total) = (0u64, 0u64);
            for d in disks.list() {
                if !d.is_removable() {
                    d_total += d.total_space();
                    d_used += d.total_space().saturating_sub(d.available_space());
                }
            }
            let _ = app.emit(
                "sysinfo",
                serde_json::json!({
                    "cpu": sys.global_cpu_usage(),
                    "ramUsed": sys.used_memory(), "ramTotal": sys.total_memory(),
                    "diskUsed": d_used, "diskTotal": d_total,
                    "netDown": down / EVERY, "netUp": up / EVERY,   // bytes por segundo
                }),
            );
        }
    });
}

// ------------------------------------------------------------------------------------ pausa inteligente

/// Pausa global: pantalla completa (juegos, vídeo), modo presentación o sesión bloqueada.
#[cfg(windows)]
fn global_reason() -> Option<&'static str> {
    use windows::Win32::UI::Shell::*;
    unsafe {
        if let Ok(state) = SHQueryUserNotificationState() {
            if state == QUNS_NOT_PRESENT {
                return Some("sesión bloqueada o salvapantallas");
            }
            if state == QUNS_BUSY || state == QUNS_RUNNING_D3D_FULL_SCREEN || state == QUNS_PRESENTATION_MODE {
                return Some("aplicación a pantalla completa");
            }
        }
    }
    None
}

/// Rectángulo de la ventana en primer plano si es una ventana "normal" de otra aplicación.
#[cfg(windows)]
fn foreground_rect() -> Option<windows::Win32::Foundation::RECT> {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::System::Threading::GetCurrentProcessId;
    use windows::Win32::UI::WindowsAndMessaging::*;
    unsafe {
        let fg = GetForegroundWindow();
        if fg.is_invalid() || !IsWindowVisible(fg).as_bool() || IsIconic(fg).as_bool() {
            return None;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(fg, Some(&mut pid));
        if pid == GetCurrentProcessId() {
            return None; // somos nosotros (menú subido al frente)
        }
        let mut class = [0u16; 64];
        let n = GetClassNameW(fg, &mut class) as usize;
        let class = String::from_utf16_lossy(&class[..n]);
        if matches!(class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "SHELLDLL_DefView") {
            return None; // escritorio o barra de tareas
        }
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(fg, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut _, 4);
        if cloaked != 0 {
            return None; // ventana "fantasma" (apps UWP suspendidas)
        }
        let mut r = RECT::default();
        GetWindowRect(fg, &mut r).ok()?;
        Some(r)
    }
}

/// ¿La ventana tapa (casi) toda el área?
#[cfg(windows)]
fn covers(r: &windows::Win32::Foundation::RECT, area: Area) -> bool {
    let (l, t, rr, b) = area;
    let iw = (rr.min(r.right) - l.max(r.left)).max(0) as i64;
    let ih = (b.min(r.bottom) - t.max(r.top)).max(0) as i64;
    let total = ((rr - l).max(1) as i64) * ((b - t).max(1) as i64);
    iw * ih * 100 >= total * 95
}

/// Estado de pausa: global (pantalla completa) o por monitor (una ventana lo tapa). `PAUSED` solo es `true`
/// cuando no se ve ninguna ventana del menú: es lo que detiene los hilos de datos.
#[cfg(windows)]
fn spawn_pause(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last = String::new();
        loop {
            let areas = AREAS.lock().map(|a| a.clone()).unwrap_or_default();
            let reason = global_reason();
            let fg = if reason.is_none() { foreground_rect() } else { None };
            let covered: Vec<String> = match (&reason, &fg) {
                (Some(_), _) => areas.iter().map(|(k, _)| k.clone()).collect(),
                (None, Some(r)) => areas.iter().filter(|(_, a)| covers(r, *a)).map(|(k, _)| k.clone()).collect(),
                _ => Vec::new(),
            };
            let reason = reason.or(if !areas.is_empty() && covered.len() == areas.len() { Some("una ventana tapa el menú") } else { None });
            let paused = reason.is_some();
            PAUSED.store(paused, Ordering::SeqCst);
            let payload = serde_json::json!({ "paused": paused, "reason": reason, "covered": covered });
            let s = payload.to_string();
            if s != last {
                let _ = app.emit("pause-changed", payload);
                last = s;
            }
            std::thread::sleep(Duration::from_millis(700));
        }
    });
}

// ------------------------------------------------------------------------- audio del sistema (loopback)

#[cfg(windows)]
mod audio {
    use super::*;
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use cpal::{ErrorKind, FromSample, Sample, SampleFormat};
    use rustfft::{num_complex::Complex, FftPlanner};
    use std::sync::{Arc, Mutex};

    const N: usize = 2048; // muestras por análisis
    pub const BANDS: usize = 32;

    /// Últimas N muestras mono, en un buffer circular.
    struct Ring {
        buf: Vec<f32>,
        pos: usize,
    }

    fn feed<T: Copy>(data: &[T], channels: usize, ring: &Mutex<Ring>)
    where
        f32: FromSample<T>,
    {
        if let Ok(mut r) = ring.lock() {
            for frame in data.chunks(channels.max(1)) {
                let mono = frame.iter().map(|&s| f32::from_sample(s)).sum::<f32>() / frame.len() as f32;
                let p = r.pos;
                r.buf[p] = mono;
                r.pos = (p + 1) % N;
            }
        }
    }

    fn build<T>(
        dev: &cpal::Device,
        cfg: &cpal::SupportedStreamConfig,
        ring: Arc<Mutex<Ring>>,
        err: impl FnMut(cpal::Error) + Send + 'static,
    ) -> Result<cpal::Stream, cpal::Error>
    where
        T: cpal::SizedSample + Send + 'static,
        f32: FromSample<T>,
    {
        let ch = cfg.channels() as usize;
        dev.build_input_stream(
            cfg.clone().into(),
            move |data: &[T], _: &_| feed(data, ch, &ring),
            err,
            None,
        )
    }

    pub fn run(app: &AppHandle) -> Result<(), String> {
        let host = cpal::default_host();
        // Un dispositivo de SALIDA usado como entrada = captura de lo que suena en el PC (WASAPI loopback).
        let dev = host.default_output_device().ok_or("no hay dispositivo de salida de audio")?;
        let cfg = dev.default_output_config().map_err(|e| e.to_string())?;
        let sr = cfg.sample_rate() as f32;
        let ring = Arc::new(Mutex::new(Ring { buf: vec![0.0; N], pos: 0 }));
        // Solo los errores de verdad reinician la captura. `DeviceChanged` (ruta de audio redirigida, el flujo
        // sigue activo), `Xrun` (pérdida puntual de muestras), `RealtimeDenied` y `DeviceBusy` son avisos:
        // se anotan para el panel de diagnóstico pero no se reconstruye nada.
        let fatal: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
        let notes: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
        let (fatal2, notes2) = (fatal.clone(), notes.clone());
        let err = move |e: cpal::Error| {
            let text = format!("{:?}: {e}", e.kind());
            match e.kind() {
                ErrorKind::DeviceChanged | ErrorKind::Xrun | ErrorKind::RealtimeDenied | ErrorKind::DeviceBusy => {
                    if let Ok(mut n) = notes2.lock() {
                        *n = Some(text);
                    }
                }
                _ => {
                    if let Ok(mut f) = fatal2.lock() {
                        *f = Some(text);
                    }
                }
            }
        };

        let stream = match cfg.sample_format() {
            SampleFormat::F32 => build::<f32>(&dev, &cfg, ring.clone(), err),
            SampleFormat::I16 => build::<i16>(&dev, &cfg, ring.clone(), err),
            SampleFormat::I32 => build::<i32>(&dev, &cfg, ring.clone(), err),
            other => return Err(format!("formato de audio no soportado: {other}")),
        }
        .map_err(|e| e.to_string())?;
        stream.play().map_err(|e| e.to_string())?;
        super::log(app, format!("audio: capturando {} Hz, {} canales", sr as u32, cfg.channels()));

        let fft = FftPlanner::<f32>::new().plan_fft_forward(N);
        let window: Vec<f32> =
            (0..N).map(|i| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (N as f32 - 1.0)).cos()).collect();
        // Bordes de banda logarítmicos entre 40 Hz y 16 kHz → índices de la FFT.
        let hz = |i: usize| 40.0f32 * (16000.0f32 / 40.0).powf(i as f32 / BANDS as f32);
        let edges: Vec<usize> =
            (0..=BANDS).map(|i| ((hz(i) * N as f32 / sr) as usize).clamp(1, N / 2 - 1)).collect();
        let mut smooth = [0.0f32; BANDS];
        let mut scratch = vec![Complex { re: 0.0, im: 0.0 }; N];

        let mut last_note = String::new();
        let mut note_count = 0u32;
        loop {
            if let Some(why) = fatal.lock().ok().and_then(|f| f.clone()) {
                return Err(why);
            }
            // Un aviso nuevo se anota (como máximo 5 veces, para no inundar el panel).
            if let Some(n) = notes.lock().ok().and_then(|mut n| n.take()) {
                if n != last_note && note_count < 5 {
                    super::log(app, format!("audio (aviso, sigue activo): {n}"));
                    note_count += 1;
                    last_note = n;
                }
            }
            std::thread::sleep(Duration::from_millis(33)); // ~30 Hz
            if PAUSED.load(Ordering::Relaxed) {
                continue;
            }
            {
                let r = ring.lock().map_err(|_| "ring envenenado".to_string())?;
                for i in 0..N {
                    scratch[i] = Complex { re: r.buf[(r.pos + i) % N] * window[i], im: 0.0 };
                }
            }
            fft.process(&mut scratch);
            for b in 0..BANDS {
                let (lo, hi) = (edges[b], edges[b + 1].max(edges[b] + 1));
                let peak = scratch[lo..hi.min(N / 2)].iter().map(|c| c.norm()).fold(0.0f32, f32::max);
                let amp = peak / (N as f32 / 4.0); // ~1.0 = senoidal a fondo de escala
                let db = 20.0 * amp.max(1e-6).log10(); // 0 dB = máximo
                let v = ((db + 66.0) / 60.0).clamp(0.0, 1.0); // -66..-6 dB → 0..1
                smooth[b] = if v > smooth[b] { v } else { smooth[b] * 0.86 + v * 0.14 };
            }
            let avg = |a: usize, z: usize| smooth[a..z].iter().sum::<f32>() / (z - a) as f32;
            let _ = app.emit(
                "audio",
                serde_json::json!({ "bands": smooth, "bass": avg(0, 5), "mid": avg(5, 18), "hi": avg(18, BANDS) }),
            );
        }
    }
}

#[cfg(windows)]
fn spawn_audio(app: AppHandle) {
    std::thread::spawn(move || loop {
        if let Err(e) = audio::run(&app) {
            log(&app, format!("audio: error, reiniciando captura en 3 s — {e}"));
        }
        std::thread::sleep(Duration::from_secs(3));
    });
}

// ---------------------------------------------------------------------------- canción en reproducción

#[cfg(windows)]
fn read_now_playing() -> windows::core::Result<serde_json::Value> {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    let mgr = Manager::RequestAsync()?.join()?;
    let Ok(session) = mgr.GetCurrentSession() else {
        return Ok(serde_json::Value::Null); // nada reproduciendo
    };
    let props = session.TryGetMediaPropertiesAsync()?.join()?;
    let playing = session.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing;
    Ok(serde_json::json!({
        "title": props.Title()?.to_string(),
        "artist": props.Artist()?.to_string(),
        "playing": playing,
    }))
}

#[cfg(windows)]
fn spawn_nowplaying(app: AppHandle) {
    std::thread::spawn(move || {
        use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};
        unsafe {
            let _ = RoInitialize(RO_INIT_MULTITHREADED);
        }
        let mut last = String::from("?");
        loop {
            if !PAUSED.load(Ordering::Relaxed) {
                match read_now_playing() {
                    Ok(v) => {
                        let s = v.to_string();
                        if s != last {
                            let _ = app.emit("nowplaying", &v);
                            last = s;
                        }
                    }
                    Err(e) => {
                        let s = format!("err:{e}");
                        if s != last {
                            log(&app, format!("canción: {e}"));
                            last = s;
                        }
                    }
                }
            }
            std::thread::sleep(Duration::from_secs(2));
        }
    });
}
