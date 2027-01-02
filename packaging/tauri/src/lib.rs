use serde::Serialize;
use sysinfo::System;

#[cfg(unix)]
use std::io::{BufRead, BufReader, Write};
#[cfg(unix)]
use std::os::unix::net::UnixStream;
#[cfg(unix)]
use std::time::Duration;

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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<serde_json::Value>,
}

#[cfg(unix)]
fn call_hald_unix(payload: serde_json::Value) -> Result<serde_json::Value, String> {
    let sock_path = std::env::var("NOS_HALD_SOCKET").unwrap_or_else(|_| {
        if let Ok(xdg) = std::env::var("XDG_RUNTIME_DIR") {
            format!("{xdg}/nos-hald.sock")
        } else {
            "/tmp/nos-hald.sock".to_string()
        }
    });

    let mut stream = UnixStream::connect(&sock_path)
        .map_err(|e| format!("Unable to connect to nos-hald at {sock_path}: {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(2500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(1500)));

    let line = format!("{payload}\n");
    stream
        .write_all(line.as_bytes())
        .map_err(|e| format!("Failed writing to nos-hald: {e}"))?;

    let mut reader = BufReader::new(stream);
    let mut reply = String::new();
    reader
        .read_line(&mut reply)
        .map_err(|e| format!("Failed reading from nos-hald: {e}"))?;

    serde_json::from_str::<serde_json::Value>(reply.trim())
        .map_err(|e| format!("Invalid JSON reply from nos-hald: {e}"))
}

#[cfg(not(unix))]
fn call_hald_unix(_payload: serde_json::Value) -> Result<serde_json::Value, String> {
    Err("nos-hald Unix socket bridge is supported on Linux/Unix hosts only.".to_string())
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

/// Generic authenticated RPC wrapper forwarding Tauri IPC calls to C11 `nos-hald`.
#[tauri::command]
fn nos_hald_rpc(method: String, params: Option<serde_json::Value>) -> ActionResult {
    let allowed = [
        "ping",
        "metrics",
        "procs",
        "hal_probe",
        "desktop_apps",
        "audio_set",
        "cgroup_freeze",
    ];
    if !allowed.contains(&method.as_str()) {
        return ActionResult {
            ok: false,
            message: format!("RPC method '{method}' is not allowlisted for direct Tauri passthrough."),
            data: None,
        };
    }

    let mut req = match params {
        Some(serde_json::Value::Object(map)) => map,
        _ => serde_json::Map::new(),
    };
    req.insert("id".to_string(), serde_json::Value::from(1));
    req.insert("method".to_string(), serde_json::Value::String(method));

    match call_hald_unix(serde_json::Value::Object(req)) {
        Ok(val) => {
            let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
            let msg = val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or(if ok { "OK" } else { "nos-hald RPC failed" })
                .to_string();
            ActionResult {
                ok,
                message: msg,
                data: Some(val),
            }
        }
        Err(err) => ActionResult {
            ok: false,
            message: err,
            data: None,
        },
    }
}

/// Power actions are forwarded over 0600 Unix socket to `nos-hald` / logind.
#[tauri::command]
fn nos_power_action(action: String) -> ActionResult {
    match action.as_str() {
        "suspend" | "reboot" | "shutdown" => {
            let req = serde_json::json!({
                "id": 1,
                "method": "power_action",
                "action": action,
            });
            match call_hald_unix(req) {
                Ok(val) => {
                    let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
                    let msg = val
                        .get("error")
                        .and_then(|v| v.as_str())
                        .unwrap_or(if ok { "Dispatched power action" } else { "Power action denied" })
                        .to_string();
                    ActionResult { ok, message: msg, data: Some(val) }
                }
                Err(err) => ActionResult { ok: false, message: err, data: None },
            }
        }
        _ => ActionResult {
            ok: false,
            message: "Unsupported power action.".to_string(),
            data: None,
        },
    }
}

/// Launches an allowlisted `.desktop` entry via `nos-hald`.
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
            data: None,
        };
    }
    let req = serde_json::json!({
        "id": 1,
        "method": "launch_app",
        "desktop_id": desktop_id,
    });
    match call_hald_unix(req) {
        Ok(val) => {
            let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
            let msg = val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or(if ok { "Launched desktop app" } else { "Launch failed" })
                .to_string();
            ActionResult { ok, message: msg, data: Some(val) }
        }
        Err(err) => ActionResult { ok: false, message: err, data: None },
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            nos_host_metrics,
            nos_hald_rpc,
            nos_power_action,
            nos_launch_desktop_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running nOS desktop runtime");
}
