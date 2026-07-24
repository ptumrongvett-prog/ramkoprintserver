mod zpl;
mod print_api;
mod os_printer;

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use parking_lot::Mutex;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

struct AppState {
    watcher: Mutex<Option<RecommendedWatcher>>,
    api_stop: Mutex<Option<Arc<AtomicBool>>>,
    api_status: Mutex<ApiStatus>,
    print_template: Arc<Mutex<Option<String>>>,
}

#[derive(Clone, Serialize)]
struct ApiStatus {
    running: bool,
    listen_port: u16,
    printer_host: String,
    printer_port: u16,
    has_template: bool,
}

#[derive(Clone, Serialize)]
struct WatchDropPayload {
    path: String,
    contents: String,
    kind: String,
}

#[derive(Clone, Serialize)]
struct WatchErrorPayload {
    path: String,
    error: String,
}

#[derive(Clone, Serialize)]
struct ProveResult {
    ok: bool,
    validated: bool,
    printed: bool,
    message: String,
    zpl_preview: String,
}

fn send_tcp(host: &str, port: u16, data: &str) -> Result<(), String> {
    let addr = format!("{host}:{port}");
    let mut stream = TcpStream::connect_timeout(
        &addr
            .parse()
            .map_err(|e| format!("Invalid address {addr}: {e}"))?,
        Duration::from_secs(5),
    )
    .map_err(|e| format!("Connect {addr} failed: {e}"))?;

    stream
        .set_write_timeout(Some(Duration::from_secs(10)))
        .map_err(|e| e.to_string())?;
    stream
        .write_all(data.as_bytes())
        .map_err(|e| format!("Write failed: {e}"))?;
    stream.flush().map_err(|e| format!("Flush failed: {e}"))?;
    Ok(())
}

/// Send raw bytes to a network thermal printer (port 9100 class).
/// Validates ZPL when payload looks like ZPL (^XA); TSPL/EPL/raw pass through.
fn send_raw_printer(host: &str, port: u16, data: &str) -> Result<(), String> {
    validate_before_send(data)?;
    send_tcp(host, port, data)
}

fn validate_before_send(data: &str) -> Result<(), String> {
    let t = data.trim();
    if t.is_empty() {
        return Err("Print data is empty".into());
    }
    if t.contains("^XA") {
        return zpl::validate_zpl(data);
    }
    Ok(())
}

#[cfg(test)]
mod send_validation_tests {
    use super::validate_before_send;

    #[test]
    fn tspl_passes_without_zpl_markers() {
        let tspl = "SIZE 4,2\nGAP 2 mm\nCLS\nPRINT 1\n";
        assert!(validate_before_send(tspl).is_ok());
    }

    #[test]
    fn zpl_must_have_xz() {
        assert!(validate_before_send("^XA\n^FO0,0^FDx^FS").is_err());
        assert!(validate_before_send("^XA\n^XZ").is_ok());
    }
}

#[tauri::command]
fn send_raw_tcp(host: String, port: u16, data: String) -> Result<(), String> {
    send_raw_printer(&host, port, &data)
}

#[tauri::command]
fn list_os_printers() -> Result<Vec<String>, String> {
    os_printer::list_os_printers()
}

#[tauri::command]
fn send_raw_named_printer(printer_name: String, data: String) -> Result<(), String> {
    validate_before_send(&data)?;
    os_printer::send_raw_named_printer(&printer_name, &data)
}

#[tauri::command]
fn validate_zpl_cmd(zpl_data: String) -> Result<(), String> {
    zpl::validate_zpl(&zpl_data)
}

/// Build a known-good test label, validate, optionally send over TCP.
#[tauri::command]
fn prove_zpl_print(host: String, port: u16, send: bool) -> Result<ProveResult, String> {
    let zpl = concat!(
        "^XA\n",
        "^PW812\n",
        "^LL406\n",
        "^LH0,0\n",
        "^FO50,40^A0N,40,30^FDRamko Track^FS\n",
        "^FO50,100^A0N,28,20^FDZPL prove-out OK^FS\n",
        "^FO50,160^BCN,80,Y,N,N^FD>;RAMKO-TRACK-OK^FS\n",
        "^FO50,280^A0N,22,16^FDNo printer lock · local-first^FS\n",
        "^XZ\n",
    );
    zpl::validate_zpl(zpl)?;

    if !send {
        return Ok(ProveResult {
            ok: true,
            validated: true,
            printed: false,
            message: "ZPL structure OK (^XA/^XZ). Enable Send to print to printer.".into(),
            zpl_preview: zpl.chars().take(180).collect(),
        });
    }

    match send_tcp(&host, port, zpl) {
        Ok(()) => Ok(ProveResult {
            ok: true,
            validated: true,
            printed: true,
            message: format!("Validated + sent prove-out label to {host}:{port}"),
            zpl_preview: zpl.chars().take(180).collect(),
        }),
        Err(e) => Ok(ProveResult {
            ok: false,
            validated: true,
            printed: false,
            message: format!("ZPL valid, but TCP failed: {e}"),
            zpl_preview: zpl.chars().take(180).collect(),
        }),
    }
}

#[tauri::command]
fn set_print_template(
    state: State<AppState>,
    template_json: String,
) -> Result<(), String> {
    if template_json.trim().is_empty() {
        *state.print_template.lock() = None;
    } else {
        serde_json::from_str::<serde_json::Value>(&template_json)
            .map_err(|e| format!("Invalid template JSON: {e}"))?;
        *state.print_template.lock() = Some(template_json);
    }
    let mut st = state.api_status.lock();
    st.has_template = state.print_template.lock().is_some();
    Ok(())
}

fn file_kind(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "csv" => "csv",
        "json" => "json",
        "zpl" | "txt" => "zpl",
        "tspl" => "tspl",
        _ => "other",
    }
}

fn under_subdir(path: &Path, name: &str) -> bool {
    path.components().any(|c| {
        c.as_os_str()
            .to_str()
            .map(|s| s.eq_ignore_ascii_case(name))
            .unwrap_or(false)
    })
}

fn move_to_subdir(path: &Path, subdir: &str) -> Result<PathBuf, String> {
    let parent = path
        .parent()
        .ok_or_else(|| "No parent folder".to_string())?;
    if parent.file_name().and_then(|n| n.to_str()) == Some(subdir) {
        return Ok(path.to_path_buf());
    }
    let dest_dir = parent.join(subdir);
    fs::create_dir_all(&dest_dir).map_err(|e| e.to_string())?;
    let name = path
        .file_name()
        .ok_or_else(|| "No file name".to_string())?;
    let mut dest = dest_dir.join(name);
    if dest.exists() {
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("file");
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| format!(".{e}"))
            .unwrap_or_default();
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        dest = dest_dir.join(format!("{stem}-{stamp}{ext}"));
    }
    fs::rename(path, &dest).map_err(|e| format!("Move to {subdir}/ failed: {e}"))?;
    Ok(dest)
}

#[tauri::command]
fn finalize_watch_file(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err(format!("Not a file (already moved?): {path}"));
    }
    let dest = move_to_subdir(&p, "processed")?;
    Ok(dest.display().to_string())
}

#[tauri::command]
fn reject_watch_file(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err(format!("Not a file: {path}"));
    }
    let dest = move_to_subdir(&p, "failed")?;
    Ok(dest.display().to_string())
}

#[tauri::command]
fn start_watch_folder(
    app: AppHandle,
    state: State<AppState>,
    path: String,
) -> Result<(), String> {
    let watch_path = PathBuf::from(&path);
    if !watch_path.is_dir() {
        return Err(format!("Not a directory: {path}"));
    }

    *state.watcher.lock() = None;

    let app_handle = app.clone();
    let debounce: Arc<Mutex<HashMap<String, Instant>>> =
        Arc::new(Mutex::new(HashMap::new()));
    let debounce_clone = debounce.clone();

    let mut watcher = notify::recommended_watcher(
        move |res: Result<notify::Event, notify::Error>| {
            if let Ok(event) = res {
                let is_create_or_write =
                    matches!(event.kind, EventKind::Create(_) | EventKind::Modify(_));
                if !is_create_or_write {
                    return;
                }
                for p in event.paths {
                    if under_subdir(&p, "processed")
                        || under_subdir(&p, "failed")
                        || !p.is_file()
                    {
                        continue;
                    }

                    let key = p.display().to_string();
                    {
                        let mut map = debounce_clone.lock();
                        if let Some(last) = map.get(&key) {
                            if last.elapsed() < Duration::from_millis(500) {
                                continue;
                            }
                        }
                        map.insert(key, Instant::now());
                    }

                    thread::sleep(Duration::from_millis(200));

                    let kind = file_kind(&p).to_string();
                    if kind == "other" {
                        continue;
                    }

                    match fs::read_to_string(&p) {
                        Ok(contents) => {
                            let payload = WatchDropPayload {
                                path: p.display().to_string(),
                                contents,
                                kind,
                            };
                            // Leave file in place until UI reports print success/failure.
                            let _ = app_handle.emit("watch-drop", payload);
                        }
                        Err(e) => {
                            let _ = app_handle.emit(
                                "watch-error",
                                WatchErrorPayload {
                                    path: p.display().to_string(),
                                    error: format!("Read failed: {e}"),
                                },
                            );
                            log::warn!("watch read failed {}: {e}", p.display());
                        }
                    }
                }
            }
        },
    )
    .map_err(|e| format!("Watcher error: {e}"))?;

    watcher
        .watch(&watch_path, RecursiveMode::NonRecursive)
        .map_err(|e| format!("Watch failed: {e}"))?;

    *state.watcher.lock() = Some(watcher);
    Ok(())
}

#[tauri::command]
fn stop_watch_folder(state: State<AppState>) -> Result<(), String> {
    *state.watcher.lock() = None;
    Ok(())
}


fn headless_print_rows(
    template_json: &str,
    rows: &[serde_json::Value],
    host: &str,
    port: u16,
) -> Result<usize, String> {
    let doc: serde_json::Value = serde_json::from_str(template_json)
        .map_err(|e| format!("Invalid template JSON: {e}"))?;
    let zpl = zpl::batch_to_zpl(&doc, rows)?;
    zpl::validate_zpl(&zpl)?;
    send_raw_printer(host, port, &zpl)?;
    Ok(rows.len())
}

#[tauri::command]
fn start_print_api(
    state: State<AppState>,
    listen_port: u16,
    printer_host: String,
    printer_port: u16,
) -> Result<(), String> {
    if let Some(flag) = state.api_stop.lock().take() {
        flag.store(true, Ordering::SeqCst);
    }

    let stop = Arc::new(AtomicBool::new(false));
    *state.api_stop.lock() = Some(stop.clone());
    let has_template = state.print_template.lock().is_some();
    *state.api_status.lock() = ApiStatus {
        running: true,
        listen_port,
        printer_host: printer_host.clone(),
        printer_port,
        has_template,
    };

    let status_host = printer_host.clone();
    let template = state.print_template.clone();

    print_api::run_print_api_server(
        listen_port,
        status_host,
        printer_port,
        stop,
        template,
        |host, port, data| {
            validate_before_send(data)?;
            send_raw_printer(host, port, data)
        },
        |template_json, rows, host, port| {
            headless_print_rows(template_json, rows, host, port)
        },
    );

    Ok(())
}

#[tauri::command]
fn stop_print_api(state: State<AppState>) -> Result<(), String> {
    if let Some(flag) = state.api_stop.lock().take() {
        flag.store(true, Ordering::SeqCst);
    }
    let mut st = state.api_status.lock();
    st.running = false;
    Ok(())
}

#[tauri::command]
fn get_print_api_status(state: State<AppState>) -> ApiStatus {
    let mut st = state.api_status.lock().clone();
    st.has_template = state.print_template.lock().is_some();
    st
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let print_template = Arc::new(Mutex::new(None));

    tauri::Builder::default()
        .manage(AppState {
            watcher: Mutex::new(None),
            api_stop: Mutex::new(None),
            api_status: Mutex::new(ApiStatus {
                running: false,
                listen_port: 17890,
                printer_host: "192.168.1.50".into(),
                printer_port: 9100,
                has_template: false,
            }),
            print_template,
        })
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            send_raw_tcp,
            list_os_printers,
            send_raw_named_printer,
            validate_zpl_cmd,
            prove_zpl_print,
            set_print_template,
            finalize_watch_file,
            reject_watch_file,
            start_watch_folder,
            stop_watch_folder,
            start_print_api,
            stop_print_api,
            get_print_api_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
