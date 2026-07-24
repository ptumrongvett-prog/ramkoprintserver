//! List OS printers and send raw ZPL/TSPL through installed drivers (Zebra, etc.).

#[cfg(not(target_os = "windows"))]
use std::fs;
#[cfg(not(target_os = "windows"))]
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

    #[cfg(target_os = "windows")]
    {
        return windows_raw::send_raw(printer_name, data.as_bytes());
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

        let result = send_file(printer_name, &path);
        let _ = fs::remove_file(&path);
        result
    }
}

#[cfg(not(target_os = "windows"))]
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

    #[cfg(not(any(target_os = "macos", unix)))]
    {
        let _ = (printer_name, path);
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
    use super::send_raw_named_printer;

    #[test]
    fn rejects_empty_printer_name() {
        assert!(send_raw_named_printer("  ", "^XA^XZ").is_err());
    }

    #[test]
    fn rejects_empty_payload() {
        assert!(send_raw_named_printer("Some Printer", "   ").is_err());
    }
}
