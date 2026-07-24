//! Headless ZPL emitter from Ramko Track label JSON (template + data rows).
//! Mirrors the TypeScript `src/lib/zpl.ts` path for text/shapes/barcodes.
//! Images are skipped in headless mode (use UI path for ^GFA).

use serde_json::Value;
use std::collections::HashMap;

fn mm_to_dots(mm: f64, dpi: u32) -> i32 {
    ((mm / 25.4) * f64::from(dpi)).round() as i32
}

fn fd(text: &str) -> String {
    text.chars()
        .filter(|c| *c != '^' && *c != '~')
        .collect()
}

fn resolve_template(template: &str, data: &HashMap<String, String>) -> String {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        rest = &rest[start + 2..];
        if let Some(end) = rest.find("}}") {
            let key = rest[..end].trim();
            out.push_str(data.get(key).map(String::as_str).unwrap_or(""));
            rest = &rest[end + 2..];
        } else {
            out.push_str("{{");
            break;
        }
    }
    out.push_str(rest);
    out
}

fn str_field(v: &Value, key: &str) -> String {
    v.get(key)
        .and_then(|x| {
            if let Some(s) = x.as_str() {
                Some(s.to_string())
            } else if let Some(n) = x.as_f64() {
                Some(n.to_string())
            } else if let Some(b) = x.as_bool() {
                Some(b.to_string())
            } else {
                None
            }
        })
        .unwrap_or_default()
}

fn f64_field(v: &Value, key: &str, default: f64) -> f64 {
    v.get(key)
        .and_then(|x| x.as_f64())
        .or_else(|| {
            v.get(key)
                .and_then(|x| x.as_str())
                .and_then(|s| s.parse().ok())
        })
        .unwrap_or(default)
}

fn bool_field(v: &Value, key: &str, default: bool) -> bool {
    v.get(key).and_then(|x| x.as_bool()).unwrap_or(default)
}

fn row_map(row: &Value, sample: &HashMap<String, String>) -> HashMap<String, String> {
    let mut map = sample.clone();
    if let Some(obj) = row.as_object() {
        for (k, v) in obj {
            let s = if let Some(s) = v.as_str() {
                s.to_string()
            } else if v.is_null() {
                String::new()
            } else {
                v.to_string().trim_matches('"').to_string()
            };
            map.insert(k.clone(), s);
        }
    }
    map
}

fn sample_map(doc: &Value) -> HashMap<String, String> {
    let mut map = HashMap::new();
    if let Some(obj) = doc.get("sampleData").and_then(|x| x.as_object()) {
        for (k, v) in obj {
            map.insert(k.clone(), v.as_str().unwrap_or("").to_string());
        }
    }
    map
}

fn apply_serial(doc: &Value, data: &mut HashMap<String, String>, index: usize) {
    let Some(serial) = doc.get("serial") else {
        return;
    };
    let field = str_field(serial, "field");
    let field = if field.is_empty() {
        "serial".to_string()
    } else {
        field
    };
    if data.contains_key(&field) && !data.get(&field).unwrap().is_empty() {
        return;
    }
    let start = f64_field(serial, "start", 1.0) as i64;
    let step = f64_field(serial, "step", 1.0) as i64;
    let pad = f64_field(serial, "pad", 0.0) as usize;
    let prefix = str_field(serial, "prefix");
    let n = start + step * index as i64;
    let body = if pad > 0 {
        format!("{n:0pad$}")
    } else {
        n.to_string()
    };
    data.insert(field, format!("{prefix}{body}"));
}

fn zpl_barcode(el: &Value, data: &HashMap<String, String>, x: i32, y: i32, w: i32, h: i32) -> String {
    let text = resolve_template(&str_field(el, "value"), data);
    let text = fd(&text);
    let show = if bool_field(el, "humanReadable", true) {
        "Y"
    } else {
        "N"
    };
    let height = h.max(20);
    let symbology = str_field(el, "symbology");
    // Keep in sync with src/lib/zpl.ts — unsupported symbologies fall back to ^BC.
    match symbology.as_str() {
        "qrcode" | "gs1qrcode" => {
            let mag = ((w / 40).clamp(2, 10)).max(2);
            format!("^FO{x},{y}^BQN,2,{mag}^FDQA,{text}^FS")
        }
        "datamatrix" | "gs1datamatrix" | "hibcdatamatrix" => {
            let module = ((w.min(h) / 24).clamp(2, 20)).max(2);
            format!("^FO{x},{y}^BXN,{module},200^FD{text}^FS")
        }
        "pdf417" => {
            let row_h = (h / 20).max(2);
            format!("^FO{x},{y}^B7N,{row_h},5,5,21,N^FD{text}^FS")
        }
        "azteccode" => {
            let mag = ((w / 50).clamp(1, 10)).max(1);
            format!("^FO{x},{y}^B0N,{mag},N,0^FD{text}^FS")
        }
        "maxicode" => format!("^FO{x},{y}^BD4^FD{text}^FS"),
        "ean13" => format!("^FO{x},{y}^BEN,{height},{show},N^FD{text}^FS"),
        "ean8" => format!("^FO{x},{y}^B8N,{height},{show},N^FD{text}^FS"),
        "upca" => format!("^FO{x},{y}^BUN,{height},{show},N^FD{text}^FS"),
        "upce" => format!("^FO{x},{y}^B9N,{height},{show},N^FD{text}^FS"),
        "code39" | "code32" => {
            format!("^FO{x},{y}^B3N,N,{height},{show},N^FD{text}^FS")
        }
        "code93" => format!("^FO{x},{y}^BAN,{height},{show},N,N^FD{text}^FS"),
        // ^B2 = Interleaved 2 of 5 (ITF-14 is interleaved; ^BI is Industrial)
        "itf14" | "interleaved2of5" => {
            format!("^FO{x},{y}^B2N,{height},{show},N,N^FD{text}^FS")
        }
        "codabar" => format!("^FO{x},{y}^BKN,N,{height},{show},N,A,A^FD{text}^FS"),
        "msi" => format!("^FO{x},{y}^BMN,B,{height},{show},N,N^FD{text}^FS"),
        "postnet" => format!("^FO{x},{y}^BZN,{height},{show},N,0^FD{text}^FS"),
        "planet" => format!("^FO{x},{y}^BZN,{height},{show},N,1^FD{text}^FS"),
        "onecode" => format!("^FO{x},{y}^BZN,{height},{show},N,3^FD{text}^FS"),
        "gs1-128" | "hibccode128" => {
            format!("^FO{x},{y}^BCN,{height},{show},N,N^FD>;{text}^FS")
        }
        // royalmail/auspost/kix/japanpost/databar*/pharmacode → Code 128 fallback
        _ => format!("^FO{x},{y}^BCN,{height},{show},N,N^FD{text}^FS"),
    }
}

fn civil_from_days(z: i64) -> (i32, u32, u32) {
    // Howard Hinnant civil_from_days (UTC calendar from days since 1970-01-01)
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    (y as i32, m as u32, d as u32)
}

fn utc_now_parts() -> (i32, u32, u32, u32, u32, u32) {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86400);
    let tod = secs.rem_euclid(86400) as u32;
    let (y, m, d) = civil_from_days(days);
    (y, m, d, tod / 3600, (tod % 3600) / 60, tod % 60)
}

fn parse_loose_date(raw: &str) -> Option<(i32, u32, u32, u32, u32, u32)> {
    let s = raw.trim();
    if s.len() >= 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' {
        let y = s[0..4].parse().ok()?;
        let m = s[5..7].parse().ok()?;
        let d = s[8..10].parse().ok()?;
        let (hh, mm, ss) = if s.len() >= 16 && (s.as_bytes()[10] == b'T' || s.as_bytes()[10] == b' ')
        {
            (
                s[11..13].parse().unwrap_or(0),
                s[14..16].parse().unwrap_or(0),
                if s.len() >= 19 {
                    s[17..19].parse().unwrap_or(0)
                } else {
                    0
                },
            )
        } else {
            (0, 0, 0)
        };
        return Some((y, m, d, hh, mm, ss));
    }
    if s.len() == 6 && s.chars().all(|c| c.is_ascii_digit()) {
        let yy: i32 = s[0..2].parse().ok()?;
        let y = if yy >= 70 { 1900 + yy } else { 2000 + yy };
        let m: u32 = s[2..4].parse().ok()?;
        let d: u32 = s[4..6].parse().ok()?;
        return Some((y, m, d, 0, 0, 0));
    }
    None
}

fn format_datetime_parts(fmt: &str, y: i32, m: u32, d: u32, hh: u32, mm: u32, ss: u32) -> String {
    let pad2 = |n: u32| format!("{n:02}");
    let mut out = String::new();
    let bytes = fmt.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i..].starts_with(b"YYYY") {
            out.push_str(&y.to_string());
            i += 4;
        } else if bytes[i..].starts_with(b"YY") {
            out.push_str(&format!("{:02}", y.rem_euclid(100)));
            i += 2;
        } else if bytes[i..].starts_with(b"MM") {
            out.push_str(&pad2(m));
            i += 2;
        } else if bytes[i..].starts_with(b"DD") {
            out.push_str(&pad2(d));
            i += 2;
        } else if bytes[i..].starts_with(b"HH") {
            out.push_str(&pad2(hh));
            i += 2;
        } else if bytes[i..].starts_with(b"mm") {
            out.push_str(&pad2(mm));
            i += 2;
        } else if bytes[i..].starts_with(b"ss") {
            out.push_str(&pad2(ss));
            i += 2;
        } else {
            out.push(bytes[i] as char);
            i += 1;
        }
    }
    out
}

fn resolve_datetime(el: &Value, data: &HashMap<String, String>) -> String {
    let fmt = {
        let f = str_field(el, "format");
        if f.is_empty() {
            "YYYY-MM-DD".to_string()
        } else {
            f
        }
    };
    let source = str_field(el, "sourceField");
    let parts = if !source.is_empty() {
        data
            .get(&source)
            .and_then(|s| parse_loose_date(s))
            .unwrap_or_else(utc_now_parts)
    } else {
        utc_now_parts()
    };
    format_datetime_parts(&fmt, parts.0, parts.1, parts.2, parts.3, parts.4, parts.5)
}

fn zpl_for_element(el: &Value, data: &HashMap<String, String>, dpi: u32) -> String {
    let el_type = str_field(el, "type");
    let x = mm_to_dots(f64_field(el, "x", 0.0), dpi);
    let y = mm_to_dots(f64_field(el, "y", 0.0), dpi);
    let w = mm_to_dots(f64_field(el, "w", 10.0), dpi);
    let h = mm_to_dots(f64_field(el, "h", 10.0), dpi);

    match el_type.as_str() {
        "text" => {
            let text = fd(&resolve_template(&str_field(el, "value"), data));
            let font_h = mm_to_dots(f64_field(el, "fontSize", 3.0), dpi).max(10);
            let font_w = ((font_h as f64) * 0.6).round() as i32;
            format!("^FO{x},{y}^A0N,{font_h},{font_w}^FD{text}^FS")
        }
        "datetime" => {
            let text = fd(&resolve_datetime(el, data));
            let font_h = mm_to_dots(f64_field(el, "fontSize", 3.0), dpi).max(10);
            let font_w = ((font_h as f64) * 0.6).round() as i32;
            format!("^FO{x},{y}^A0N,{font_h},{font_w}^FD{text}^FS")
        }
        "rect" => {
            let thickness = mm_to_dots(f64_field(el, "strokeWidth", 0.3), dpi).max(1);
            format!("^FO{x},{y}^GB{},{},{thickness}^FS", w.max(1), h.max(1))
        }
        "line" => {
            let thickness = mm_to_dots(f64_field(el, "strokeWidth", 0.4), dpi).max(1);
            format!("^FO{x},{y}^GB{},{thickness},{thickness}^FS", w.max(1))
        }
        "barcode" => zpl_barcode(el, data, x, y, w, h),
        "image" => {
            // Headless: skip embedded images (no canvas). Marker keeps layout hint.
            format!("^FO{x},{y}^A0N,18,10^FD[IMG]^FS")
        }
        _ => String::new(),
    }
}

/// One template + one data row → one ZPL job.
pub fn document_to_zpl(doc: &Value, row: &Value, index: usize) -> Result<String, String> {
    if doc.get("version").and_then(|v| v.as_u64()) != Some(1) {
        return Err("template.version must be 1".into());
    }
    let size = doc
        .get("size")
        .ok_or_else(|| "template missing size".to_string())?;
    let w_mm = f64_field(size, "w", 100.0);
    let h_mm = f64_field(size, "h", 50.0);
    let dpi = doc
        .get("dpi")
        .and_then(|x| x.as_u64())
        .unwrap_or(203) as u32;
    let dpi = if dpi == 600 {
        600
    } else if dpi == 300 {
        300
    } else {
        203
    };

    let mut data = row_map(row, &sample_map(doc));
    apply_serial(doc, &mut data, index);

    let elements = doc
        .get("elements")
        .and_then(|e| e.as_array())
        .ok_or_else(|| "template missing elements".to_string())?;

    let mut body = Vec::new();
    for el in elements {
        let line = zpl_for_element(el, &data, dpi);
        if !line.is_empty() {
            body.push(line);
        }
    }

    let pw = mm_to_dots(w_mm, dpi);
    let ll = mm_to_dots(h_mm, dpi);
    Ok(format!(
        "^XA\n^PW{pw}\n^LL{ll}\n^LH0,0\n{}\n^XZ",
        body.join("\n")
    ))
}

/// Many rows → concatenated ZPL jobs.
pub fn batch_to_zpl(doc: &Value, rows: &[Value]) -> Result<String, String> {
    if rows.is_empty() {
        return Err("rows array is empty".into());
    }
    let mut jobs = Vec::with_capacity(rows.len());
    for (i, row) in rows.iter().enumerate() {
        jobs.push(document_to_zpl(doc, row, i)?);
    }
    Ok(jobs.join("\n"))
}

/// Minimal self-check for generated / downloaded ZPL.
pub fn validate_zpl(zpl: &str) -> Result<(), String> {
    let t = zpl.trim();
    if t.is_empty() {
        return Err("ZPL is empty".into());
    }
    if !t.contains("^XA") {
        return Err("ZPL missing ^XA".into());
    }
    if !t.contains("^XZ") {
        return Err("ZPL missing ^XZ".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::validate_zpl;

    #[test]
    fn validate_zpl_accepts_minimal_job() {
        assert!(validate_zpl("^XA\n^FO10,10^FDHi^FS\n^XZ").is_ok());
    }

    #[test]
    fn validate_zpl_rejects_empty_and_incomplete() {
        assert!(validate_zpl("").is_err());
        assert!(validate_zpl("^FO1^FDx^FS").is_err());
        assert!(validate_zpl("^XA only start").is_err());
    }
}
