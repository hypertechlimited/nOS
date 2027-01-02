use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use sysinfo::System;
use tauri::ipc::Channel;
use tauri::State;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{mpsc, Mutex};

#[cfg(unix)]
use tokio::net::UnixStream;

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

#[derive(Debug, Serialize)]
pub struct RuntimeCapabilities {
    pub runtime: &'static str,
    pub ipc_mode: &'static str,
    pub os_name: String,
    pub arch: &'static str,
    pub session_type: String,
    pub wayland_display: Option<String>,
    pub hald_socket_path: Option<String>,
    pub hald_reachable: bool,
    pub dbus_enabled: bool,
    pub hald_features: Vec<&'static str>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PtyStreamEvent {
    Opened { pty_id: i64, cols: u16, rows: u16 },
    Data { pty_id: i64, chunk: String },
    Exit { pty_id: i64, code: i32 },
    Error { pty_id: i64, message: String },
}

#[derive(Debug, Serialize)]
pub struct DbusBridgeStatus {
    pub compiled: bool,
    pub session_bus_present: bool,
    pub system_bus_present: bool,
    pub targets: Vec<&'static str>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum LspStreamEvent {
    Opened { session_id: i64, server: String, workspace_root: String },
    Message { session_id: i64, payload: String },
    Stderr { session_id: i64, chunk: String },
    Exit { session_id: i64, code: Option<i32> },
    Error { session_id: i64, message: String },
}

const MAX_LSP_SESSIONS: usize = 8;
const MAX_LSP_SEND_BYTES: usize = 2 * 1024 * 1024;
const MAX_LSP_FRAME_BYTES: usize = 8 * 1024 * 1024;
const MAX_GIT_OUTPUT_BYTES: usize = 512 * 1024;

fn resolve_allowlisted_lsp(server: &str) -> Option<(&'static str, &'static [&'static str])> {
    match server {
        "rust-analyzer" => Some(("rust-analyzer", &[])),
        "clangd" => Some(("clangd", &[])),
        "pyright" => Some(("pyright-langserver", &["--stdio"])),
        "typescript" => Some(("typescript-language-server", &["--stdio"])),
        "gopls" => Some(("gopls", &[])),
        "zls" => Some(("zls", &[])),
        _ => None,
    }
}

fn validate_directory_root(raw: &str) -> Result<PathBuf, String> {
    if raw.is_empty() || raw.contains('\0') {
        return Err("Workspace path is empty or invalid.".to_string());
    }
    let canon = std::fs::canonicalize(raw)
        .map_err(|e| format!("Unable to resolve directory '{raw}': {e}"))?;
    if !canon.is_dir() {
        return Err(format!("Path '{raw}' is not a directory."));
    }
    Ok(canon)
}

fn validate_repo_relative_path(repo_root: &Path, raw: &str) -> Result<String, String> {
    if raw.is_empty() || raw.contains('\0') {
        return Err("File path is empty or invalid.".to_string());
    }
    let normalized = raw.replace('\\', "/");
    if normalized.starts_with('-') {
        return Err("File path must not start with '-'.".to_string());
    }
    let candidate = Path::new(&normalized);
    if candidate.is_absolute() {
        return Err("File path must be relative to the repository root.".to_string());
    }
    for comp in candidate.components() {
        match comp {
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("File path must stay within the repository root.".to_string());
            }
            _ => {}
        }
    }
    let joined = repo_root.join(candidate);
    if joined.exists() {
        let canon = std::fs::canonicalize(&joined)
            .map_err(|e| format!("Unable to resolve file '{raw}': {e}"))?;
        if !canon.starts_with(repo_root) {
            return Err("File path resolves outside the repository root.".to_string());
        }
    }
    Ok(normalized)
}

struct LspSession {
    stdin: Arc<Mutex<ChildStdin>>,
    child: Arc<Mutex<Child>>,
}

/// Async stdio session pool for allowlisted Language Server Protocol (LSP) processes.
/// Streams `Content-Length` framed JSON-RPC messages over Tauri v2 `Channel<LspStreamEvent>`.
pub struct LspPool {
    next_id: AtomicI64,
    sessions: Arc<Mutex<HashMap<i64, LspSession>>>,
}

impl LspPool {
    pub fn new() -> Self {
        Self {
            next_id: AtomicI64::new(1),
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn open_session(
        &self,
        server: String,
        workspace_root: String,
        on_event: Channel<LspStreamEvent>,
    ) -> Result<i64, String> {
        let (bin, args) = resolve_allowlisted_lsp(&server)
            .ok_or_else(|| format!("LSP server '{server}' is not in the native allowlist."))?;
        let root_path = validate_directory_root(&workspace_root)?;

        {
            let map = self.sessions.lock().await;
            if map.len() >= MAX_LSP_SESSIONS {
                return Err(format!("Maximum concurrent LSP sessions ({MAX_LSP_SESSIONS}) reached."));
            }
        }

        let mut cmd = Command::new(bin);
        cmd.args(args)
            .current_dir(&root_path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to launch '{bin}': {e}"))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| format!("Failed to attach stdin for '{bin}'."))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| format!("Failed to attach stdout for '{bin}'."))?;
        let stderr = child.stderr.take();

        let session_id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let child_arc = Arc::new(Mutex::new(child));
        let stdin_arc = Arc::new(Mutex::new(stdin));

        self.sessions.lock().await.insert(
            session_id,
            LspSession {
                stdin: Arc::clone(&stdin_arc),
                child: Arc::clone(&child_arc),
            },
        );

        let root_display = root_path.to_string_lossy().to_string();
        let _ = on_event.send(LspStreamEvent::Opened {
            session_id,
            server: server.clone(),
            workspace_root: root_display,
        });

        // Stream framed LSP stdout messages
        let sessions_ref = Arc::clone(&self.sessions);
        let on_event_out = on_event.clone();
        let child_wait_ref = Arc::clone(&child_arc);
        tauri::async_runtime::spawn(async move {
            let mut reader = BufReader::new(stdout);
            let mut header_line = String::new();
            loop {
                let mut content_length: Option<usize> = None;
                let mut eof = false;
                loop {
                    header_line.clear();
                    match reader.read_line(&mut header_line).await {
                        Ok(0) => {
                            eof = true;
                            break;
                        }
                        Ok(_) => {
                            let trimmed = header_line.trim();
                            if trimmed.is_empty() {
                                break;
                            }
                            if let Some((k, v)) = trimmed.split_once(':') {
                                if k.trim().eq_ignore_ascii_case("content-length") {
                                    if let Ok(n) = v.trim().parse::<usize>() {
                                        content_length = Some(n);
                                    }
                                }
                            }
                        }
                        Err(err) => {
                            let _ = on_event_out.send(LspStreamEvent::Error {
                                session_id,
                                message: format!("LSP stdout read error: {err}"),
                            });
                            eof = true;
                            break;
                        }
                    }
                }
                if eof {
                    break;
                }
                let Some(len) = content_length else {
                    continue;
                };
                if len == 0 || len > MAX_LSP_FRAME_BYTES {
                    let _ = on_event_out.send(LspStreamEvent::Error {
                        session_id,
                        message: format!("Rejected LSP frame of {len} bytes."),
                    });
                    break;
                }
                let mut body = vec![0u8; len];
                if let Err(err) = reader.read_exact(&mut body).await {
                    let _ = on_event_out.send(LspStreamEvent::Error {
                        session_id,
                        message: format!("LSP body read error: {err}"),
                    });
                    break;
                }
                let payload = String::from_utf8_lossy(&body).to_string();
                if on_event_out
                    .send(LspStreamEvent::Message { session_id, payload })
                    .is_err()
                {
                    break;
                }
            }

            sessions_ref.lock().await.remove(&session_id);
            let exit_code = {
                let mut ch = child_wait_ref.lock().await;
                let _ = ch.kill().await;
                ch.wait().await.ok().and_then(|s| s.code())
            };
            let _ = on_event_out.send(LspStreamEvent::Exit {
                session_id,
                code: exit_code,
            });
        });

        // Stream LSP stderr diagnostics without blocking stdout
        if let Some(err_stream) = stderr {
            let on_event_err = on_event;
            tauri::async_runtime::spawn(async move {
                let mut lines = BufReader::new(err_stream).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if on_event_err
                        .send(LspStreamEvent::Stderr {
                            session_id,
                            chunk: line,
                        })
                        .is_err()
                    {
                        break;
                    }
                }
            });
        }

        Ok(session_id)
    }

    pub async fn send_message(&self, session_id: i64, json_payload: &str) -> Result<(), String> {
        let raw_bytes = json_payload.as_bytes();
        if raw_bytes.is_empty() || raw_bytes.len() > MAX_LSP_SEND_BYTES {
            return Err(format!("LSP payload must be between 1 and {MAX_LSP_SEND_BYTES} bytes."));
        }
        // Validate JSON syntax before framing onto stdio
        serde_json::from_str::<serde_json::Value>(json_payload)
            .map_err(|e| format!("Invalid LSP JSON-RPC payload: {e}"))?;

        let stdin_arc = {
            let map = self.sessions.lock().await;
            map.get(&session_id)
                .map(|s| Arc::clone(&s.stdin))
                .ok_or_else(|| format!("LSP session {session_id} not found."))?
        };

        let header = format!("Content-Length: {}\r\n\r\n", raw_bytes.len());
        let mut stdin = stdin_arc.lock().await;
        tokio::time::timeout(Duration::from_millis(2000), async {
            stdin.write_all(header.as_bytes()).await?;
            stdin.write_all(raw_bytes).await?;
            stdin.flush().await
        })
        .await
        .map_err(|_| "Timed out writing to LSP stdin.".to_string())?
        .map_err(|e| format!("Failed writing to LSP stdin: {e}"))
    }

    pub async fn close_session(&self, session_id: i64) -> Result<(), String> {
        let session = self.sessions.lock().await.remove(&session_id);
        let Some(s) = session else {
            return Err(format!("LSP session {session_id} not found."));
        };
        let mut child = s.child.lock().await;
        let _ = child.kill().await;
        let _ = child.wait().await;
        Ok(())
    }
}

impl Default for LspPool {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(unix)]
fn resolve_hald_socket_path() -> String {
    std::env::var("NOS_HALD_SOCKET").unwrap_or_else(|_| {
        if let Ok(xdg) = std::env::var("XDG_RUNTIME_DIR") {
            format!("{xdg}/nos-hald.sock")
        } else {
            "/tmp/nos-hald.sock".to_string()
        }
    })
}

/// Persistent async multiplexed Unix socket pool connecting Tauri v2 to C11 `nos-hald`.
/// Eliminates per-command blocking reconnect overhead and avoids Express / WebSocket hops.
pub struct HaldPool {
    next_id: AtomicI64,
    #[cfg(unix)]
    writer: Mutex<Option<tokio::io::WriteHalf<UnixStream>>>,
    pending: Arc<Mutex<HashMap<i64, tokio::sync::oneshot::Sender<serde_json::Value>>>>,
    pty_channels: Arc<Mutex<HashMap<i64, Channel<PtyStreamEvent>>>>,
    telemetry_tx: Mutex<Option<mpsc::Sender<()>>>,
}

impl HaldPool {
    pub fn new() -> Self {
        Self {
            next_id: AtomicI64::new(1),
            #[cfg(unix)]
            writer: Mutex::new(None),
            pending: Arc::new(Mutex::new(HashMap::new())),
            pty_channels: Arc::new(Mutex::new(HashMap::new())),
            telemetry_tx: Mutex::new(None),
        }
    }

    #[cfg(unix)]
    async fn ensure_connected(&self) -> Result<(), String> {
        let mut guard = self.writer.lock().await;
        if guard.is_some() {
            return Ok(());
        }

        let sock_path = resolve_hald_socket_path();
        let stream = tokio::time::timeout(
            Duration::from_millis(2000),
            UnixStream::connect(&sock_path),
        )
        .await
        .map_err(|_| format!("Timed out connecting to nos-hald at {sock_path}"))?
        .map_err(|e| format!("Unable to connect to nos-hald at {sock_path}: {e}"))?;

        let (read_half, write_half) = tokio::io::split(stream);
        *guard = Some(write_half);
        drop(guard);

        let pending = Arc::clone(&self.pending);
        let pty_channels = Arc::clone(&self.pty_channels);

        tauri::async_runtime::spawn(async move {
            let mut lines = BufReader::new(read_half).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let Ok(val) = serde_json::from_str::<serde_json::Value>(line.trim()) else {
                    continue;
                };

                // Route asynchronous streaming PTY events straight into the frontend Channel
                if let Some(ev) = val.get("event").and_then(|v| v.as_str()) {
                    let pty_id = val.get("ptyId").and_then(|v| v.as_i64()).unwrap_or(-1);
                    if ev == "pty_data" {
                        let chunk = val
                            .get("data")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        if let Some(ch) = pty_channels.lock().await.get(&pty_id) {
                            let _ = ch.send(PtyStreamEvent::Data { pty_id, chunk });
                        }
                        continue;
                    }
                    if ev == "pty_exit" {
                        let code = val.get("code").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
                        if let Some(ch) = pty_channels.lock().await.remove(&pty_id) {
                            let _ = ch.send(PtyStreamEvent::Exit { pty_id, code });
                        }
                        continue;
                    }
                }

                // Resolve RPC response by request id
                if let Some(id) = val.get("id").and_then(|v| v.as_i64()) {
                    if let Some(tx) = pending.lock().await.remove(&id) {
                        let _ = tx.send(val);
                    }
                }
            }

            // Connection closed: fail all pending RPCs and notify open PTY streams cleanly
            let mut pending_map = pending.lock().await;
            for (_, tx) in pending_map.drain() {
                let _ = tx.send(serde_json::json!({
                    "ok": false,
                    "error": "nos-hald connection closed"
                }));
            }
            drop(pending_map);

            let mut pty_map = pty_channels.lock().await;
            for (pty_id, ch) in pty_map.drain() {
                let _ = ch.send(PtyStreamEvent::Error {
                    pty_id,
                    message: "nos-hald stream disconnected".to_string(),
                });
            }
        });

        Ok(())
    }

    #[cfg(unix)]
    pub async fn call(&self, mut payload: serde_json::Value) -> Result<serde_json::Value, String> {
        self.ensure_connected().await?;
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);

        let obj = payload
            .as_object_mut()
            .ok_or_else(|| "HAL RPC payload must be a JSON object.".to_string())?;
        obj.insert("id".to_string(), serde_json::Value::from(id));

        let (tx, rx) = tokio::sync::oneshot::channel();
        self.pending.lock().await.insert(id, tx);

        let line = format!("{payload}\n");
        let write_result = {
            let mut guard = self.writer.lock().await;
            match guard.as_mut() {
                Some(w) => {
                    let res = tokio::time::timeout(
                        Duration::from_millis(1500),
                        w.write_all(line.as_bytes()),
                    )
                    .await;
                    match res {
                        Ok(Ok(())) => Ok(()),
                        Ok(Err(e)) => {
                            *guard = None;
                            Err(format!("Failed writing to nos-hald: {e}"))
                        }
                        Err(_) => {
                            *guard = None;
                            Err("Timed out writing to nos-hald.".to_string())
                        }
                    }
                }
                None => Err("nos-hald socket not connected.".to_string()),
            }
        };

        if let Err(err) = write_result {
            self.pending.lock().await.remove(&id);
            return Err(err);
        }

        match tokio::time::timeout(Duration::from_millis(3000), rx).await {
            Ok(Ok(val)) => Ok(val),
            Ok(Err(_)) => {
                self.pending.lock().await.remove(&id);
                Err("nos-hald dropped RPC reply channel.".to_string())
            }
            Err(_) => {
                self.pending.lock().await.remove(&id);
                Err("Timed out waiting for nos-hald reply.".to_string())
            }
        }
    }

    #[cfg(not(unix))]
    pub async fn call(&self, _payload: serde_json::Value) -> Result<serde_json::Value, String> {
        Err("nos-hald Unix socket bridge is supported on Linux/Unix hosts only.".to_string())
    }

    pub async fn register_pty_channel(&self, pty_id: i64, channel: Channel<PtyStreamEvent>) {
        self.pty_channels.lock().await.insert(pty_id, channel);
    }

    pub async fn remove_pty_channel(&self, pty_id: i64) {
        self.pty_channels.lock().await.remove(&pty_id);
    }

    pub async fn stop_telemetry_stream(&self) {
        if let Some(tx) = self.telemetry_tx.lock().await.take() {
            let _ = tx.send(()).await;
        }
    }
}

impl Default for HaldPool {
    fn default() -> Self {
        Self::new()
    }
}

#[tauri::command]
async fn nos_runtime_capabilities() -> RuntimeCapabilities {
    #[cfg(unix)]
    let (hald_socket_path, hald_reachable) = {
        let p = resolve_hald_socket_path();
        let reachable = tokio::time::timeout(
            Duration::from_millis(350),
            UnixStream::connect(&p),
        )
        .await
        .map(|r| r.is_ok())
        .unwrap_or(false);
        (Some(p), reachable)
    };
    #[cfg(not(unix))]
    let (hald_socket_path, hald_reachable) = (None::<String>, false);

    let session_type = std::env::var("XDG_SESSION_TYPE").unwrap_or_else(|_| "desktop".to_string());
    let wayland_display = std::env::var("WAYLAND_DISPLAY").ok();

    RuntimeCapabilities {
        runtime: "tauri-v2",
        ipc_mode: "tokio-multiplexed-unix-channel",
        os_name: System::name().unwrap_or_else(|| std::env::consts::OS.to_string()),
        arch: std::env::consts::ARCH,
        session_type,
        wayland_display,
        hald_socket_path,
        hald_reachable,
        dbus_enabled: cfg!(feature = "dbus"),
        hald_features: vec![
            "metrics",
            "procs",
            "hal_probe",
            "desktop_apps",
            "audio_set",
            "cgroup_freeze",
            "pty_rpc",
            "pty_stream_channel",
            "telemetry_stream_channel",
            "lsp_stdio_channel",
            "git_readonly",
        ],
    }
}

#[tauri::command]
fn nos_dbus_status() -> DbusBridgeStatus {
    DbusBridgeStatus {
        compiled: cfg!(feature = "dbus"),
        session_bus_present: std::env::var("DBUS_SESSION_BUS_ADDRESS").is_ok(),
        system_bus_present: std::path::Path::new("/run/dbus/system_bus_socket").exists(),
        targets: vec![
            "org.freedesktop.NetworkManager",
            "org.bluez",
            "org.freedesktop.UPower",
            "org.freedesktop.portal.Desktop",
            "org.freedesktop.login1",
        ],
    }
}

#[tauri::command]
async fn nos_host_metrics() -> HostMetrics {
    tauri::async_runtime::spawn_blocking(|| {
        let mut sys = System::new_all();
        sys.refresh_memory();
        HostMetrics {
            cpu_cores: sys.cpus().len().max(1),
            total_memory_bytes: sys.total_memory(),
            used_memory_bytes: sys.used_memory(),
            os_name: System::name().unwrap_or_else(|| "Linux".to_string()),
            kernel_version: System::kernel_version().unwrap_or_else(|| "unknown".to_string()),
        }
    })
    .await
    .unwrap_or(HostMetrics {
        cpu_cores: 1,
        total_memory_bytes: 0,
        used_memory_bytes: 0,
        os_name: "Linux".to_string(),
        kernel_version: "unknown".to_string(),
    })
}

/// Multiplexed async RPC wrapper forwarding allowlisted calls to C11 `nos-hald`.
#[tauri::command]
async fn nos_hald_rpc(
    pool: State<'_, HaldPool>,
    method: String,
    params: Option<serde_json::Value>,
) -> Result<ActionResult, String> {
    let allowed = [
        "ping",
        "metrics",
        "procs",
        "proc_signal",
        "proc_renice",
        "hal_probe",
        "desktop_apps",
        "audio_set",
        "cgroup_freeze",
        "pty_spawn",
        "pty_input",
        "pty_resize",
        "pty_close",
    ];
    if !allowed.contains(&method.as_str()) {
        return Ok(ActionResult {
            ok: false,
            message: format!("RPC method '{method}' is not allowlisted for direct Tauri passthrough."),
            data: None,
        });
    }

    let mut req = match params {
        Some(serde_json::Value::Object(map)) => map,
        _ => serde_json::Map::new(),
    };
    req.insert("method".to_string(), serde_json::Value::String(method));

    match pool.call(serde_json::Value::Object(req)).await {
        Ok(val) => {
            let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
            let msg = val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or(if ok { "OK" } else { "nos-hald RPC failed" })
                .to_string();
            Ok(ActionResult {
                ok,
                message: msg,
                data: Some(val),
            })
        }
        Err(err) => Ok(ActionResult {
            ok: false,
            message: err,
            data: None,
        }),
    }
}

/// Opens a native PTY session inside `nos-hald` and streams `pty_data` / `pty_exit`
/// directly over a Tauri v2 `Channel<PtyStreamEvent>` with zero Express/WebSocket hop.
#[tauri::command]
async fn nos_pty_stream_open(
    pool: State<'_, HaldPool>,
    cwd: Option<String>,
    cols: Option<u16>,
    rows: Option<u16>,
    on_event: Channel<PtyStreamEvent>,
) -> Result<ActionResult, String> {
    let safe_cols = cols.unwrap_or(80).clamp(20, 320);
    let safe_rows = rows.unwrap_or(24).clamp(5, 120);
    let req = serde_json::json!({
        "method": "pty_spawn",
        "cwd": cwd.unwrap_or_default(),
        "cols": safe_cols,
        "rows": safe_rows,
    });

    match pool.call(req).await {
        Ok(val) => {
            let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
            let pty_id = val
                .get("result")
                .and_then(|r| r.get("ptyId"))
                .and_then(|v| v.as_i64())
                .unwrap_or(-1);
            if ok && pty_id > 0 {
                pool.register_pty_channel(pty_id, on_event.clone()).await;
                let _ = on_event.send(PtyStreamEvent::Opened {
                    pty_id,
                    cols: safe_cols,
                    rows: safe_rows,
                });
                Ok(ActionResult {
                    ok: true,
                    message: "PTY stream opened".to_string(),
                    data: Some(serde_json::json!({ "ptyId": pty_id, "cols": safe_cols, "rows": safe_rows })),
                })
            } else {
                let err = val
                    .get("error")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Failed to allocate native PTY")
                    .to_string();
                Ok(ActionResult { ok: false, message: err, data: Some(val) })
            }
        }
        Err(err) => Ok(ActionResult { ok: false, message: err, data: None }),
    }
}

#[tauri::command]
async fn nos_pty_write(
    pool: State<'_, HaldPool>,
    pty_id: i64,
    data: String,
) -> Result<ActionResult, String> {
    let req = serde_json::json!({
        "method": "pty_input",
        "ptyId": pty_id,
        "data": data,
    });
    match pool.call(req).await {
        Ok(val) => Ok(ActionResult {
            ok: val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false),
            message: val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("OK")
                .to_string(),
            data: Some(val),
        }),
        Err(err) => Ok(ActionResult { ok: false, message: err, data: None }),
    }
}

#[tauri::command]
async fn nos_pty_resize(
    pool: State<'_, HaldPool>,
    pty_id: i64,
    cols: u16,
    rows: u16,
) -> Result<ActionResult, String> {
    let req = serde_json::json!({
        "method": "pty_resize",
        "ptyId": pty_id,
        "cols": cols.clamp(20, 320),
        "rows": rows.clamp(5, 120),
    });
    match pool.call(req).await {
        Ok(val) => Ok(ActionResult {
            ok: val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false),
            message: val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("OK")
                .to_string(),
            data: Some(val),
        }),
        Err(err) => Ok(ActionResult { ok: false, message: err, data: None }),
    }
}

#[tauri::command]
async fn nos_pty_close(pool: State<'_, HaldPool>, pty_id: i64) -> Result<ActionResult, String> {
    pool.remove_pty_channel(pty_id).await;
    let req = serde_json::json!({
        "method": "pty_close",
        "ptyId": pty_id,
    });
    match pool.call(req).await {
        Ok(val) => Ok(ActionResult {
            ok: val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false),
            message: val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("Closed")
                .to_string(),
            data: Some(val),
        }),
        Err(err) => Ok(ActionResult { ok: false, message: err, data: None }),
    }
}

/// Adaptive telemetry push stream (1000ms active, 5000ms eco) over `tauri::ipc::Channel`.
#[tauri::command]
async fn nos_telemetry_subscribe(
    pool: State<'_, HaldPool>,
    interval_ms: Option<u64>,
    on_sample: Channel<serde_json::Value>,
) -> Result<ActionResult, String> {
    pool.stop_telemetry_stream().await;
    let cadence = Duration::from_millis(interval_ms.unwrap_or(1500).clamp(500, 10_000));
    let (stop_tx, mut stop_rx) = mpsc::channel::<()>(1);
    *pool.telemetry_tx.lock().await = Some(stop_tx);

    tauri::async_runtime::spawn(async move {
        let mut ticker = tokio::time::interval(cadence);
        loop {
            tokio::select! {
                _ = stop_rx.recv() => break,
                _ = ticker.tick() => {
                    let metrics = tokio::task::spawn_blocking(|| {
                        let mut sys = System::new_all();
                        sys.refresh_memory();
                        serde_json::json!({
                            "cpuCores": sys.cpus().len().max(1),
                            "totalMemoryBytes": sys.total_memory(),
                            "usedMemoryBytes": sys.used_memory(),
                        })
                    }).await.unwrap_or_else(|_| serde_json::json!({}));
                    if on_sample.send(metrics).is_err() {
                        break;
                    }
                }
            }
        }
    });

    Ok(ActionResult {
        ok: true,
        message: "Subscribed to native telemetry stream".to_string(),
        data: Some(serde_json::json!({ "intervalMs": cadence.as_millis() })),
    })
}

/// Power actions are forwarded over 0600 Unix socket to `nos-hald` / logind.
#[tauri::command]
async fn nos_power_action(pool: State<'_, HaldPool>, action: String) -> Result<ActionResult, String> {
    match action.as_str() {
        "suspend" | "reboot" | "shutdown" => {
            let req = serde_json::json!({
                "method": "power_action",
                "action": action,
            });
            match pool.call(req).await {
                Ok(val) => {
                    let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
                    let msg = val
                        .get("error")
                        .and_then(|v| v.as_str())
                        .unwrap_or(if ok { "Dispatched power action" } else { "Power action denied" })
                        .to_string();
                    Ok(ActionResult { ok, message: msg, data: Some(val) })
                }
                Err(err) => Ok(ActionResult { ok: false, message: err, data: None }),
            }
        }
        _ => Ok(ActionResult {
            ok: false,
            message: "Unsupported power action.".to_string(),
            data: None,
        }),
    }
}

/// Launches an allowlisted `.desktop` entry via `nos-hald`.
#[tauri::command]
async fn nos_launch_desktop_app(
    pool: State<'_, HaldPool>,
    desktop_id: String,
) -> Result<ActionResult, String> {
    let valid = !desktop_id.is_empty()
        && desktop_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_');
    if !valid {
        return Ok(ActionResult {
            ok: false,
            message: "Invalid desktop entry identifier.".to_string(),
            data: None,
        });
    }
    let req = serde_json::json!({
        "method": "launch_app",
        "desktop_id": desktop_id,
    });
    match pool.call(req).await {
        Ok(val) => {
            let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
            let msg = val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or(if ok { "Launched desktop app" } else { "Launch failed" })
                .to_string();
            Ok(ActionResult { ok, message: msg, data: Some(val) })
        }
        Err(err) => Ok(ActionResult { ok: false, message: err, data: None }),
    }
}

/// Opens an allowlisted native LSP server over stdio and streams framed JSON-RPC
/// messages straight to the frontend via `Channel<LspStreamEvent>`.
#[tauri::command]
async fn nos_lsp_open(
    lsp_pool: State<'_, LspPool>,
    server: String,
    workspace_root: String,
    on_event: Channel<LspStreamEvent>,
) -> Result<ActionResult, String> {
    match lsp_pool
        .open_session(server.clone(), workspace_root, on_event)
        .await
    {
        Ok(session_id) => Ok(ActionResult {
            ok: true,
            message: format!("Started LSP server '{server}'"),
            data: Some(serde_json::json!({ "sessionId": session_id, "server": server })),
        }),
        Err(err) => Ok(ActionResult {
            ok: false,
            message: err,
            data: None,
        }),
    }
}

#[tauri::command]
async fn nos_lsp_send(
    lsp_pool: State<'_, LspPool>,
    session_id: i64,
    json_payload: String,
) -> Result<ActionResult, String> {
    match lsp_pool.send_message(session_id, &json_payload).await {
        Ok(()) => Ok(ActionResult {
            ok: true,
            message: "Sent LSP message".to_string(),
            data: None,
        }),
        Err(err) => Ok(ActionResult {
            ok: false,
            message: err,
            data: None,
        }),
    }
}

#[tauri::command]
async fn nos_lsp_close(
    lsp_pool: State<'_, LspPool>,
    session_id: i64,
) -> Result<ActionResult, String> {
    match lsp_pool.close_session(session_id).await {
        Ok(()) => Ok(ActionResult {
            ok: true,
            message: "Closed LSP session".to_string(),
            data: None,
        }),
        Err(err) => Ok(ActionResult {
            ok: false,
            message: err,
            data: None,
        }),
    }
}

async fn run_readonly_git(repo_root: &Path, args: &[&str]) -> Result<(bool, String, String, bool), String> {
    let mut cmd = Command::new("git");
    cmd.args(args)
        .current_dir(repo_root)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let output = tokio::time::timeout(Duration::from_millis(5000), cmd.output())
        .await
        .map_err(|_| "Timed out executing read-only git command.".to_string())?
        .map_err(|e| format!("Failed to invoke git: {e}"))?;

    let mut truncated = false;
    let stdout_bytes = if output.stdout.len() > MAX_GIT_OUTPUT_BYTES {
        truncated = true;
        &output.stdout[..MAX_GIT_OUTPUT_BYTES]
    } else {
        &output.stdout[..]
    };
    let stderr_bytes = if output.stderr.len() > MAX_GIT_OUTPUT_BYTES {
        truncated = true;
        &output.stderr[..MAX_GIT_OUTPUT_BYTES]
    } else {
        &output.stderr[..]
    };

    Ok((
        output.status.success(),
        String::from_utf8_lossy(stdout_bytes).to_string(),
        String::from_utf8_lossy(stderr_bytes).to_string(),
        truncated,
    ))
}

/// Read-only porcelain Git status without shell interpolation.
#[tauri::command]
async fn nos_git_status(repo_root: String) -> Result<ActionResult, String> {
    let root = match validate_directory_root(&repo_root) {
        Ok(p) => p,
        Err(err) => {
            return Ok(ActionResult {
                ok: false,
                message: err,
                data: None,
            })
        }
    };
    match run_readonly_git(&root, &["status", "--porcelain=v1", "-b"]).await {
        Ok((ok, stdout, stderr, truncated)) => Ok(ActionResult {
            ok,
            message: if ok {
                "OK".to_string()
            } else {
                stderr.trim().to_string()
            },
            data: Some(serde_json::json!({
                "stdout": stdout,
                "stderr": stderr,
                "truncated": truncated,
            })),
        }),
        Err(err) => Ok(ActionResult {
            ok: false,
            message: err,
            data: None,
        }),
    }
}

/// Read-only Git diff (`--no-ext-diff --no-color`) guarded against flag injection and traversal.
#[tauri::command]
async fn nos_git_diff(
    repo_root: String,
    file_path: Option<String>,
) -> Result<ActionResult, String> {
    let root = match validate_directory_root(&repo_root) {
        Ok(p) => p,
        Err(err) => {
            return Ok(ActionResult {
                ok: false,
                message: err,
                data: None,
            })
        }
    };
    let safe_path = match file_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => match validate_repo_relative_path(&root, raw) {
            Ok(p) => Some(p),
            Err(err) => {
                return Ok(ActionResult {
                    ok: false,
                    message: err,
                    data: None,
                })
            }
        },
        None => None,
    };

    let result = match safe_path.as_deref() {
        Some(p) => run_readonly_git(&root, &["diff", "--no-ext-diff", "--no-color", "--", p]).await,
        None => run_readonly_git(&root, &["diff", "--no-ext-diff", "--no-color"]).await,
    };

    match result {
        Ok((ok, stdout, stderr, truncated)) => Ok(ActionResult {
            ok,
            message: if ok {
                "OK".to_string()
            } else {
                stderr.trim().to_string()
            },
            data: Some(serde_json::json!({
                "diff": stdout,
                "stderr": stderr,
                "truncated": truncated,
                "filePath": safe_path,
            })),
        }),
        Err(err) => Ok(ActionResult {
            ok: false,
            message: err,
            data: None,
        }),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(HaldPool::new())
        .manage(LspPool::new())
        .invoke_handler(tauri::generate_handler![
            nos_runtime_capabilities,
            nos_dbus_status,
            nos_host_metrics,
            nos_hald_rpc,
            nos_pty_stream_open,
            nos_pty_write,
            nos_pty_resize,
            nos_pty_close,
            nos_telemetry_subscribe,
            nos_power_action,
            nos_launch_desktop_app,
            nos_lsp_open,
            nos_lsp_send,
            nos_lsp_close,
            nos_git_status,
            nos_git_diff
        ])
        .run(tauri::generate_context!())
        .expect("error while running nOS desktop runtime");
}
