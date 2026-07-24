//! List OS printers and send raw ZPL/TSPL through installed drivers (Zebra, etc.).

use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::Command;

fn normalize_queue_token(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

/// Prefer an exact / case-insensitive / punctuation-insensitive match from the OS list.
fn resolve_printer_name(requested: &str, available: &[String]) -> Result<String, String> {
    let want = requested.trim();
    if want.is_empty() {
        return Err("Printer name is empty".into());
    }
    if available.is_empty() {
        return Ok(want.to_string());
    }
    if let Some(exact) = available.iter().find(|n| n.as_str() == want) {
        return Ok(exact.clone());
    }
    if let Some(ci) = available
        .iter()
        .find(|n| n.eq_ignore_ascii_case(want))
    {
        return Ok(ci.clone());
    }
    let want_tok = normalize_queue_token(want);
    if !want_tok.is_empty() {
        if let Some(fuzzy) = available
            .iter()
            .find(|n| normalize_queue_token(n) == want_tok)
        {
            return Ok(fuzzy.clone());
        }
        // Substring: "ZT510" → "ZDesigner_ZT510" / "Zebra_ZT510"
        if let Some(fuzzy) = available
            .iter()
            .find(|n| normalize_queue_token(n).contains(&want_tok))
        {
            return Ok(fuzzy.clone());
        }
    }
    let sample = available
        .iter()
        .take(8)
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    Err(format!(
        "Printer “{want}” not found in OS queue list. Available: {sample}{}",
        if available.len() > 8 { ", …" } else { "" }
    ))
}

fn push_unique(names: &mut Vec<String>, name: &str) {
    let n = name.trim();
    if n.is_empty() {
        return;
    }
    if !names.iter().any(|x| x == n) {
        names.push(n.to_string());
    }
}

fn parse_lpstat_a(text: &str, names: &mut Vec<String>) {
    for line in text.lines() {
        // "PrinterName accepting requests since ..."
        if let Some(name) = line.split_whitespace().next() {
            push_unique(names, name);
        }
    }
}

fn parse_lpstat_p(text: &str, names: &mut Vec<String>) {
    for line in text.lines() {
        // "printer Name is idle.  enabled since ..."
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("printer ") {
            if let Some(name) = rest.split_whitespace().next() {
                push_unique(names, name);
            }
        }
    }
}

fn parse_lpstat_e(text: &str, names: &mut Vec<String>) {
    for line in text.lines() {
        push_unique(names, line);
    }
}

fn cups_stderr_is_empty_destinations(stderr: &str) -> bool {
    let s = stderr.to_ascii_lowercase();
    s.contains("no destinations") || s.contains("no default destination")
}

/// Printers known to the OS spooler (Windows / macOS / CUPS).
pub fn list_os_printers() -> Result<Vec<String>, String> {
    #[cfg(target_os = "macos")]
    {
        let mut names = Vec::new();
        let mut hard_err: Option<String> = None;

        // Modern macOS: AirPrint / IPP destinations often only appear here.
        match Command::new("lpstat").args(["-e"]).output() {
            Ok(out) => {
                if out.status.success() {
                    parse_lpstat_e(&String::from_utf8_lossy(&out.stdout), &mut names);
                } else {
                    let err = String::from_utf8_lossy(&out.stderr).into_owned();
                    if !cups_stderr_is_empty_destinations(&err) && !err.trim().is_empty() {
                        hard_err = Some(err);
                    }
                }
            }
            Err(e) => hard_err = Some(format!("lpstat -e failed: {e}")),
        }

        // Traditional CUPS queues that are accepting jobs.
        match Command::new("lpstat").args(["-a"]).output() {
            Ok(out) => {
                let stdout = String::from_utf8_lossy(&out.stdout);
                let stderr = String::from_utf8_lossy(&out.stderr);
                if out.status.success() || cups_stderr_is_empty_destinations(&stderr) {
                    parse_lpstat_a(&stdout, &mut names);
                } else if names.is_empty() && !stderr.trim().is_empty() {
                    hard_err = Some(stderr.into_owned());
                }
            }
            Err(e) if names.is_empty() => {
                hard_err = Some(format!("lpstat -a failed: {e}"));
            }
            Err(_) => {}
        }

        // Paused / not-accepting queues still show up here.
        if let Ok(out) = Command::new("lpstat").args(["-p"]).output() {
            let stdout = String::from_utf8_lossy(&out.stdout);
            let stderr = String::from_utf8_lossy(&out.stderr);
            if out.status.success() || cups_stderr_is_empty_destinations(&stderr) {
                parse_lpstat_p(&stdout, &mut names);
            }
        }

        if names.is_empty() {
            if let Some(err) = hard_err {
                return Err(format!(
                    "{err} — add the Zebra/ZT510 queue in System Settings → Printers & Scanners, then Refresh"
                ));
            }
            return Ok(names);
        }

        names.sort();
        names.dedup();
        return Ok(names);
    }

    #[cfg(target_os = "windows")]
    {
        let out = Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "Get-Printer | Select-Object -ExpandProperty Name",
            ])
            .output()
            .map_err(|e| format!("Get-Printer failed: {e}"))?;
        if !out.status.success() {
            // Fallback: wmic
            let out2 = Command::new("wmic")
                .args(["printer", "get", "name"])
                .output()
                .map_err(|e| format!("wmic printer failed: {e}"))?;
            let text = String::from_utf8_lossy(&out2.stdout);
            let mut names = Vec::new();
            for line in text.lines().skip(1) {
                let n = line.trim();
                if !n.is_empty() {
                    names.push(n.to_string());
                }
            }
            names.sort();
            names.dedup();
            return Ok(names);
        }
        let text = String::from_utf8_lossy(&out.stdout);
        let mut names: Vec<String> = text
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();
        names.sort();
        names.dedup();
        return Ok(names);
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let mut names = Vec::new();
        if let Ok(out) = Command::new("lpstat").args(["-e"]).output() {
            if out.status.success() {
                parse_lpstat_e(&String::from_utf8_lossy(&out.stdout), &mut names);
            }
        }
        let out = Command::new("lpstat")
            .args(["-a"])
            .output()
            .map_err(|e| format!("lpstat failed: {e}"))?;
        let text = String::from_utf8_lossy(&out.stdout);
        let stderr = String::from_utf8_lossy(&out.stderr);
        if out.status.success() || cups_stderr_is_empty_destinations(&stderr) {
            parse_lpstat_a(&text, &mut names);
        } else if names.is_empty() {
            return Err(stderr.into_owned());
        }
        names.sort();
        names.dedup();
        return Ok(names);
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows", unix)))]
    {
        Err("OS printer list not supported on this platform".into())
    }
}

/// Send raw bytes through an installed OS printer (Zebra ZDesigner / CUPS / Generic Text).
pub fn send_raw_named_printer(printer_name: &str, data: &str) -> Result<(), String> {
    if printer_name.trim().is_empty() {
        return Err("Printer name is empty".into());
    }
    if data.trim().is_empty() {
        return Err("Print data is empty".into());
    }

    let available = list_os_printers().unwrap_or_default();
    let resolved = resolve_printer_name(printer_name, &available)?;

    #[cfg(target_os = "windows")]
    {
        return windows_raw::send_raw(&resolved, data.as_bytes());
    }

    #[cfg(not(target_os = "windows"))]
    {
        let dir = std::env::temp_dir();
        let path = dir.join(format!(
            "ramko-raw-{}.prn",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        ));
        {
            let mut f = fs::File::create(&path).map_err(|e| format!("Temp file: {e}"))?;
            f.write_all(data.as_bytes())
                .map_err(|e| format!("Write temp: {e}"))?;
            f.flush().ok();
        }

        let result = send_file(&resolved, &path);
        let _ = fs::remove_file(&path);
        result
    }
}

fn send_file(printer_name: &str, path: &Path) -> Result<(), String> {
    let path_str = path
        .to_str()
        .ok_or_else(|| "Temp print path is not valid UTF-8".to_string())?;

    #[cfg(target_os = "macos")]
    {
        let out = Command::new("lp")
            .args(["-d", printer_name, "-o", "raw", path_str])
            .output()
            .map_err(|e| format!("lp failed: {e}"))?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return Err(format!(
                "macOS lp failed for “{printer_name}” (raw ZPL/TSPL). \
                 Add the queue in System Settings → Printers, prefer a Zebra/Generic raw queue, then Refresh. \
                 {stderr} {stdout}"
            ));
        }
        return Ok(());
    }

    #[cfg(target_os = "windows")]
    {
        // Raw copy to local share name works with Zebra / Generic Text drivers.
        let dest = format!("\\\\localhost\\{}", printer_name);
        let out = Command::new("cmd")
            .args(["/C", "copy", "/B", path_str, &dest])
            .output()
            .map_err(|e| format!("copy to printer failed: {e}"))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr);
            let stdout = String::from_utf8_lossy(&out.stdout);
            return Err(format!(
                "Windows named-printer send failed ({dest}). Install Zebra Setup Utilities / ZDesigner driver, share the printer, or use TCP :9100. {err} {stdout}"
            ));
        }
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let out = Command::new("lp")
            .args(["-d", printer_name, "-o", "raw", path_str])
            .output()
            .map_err(|e| format!("lp failed: {e}"))?;
        if !out.status.success() {
            return Err(format!(
                "lp error: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows", unix)))]
    {
        let _ = (printer_name, path_str);
        Err("Named printer not supported on this platform".into())
    }
}

/// Raw spooler writes via the Win32 print API.
///
/// The printer must not be shared for this to work, unlike a `\\localhost\name`
/// file copy, and the `RAW` datatype stops the driver rendering ZPL/TSPL as text.
#[cfg(target_os = "windows")]
mod windows_raw {
    use std::ffi::{c_void, OsStr};
    use std::iter::once;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;

    type Handle = isize;

    #[repr(C)]
    struct DocInfo1W {
        doc_name: *mut u16,
        output_file: *mut u16,
        datatype: *mut u16,
    }

    #[link(name = "winspool")]
    extern "system" {
        fn OpenPrinterW(name: *mut u16, handle: *mut Handle, defaults: *mut c_void) -> i32;
        fn ClosePrinter(handle: Handle) -> i32;
        fn StartDocPrinterW(handle: Handle, level: u32, info: *mut DocInfo1W) -> u32;
        fn EndDocPrinter(handle: Handle) -> i32;
        fn StartPagePrinter(handle: Handle) -> i32;
        fn EndPagePrinter(handle: Handle) -> i32;
        fn WritePrinter(
            handle: Handle,
            buf: *const c_void,
            len: u32,
            written: *mut u32,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetLastError() -> u32;
    }

    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(once(0)).collect()
    }

    pub fn send_raw(printer_name: &str, data: &[u8]) -> Result<(), String> {
        let mut name = wide(printer_name);
        let mut handle: Handle = 0;

        if unsafe { OpenPrinterW(name.as_mut_ptr(), &mut handle, ptr::null_mut()) } == 0 {
            return Err(format!(
                "Cannot open printer \"{printer_name}\" (Windows error {}). Check the name matches an installed printer and that the spooler is running.",
                unsafe { GetLastError() }
            ));
        }

        let result = write_doc(handle, printer_name, data);
        unsafe { ClosePrinter(handle) };
        result
    }

    fn write_doc(handle: Handle, printer_name: &str, data: &[u8]) -> Result<(), String> {
        let mut doc_name = wide("Ramko Track label");
        let mut datatype = wide("RAW");
        let mut info = DocInfo1W {
            doc_name: doc_name.as_mut_ptr(),
            output_file: ptr::null_mut(),
            datatype: datatype.as_mut_ptr(),
        };

        if unsafe { StartDocPrinterW(handle, 1, &mut info) } == 0 {
            return Err(format!(
                "Could not start a raw job on \"{printer_name}\" (Windows error {}). The driver may not accept RAW data.",
                unsafe { GetLastError() }
            ));
        }

        let result = write_page(handle, data);
        unsafe { EndDocPrinter(handle) };
        result
    }

    fn write_page(handle: Handle, data: &[u8]) -> Result<(), String> {
        if unsafe { StartPagePrinter(handle) } == 0 {
            return Err(format!("StartPagePrinter failed (Windows error {})", unsafe {
                GetLastError()
            }));
        }

        let result = write_all(handle, data);
        unsafe { EndPagePrinter(handle) };
        result
    }

    fn write_all(handle: Handle, data: &[u8]) -> Result<(), String> {
        let mut sent = 0usize;
        while sent < data.len() {
            let chunk = &data[sent..];
            let len = chunk.len().min(u32::MAX as usize) as u32;
            let mut written: u32 = 0;
            let ok = unsafe {
                WritePrinter(
                    handle,
                    chunk.as_ptr() as *const c_void,
                    len,
                    &mut written,
                )
            };
            if ok == 0 {
                return Err(format!(
                    "WritePrinter failed after {sent} of {} bytes (Windows error {})",
                    data.len(),
                    unsafe { GetLastError() }
                ));
            }
            if written == 0 {
                return Err(format!(
                    "Printer accepted 0 of {} remaining bytes",
                    chunk.len()
                ));
            }
            sent += written as usize;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_prefers_exact_then_fuzzy() {
        let list = vec![
            "ZDesigner_ZT510".into(),
            "HP_OfficeJet".into(),
            "Zebra ZT411".into(),
        ];
        assert_eq!(
            resolve_printer_name("ZDesigner_ZT510", &list).unwrap(),
            "ZDesigner_ZT510"
        );
        assert_eq!(
            resolve_printer_name("zdesigner zt510", &list).unwrap(),
            "ZDesigner_ZT510"
        );
        assert_eq!(
            resolve_printer_name("ZT510", &list).unwrap(),
            "ZDesigner_ZT510"
        );
        assert!(resolve_printer_name("Missing", &list).is_err());
    }

    #[test]
    fn rejects_empty_printer_name() {
        assert!(send_raw_named_printer("  ", "^XA^XZ").is_err());
    }

    #[test]
    fn rejects_empty_payload() {
        assert!(send_raw_named_printer("Some Printer", "   ").is_err());
    }
}
