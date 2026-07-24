//! List OS printers and send raw ZPL/TSPL through installed drivers (Zebra, etc.).

use std::fs;
use std::io::Write;
use std::process::Command;

/// Printers known to the OS spooler (Windows / macOS / CUPS).
pub fn list_os_printers() -> Result<Vec<String>, String> {
    #[cfg(target_os = "macos")]
    {
        let out = Command::new("lpstat")
            .args(["-a"])
            .output()
            .map_err(|e| format!("lpstat failed: {e}"))?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).into_owned());
        }
        let text = String::from_utf8_lossy(&out.stdout);
        let mut names = Vec::new();
        for line in text.lines() {
            // "PrinterName accepting requests since ..."
            if let Some(name) = line.split_whitespace().next() {
                if !name.is_empty() {
                    names.push(name.to_string());
                }
            }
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
        let out = Command::new("lpstat")
            .args(["-a"])
            .output()
            .map_err(|e| format!("lpstat failed: {e}"))?;
        let text = String::from_utf8_lossy(&out.stdout);
        let mut names = Vec::new();
        for line in text.lines() {
            if let Some(name) = line.split_whitespace().next() {
                names.push(name.to_string());
            }
        }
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

    let result = send_file(printer_name, &path);
    let _ = fs::remove_file(&path);
    result
}

fn send_file(printer_name: &str, path: &std::path::Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let out = Command::new("lp")
            .args([
                "-d",
                printer_name,
                "-o",
                "raw",
                path.to_str().unwrap_or(""),
            ])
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

    #[cfg(target_os = "windows")]
    {
        // Raw copy to local share name works with Zebra / Generic Text drivers.
        let dest = format!("\\\\localhost\\{}", printer_name);
        let out = Command::new("cmd")
            .args([
                "/C",
                "copy",
                "/B",
                path.to_str().unwrap_or(""),
                &dest,
            ])
            .output()
            .map_err(|e| format!("copy to printer failed: {e}"))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr);
            let stdout = String::from_utf8_lossy(&out.stdout);
            // PowerShell fallback via Win32 raw API is heavy; surface clear error.
            return Err(format!(
                "Windows named-printer send failed ({dest}). Install Zebra Setup Utilities / ZDesigner driver, share the printer, or use TCP :9100. {err} {stdout}"
            ));
        }
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let out = Command::new("lp")
            .args([
                "-d",
                printer_name,
                "-o",
                "raw",
                path.to_str().unwrap_or(""),
            ])
            .output()
            .map_err(|e| format!("lp failed: {e}"))?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).into_owned());
        }
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows", unix)))]
    {
        let _ = (printer_name, path);
        Err("Named printer not supported on this platform".into())
    }
}
