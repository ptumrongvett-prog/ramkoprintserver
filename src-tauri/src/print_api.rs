//! Local HTTP print API (`GET /v1/health`, `POST /v1/print`).

use parking_lot::Mutex;
use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

struct PrintRequest {
    zpl: String,
    host: String,
    port: u16,
    template: Option<String>,
    rows: Option<Vec<serde_json::Value>>,
}

pub(crate) fn parse_print_body(data: &str, default_host: &str, default_port: u16) -> PrintRequest {
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(data) {
        let zpl = v
            .get("zpl")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let host = v
            .get("host")
            .and_then(|x| x.as_str())
            .unwrap_or(default_host)
            .to_string();
        let port = v
            .get("port")
            .and_then(|x| x.as_u64())
            .map(|p| p as u16)
            .unwrap_or(default_port);
        let template = v.get("template").map(|t| t.to_string());
        let rows = v.get("rows").and_then(|r| r.as_array()).cloned();
        return PrintRequest {
            zpl,
            host,
            port,
            template,
            rows,
        };
    }
    PrintRequest {
        zpl: data.to_string(),
        host: default_host.to_string(),
        port: default_port,
        template: None,
        rows: None,
    }
}

pub fn run_print_api_server(
    listen_port: u16,
    default_printer_host: String,
    default_printer_port: u16,
    stop: Arc<AtomicBool>,
    stored_template: Arc<Mutex<Option<String>>>,
    send_raw: impl Fn(&str, u16, &str) -> Result<(), String> + Send + Sync + 'static,
    headless_rows: impl Fn(&str, &[serde_json::Value], &str, u16) -> Result<usize, String>
        + Send
        + Sync
        + 'static,
) {
    let send_raw = Arc::new(send_raw);
    let headless_rows = Arc::new(headless_rows);
    let status_host = default_printer_host.clone();

    thread::spawn(move || {
        let server = match tiny_http::Server::http(format!("127.0.0.1:{listen_port}")) {
            Ok(s) => s,
            Err(e) => {
                log::error!("Print API bind failed: {e}");
                return;
            }
        };
        log::info!("Ramko Track print API on http://127.0.0.1:{listen_port}");

        while !stop.load(Ordering::SeqCst) {
            let mut req = match server.recv_timeout(Duration::from_millis(400)) {
                Ok(Some(r)) => r,
                Ok(None) => continue,
                Err(_) => continue,
            };

            let url = req.url().to_string();
            let method = req.method().clone();

            if method == tiny_http::Method::Get && (url == "/v1/health" || url == "/health") {
                let body = r#"{"ok":true,"service":"ramko-track","headless":true}"#;
                let _ = req.respond(tiny_http::Response::from_string(body).with_status_code(200));
                continue;
            }

            if method == tiny_http::Method::Post && (url == "/v1/print" || url == "/print") {
                let mut data = String::new();
                {
                    let reader = req.as_reader();
                    if Read::read_to_string(reader, &mut data).is_err() {
                        let _ = req.respond(
                            tiny_http::Response::from_string(
                                r#"{"ok":false,"error":"read body"}"#,
                            )
                            .with_status_code(400),
                        );
                        continue;
                    }
                }

                let parsed = parse_print_body(&data, &status_host, default_printer_port);

                if !parsed.zpl.trim().is_empty() {
                    if parsed.zpl.contains("^XA") {
                        if let Err(e) = crate::zpl::validate_zpl(&parsed.zpl) {
                            let body =
                                serde_json::json!({"ok": false, "error": e}).to_string();
                            let _ = req.respond(
                                tiny_http::Response::from_string(body).with_status_code(502),
                            );
                            continue;
                        }
                    }
                    match send_raw(&parsed.host, parsed.port, &parsed.zpl) {
                        Ok(()) => {
                            let _ = req.respond(
                                tiny_http::Response::from_string(r#"{"ok":true,"mode":"zpl"}"#)
                                    .with_status_code(200),
                            );
                        }
                        Err(e) => {
                            let body = serde_json::json!({"ok": false, "error": e}).to_string();
                            let _ = req.respond(
                                tiny_http::Response::from_string(body).with_status_code(502),
                            );
                        }
                    }
                    continue;
                }

                if let Some(rows) = parsed.rows {
                    let template_json = parsed
                        .template
                        .or_else(|| stored_template.lock().clone());
                    match template_json {
                        Some(template_json) if !rows.is_empty() => {
                            match headless_rows(&template_json, &rows, &parsed.host, parsed.port) {
                                Ok(n) => {
                                    let body = serde_json::json!({
                                        "ok": true,
                                        "mode": "rows+template",
                                        "headless": true,
                                        "labels": n
                                    })
                                    .to_string();
                                    let _ = req.respond(
                                        tiny_http::Response::from_string(body).with_status_code(200),
                                    );
                                }
                                Err(e) => {
                                    let body =
                                        serde_json::json!({"ok": false, "error": e}).to_string();
                                    let _ = req.respond(
                                        tiny_http::Response::from_string(body).with_status_code(502),
                                    );
                                }
                            }
                        }
                        Some(_) => {
                            let _ = req.respond(
                                tiny_http::Response::from_string(
                                    r#"{"ok":false,"error":"rows array is empty"}"#,
                                )
                                .with_status_code(400),
                            );
                        }
                        None => {
                            let _ = req.respond(
                                tiny_http::Response::from_string(
                                    r#"{"ok":false,"error":"missing template — send {\"template\":{...},\"rows\":[...]} or register via set_print_template"}"#,
                                )
                                .with_status_code(400),
                            );
                        }
                    }
                    continue;
                }

                let _ = req.respond(
                    tiny_http::Response::from_string(
                        r#"{"ok":false,"error":"send {\"zpl\":\"^XA...^XZ\"} or {\"rows\":[...],\"template\":{...}}"}"#,
                    )
                    .with_status_code(400),
                );
                continue;
            }

            let _ = req.respond(
                tiny_http::Response::from_string(
                    r#"{"ok":false,"error":"use GET /v1/health or POST /v1/print"}"#,
                )
                .with_status_code(404),
            );
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::{TcpListener, TcpStream};
    use std::sync::Mutex as StdMutex;

    fn http_request(method: &str, port: u16, path: &str, body: Option<&str>) -> (u16, String) {
        let mut stream =
            TcpStream::connect(format!("127.0.0.1:{port}")).expect("connect to print API");
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .ok();
        stream
            .set_write_timeout(Some(Duration::from_secs(5)))
            .ok();

        let req = if let Some(b) = body {
            format!(
                "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: {}\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{b}",
                b.len()
            )
        } else {
            format!(
                "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n"
            )
        };
        stream
            .write_all(req.as_bytes())
            .expect("write HTTP request");
        let mut resp = String::new();
        stream.read_to_string(&mut resp).expect("read HTTP response");
        let status = resp
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);
        let body_start = resp.find("\r\n\r\n").map(|i| i + 4).unwrap_or(0);
        (status, resp[body_start..].to_string())
    }

    fn mock_printer() -> (u16, Arc<StdMutex<Vec<u8>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock printer");
        let port = listener.local_addr().unwrap().port();
        let received = Arc::new(StdMutex::new(Vec::new()));
        let rx = received.clone();
        thread::spawn(move || {
            for _ in 0..8 {
                if let Ok((mut stream, _)) = listener.accept() {
                    let mut buf = Vec::new();
                    let _ = stream.read_to_end(&mut buf);
                    if let Ok(mut g) = rx.lock() {
                        g.extend_from_slice(&buf);
                    }
                }
            }
        });
        (port, received)
    }

    fn minimal_template_json() -> &'static str {
        r##"{"version":1,"name":"test","unit":"mm","size":{"w":50,"h":25},"dpi":203,"elements":[{"id":"t1","type":"text","x":2,"y":2,"w":40,"h":6,"value":"{{sku}}","fontSize":3,"fontFamily":"Arial","color":"#000000","align":"left"}]}"##
    }

    #[test]
    fn parse_print_body_json_and_raw() {
        let j = parse_print_body(
            r#"{"zpl":"^XA^XZ","host":"10.0.0.1","port":9200}"#,
            "default",
            9100,
        );
        assert_eq!(j.zpl, "^XA^XZ");
        assert_eq!(j.host, "10.0.0.1");
        assert_eq!(j.port, 9200);

        let raw = parse_print_body("^XA^FO1,1^FDx^FS^XZ", "h", 9100);
        assert!(raw.zpl.contains("^XA"));
        assert_eq!(raw.host, "h");
    }

    #[test]
    fn all_http_routes() {
        let (printer_port, _printer_rx) = mock_printer();
        let listen_port = 37654_u16;
        let stop = Arc::new(AtomicBool::new(false));
        let template_store = Arc::new(Mutex::new(None::<String>));

        let sent_count = Arc::new(StdMutex::new(0_usize));
        let sc = sent_count.clone();
        run_print_api_server(
            listen_port,
            "127.0.0.1".into(),
            printer_port,
            stop.clone(),
            template_store.clone(),
            move |_host, _port, data| {
                let mut s = TcpStream::connect(format!("127.0.0.1:{printer_port}"))
                    .map_err(|e| e.to_string())?;
                s.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
                if let Ok(mut c) = sc.lock() {
                    *c += 1;
                }
                Ok(())
            },
            move |tpl, rows, host, port| {
                if tpl.is_empty() {
                    return Err("bad template".into());
                }
                let zpl = "^XA\n^FO10,10^FDTest^FS\n^XZ";
                let mut s = TcpStream::connect(format!("{host}:{port}")).map_err(|e| e.to_string())?;
                s.write_all(zpl.as_bytes()).map_err(|e| e.to_string())?;
                Ok(rows.len())
            },
        );

        thread::sleep(Duration::from_millis(150));

        let (s, b) = http_request("GET", listen_port, "/v1/health", None);
        assert_eq!(s, 200);
        assert!(b.contains("ramko-track"));

        let (s, _) = http_request("GET", listen_port, "/health", None);
        assert_eq!(s, 200);

        let (s, b) = http_request("GET", listen_port, "/v1/nope", None);
        assert_eq!(s, 404);
        assert!(b.contains("health"));

        let (s, b) = http_request("POST", listen_port, "/v1/print", Some("{}"));
        assert_eq!(s, 400);
        assert!(b.contains("zpl"));

        let bad = r#"{"zpl":"^XA only"}"#;
        let (s, b) = http_request("POST", listen_port, "/v1/print", Some(bad));
        assert_eq!(s, 502);
        assert!(b.contains("error"));

        let good = format!(
            r#"{{"zpl":"^XA^FO1,1^FDHi^FS^XZ","host":"127.0.0.1","port":{printer_port}}}"#
        );
        let (s, b) = http_request("POST", listen_port, "/v1/print", Some(&good));
        assert_eq!(s, 200, "zpl print body: {b}");
        assert!(b.contains("zpl"));

        for _ in 0..20 {
            if sent_count.lock().map(|c| *c).unwrap_or(0) >= 1 {
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }
        assert!(
            sent_count.lock().map(|c| *c).unwrap_or(0) >= 1,
            "send_raw should reach mock printer"
        );

        let (s, b) = http_request(
            "POST",
            listen_port,
            "/print",
            Some(r#"{"rows":[{"sku":"A1"}]}"#),
        );
        assert_eq!(s, 400);
        assert!(b.contains("template"));

        let empty_rows = format!(
            r#"{{"rows":[],"template":{}}}"#,
            minimal_template_json()
        );
        let (s, b) = http_request("POST", listen_port, "/v1/print", Some(&empty_rows));
        assert_eq!(s, 400);
        assert!(b.contains("empty"));

        let rows_tpl = format!(
            r#"{{"rows":[{{"sku":"SKU-1"}}],"template":{},"host":"127.0.0.1","port":{printer_port}}}"#,
            minimal_template_json()
        );
        let (s, b) = http_request("POST", listen_port, "/v1/print", Some(&rows_tpl));
        assert_eq!(s, 200, "body: {b}");
        assert!(b.contains("rows+template"));
        assert!(b.contains("\"labels\":1"));

        *template_store.lock() = Some(minimal_template_json().to_string());
        let stored_only = format!(
            r#"{{"rows":[{{"sku":"X"}}],"host":"127.0.0.1","port":{printer_port}}}"#
        );
        let (s, b) = http_request("POST", listen_port, "/v1/print", Some(&stored_only));
        assert_eq!(s, 200, "stored template: {b}");

        stop.store(true, Ordering::SeqCst);
    }
}
