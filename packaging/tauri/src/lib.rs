use serde::Serialize;
use sysinfo::System;

#[derive(Debug, Serialize)]
pub struct HostMetrics {
    pub cpu_cores: usize,
    pub total_memory_bytes: u64,
    pub used_memory_bytes: u64,
    pub os_name: String,
    pub kernel_version: String,
}

#[derive(Debug, Serialize)]
pub struct ActionResult {
    pub ok: bool,
    pub message: String,
}

#[tauri::command]
fn nos_host_metrics() -> HostMetrics {
    let mut sys = System::new_all();
    sys.refresh_memory();
    HostMetrics {
        cpu_cores: sys.cpus().len().max(1),
        total_memory_bytes: sys.total_memory(),
        used_memory_bytes: sys.used_memory(),
        os_name: System::name().unwrap_or_else(|| "Linux".to_string()),
        kernel_version: System::kernel_version().unwrap_or_else(|| "unknown".to_string()),
    }
}

/// Power actions are forwarded only to `nos-hald` / logind in linux-session mode.
/// This safe default refuses privileged actions unless the session daemon is active.
#[tauri::command]
fn nos_power_action(action: String) -> ActionResult {
    match action.as_str() {
        "suspend" | "reboot" | "shutdown" => ActionResult {
            ok: false,
            message: format!("Power action '{action}' requires active nos-hald linux-session daemon."),
        },
        _ => ActionResult {
            ok: false,
            message: "Unsupported power action.".to_string(),
        },
    }
}

/// Launches an allowlisted `.desktop` entry when running under linux-session.
#[tauri::command]
fn nos_launch_desktop_app(desktop_id: String) -> ActionResult {
    let valid = !desktop_id.is_empty()
        && desktop_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_');
    if !valid {
        return ActionResult {
            ok: false,
            message: "Invalid desktop entry identifier.".to_string(),
        };
    }
    ActionResult {
        ok: false,
        message: format!("Desktop app launch for '{desktop_id}' delegates to nos-hald."),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            nos_host_metrics,
            nos_power_action,
            nos_launch_desktop_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running nOS desktop runtime");
}
