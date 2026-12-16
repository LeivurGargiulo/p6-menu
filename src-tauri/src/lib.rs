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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![launch])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
