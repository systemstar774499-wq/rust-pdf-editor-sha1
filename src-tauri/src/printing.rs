use serde::Serialize;

#[derive(Serialize)]
pub struct PrinterInfo {
    pub name: String,
    pub status: String,
    pub is_default: bool,
}

#[derive(Serialize)]
pub struct PrintJobInfo {
    pub job_id: String,
    pub dpi_x: u32,
    pub dpi_y: u32,
    pub printable_width: u32,
    pub printable_height: u32,
    pub physical_width: u32,
    pub physical_height: u32,
    pub offset_x: u32,
    pub offset_y: u32,
}

#[derive(Serialize, Clone, Copy)]
pub struct PrinterMetrics {
    pub dpi_x: u32,
    pub dpi_y: u32,
    pub printable_width: u32,
    pub printable_height: u32,
    pub physical_width: u32,
    pub physical_height: u32,
    pub offset_x: u32,
    pub offset_y: u32,
}

#[derive(Clone, Copy)]
pub struct PrintSettings<'a> {
    pub printer_name: &'a str,
    pub document_name: &'a str,
    pub orientation: &'a str,
    pub paper: &'a str,
    pub custom_width_mm: Option<f64>,
    pub custom_height_mm: Option<f64>,
    pub color: bool,
}

pub fn parse_page_range(specification: &str, page_count: u32) -> Result<Vec<u32>, String> {
    if page_count == 0 {
        return Err("The PDF has no printable pages".into());
    }
    let input = specification.trim();
    if input.is_empty() {
        return Err("Enter a page range, for example 1, 3, 5-12".into());
    }

    let mut pages = Vec::new();
    for part in input.split(',') {
        let part = part.trim();
        if part.is_empty() {
            return Err("The page range contains an empty item".into());
        }
        let mut range = part.split('-');
        let first = range
            .next()
            .unwrap_or_default()
            .trim()
            .parse::<u32>()
            .map_err(|_| format!("Invalid page number: {part}"))?;
        let last = match range.next() {
            Some(value) => value
                .trim()
                .parse::<u32>()
                .map_err(|_| format!("Invalid page range: {part}"))?,
            None => first,
        };
        if range.next().is_some() || first == 0 || last == 0 || first > last {
            return Err(format!("Invalid page range: {part}"));
        }
        if last > page_count {
            return Err(format!(
                "Page {last} is outside this document (1-{page_count})"
            ));
        }
        if pages.len() as u64 + (u64::from(last) - u64::from(first) + 1) > 100_000 {
            return Err("A print request can contain at most 100,000 page selections".into());
        }
        pages.extend(first..=last);
    }
    Ok(pages)
}

#[cfg(windows)]
mod platform {
    use super::{PrintJobInfo, PrintSettings, PrinterInfo, PrinterMetrics};
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    use std::{
        collections::HashMap,
        ffi::OsStr,
        io::Cursor,
        os::windows::ffi::OsStrExt,
        ptr,
        sync::{
            atomic::{AtomicU64, Ordering},
            Mutex,
        },
    };
    use windows_sys::Win32::{
        Foundation::GetLastError,
        Graphics::{
            Gdi::{
                CreateDCW, DeleteDC, StretchDIBits, BITMAPINFO, BI_RGB, DIB_RGB_COLORS,
                DMCOLOR_COLOR, DMCOLOR_MONOCHROME, DMPAPER_A3, DMPAPER_A4, DMPAPER_A5,
                DMPAPER_LEGAL, DMPAPER_LETTER, DMPAPER_USER, DM_COLOR, DM_COPIES, DM_IN_BUFFER,
                DM_IN_PROMPT, DM_ORIENTATION, DM_OUT_BUFFER, DM_PAPERLENGTH, DM_PAPERSIZE,
                DM_PAPERWIDTH, SRCCOPY,
            },
            Printing::{
                ClosePrinter, DocumentPropertiesW, EnumPrintersW, GetDefaultPrinterW, OpenPrinterW,
                PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL, PRINTER_INFO_2W,
                PRINTER_STATUS_ERROR, PRINTER_STATUS_OFFLINE, PRINTER_STATUS_PAPER_JAM,
                PRINTER_STATUS_PAPER_OUT, PRINTER_STATUS_PAUSED, PRINTER_STATUS_PRINTING,
                PRINTER_STATUS_USER_INTERVENTION,
            },
        },
        Storage::Xps::{AbortDoc, EndDoc, EndPage, StartDocW, StartPage, DOCINFOW},
    };

    static NEXT_JOB: AtomicU64 = AtomicU64::new(1);

    #[derive(Default)]
    pub struct PrintingState {
        jobs: Mutex<HashMap<String, PrintJob>>,
    }

    struct PrintJob {
        hdc: usize,
        width: i32,
        height: i32,
        dpi_x: i32,
        dpi_y: i32,
        fit: bool,
        active: bool,
    }

    impl Drop for PrintJob {
        fn drop(&mut self) {
            let hdc = self.hdc as windows_sys::Win32::Graphics::Gdi::HDC;
            unsafe {
                if self.active {
                    let _ = AbortDoc(hdc);
                }
                let _ = DeleteDC(hdc);
            }
        }
    }

    fn wide(value: &str) -> Vec<u16> {
        OsStr::new(value).encode_wide().chain(Some(0)).collect()
    }

    fn last_error(context: &str) -> String {
        let code = unsafe { GetLastError() };
        format!("{context} (Windows error {code})")
    }

    unsafe fn wide_ptr_to_string(value: *const u16) -> String {
        if value.is_null() {
            return String::new();
        }
        let mut len = 0;
        while *value.add(len) != 0 {
            len += 1;
        }
        String::from_utf16_lossy(std::slice::from_raw_parts(value, len))
    }

    fn default_printer_name() -> Option<String> {
        unsafe {
            let mut size = 0u32;
            let _ = GetDefaultPrinterW(ptr::null_mut(), &mut size);
            if size == 0 {
                return None;
            }
            let mut buffer = vec![0u16; size as usize];
            if GetDefaultPrinterW(buffer.as_mut_ptr(), &mut size) == 0 {
                return None;
            }
            Some(String::from_utf16_lossy(
                &buffer[..size.saturating_sub(1) as usize],
            ))
        }
    }

    pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
        let default_name = default_printer_name();
        unsafe {
            let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
            let mut bytes_needed = 0u32;
            let mut returned = 0u32;
            let _ = EnumPrintersW(
                flags,
                ptr::null(),
                2,
                ptr::null_mut(),
                0,
                &mut bytes_needed,
                &mut returned,
            );
            if bytes_needed == 0 {
                return Ok(Vec::new());
            }
            // A u64-backed buffer keeps PRINTER_INFO_2W pointer fields aligned on x64.
            let mut buffer = vec![0u64; (bytes_needed as usize).div_ceil(8)];
            let ok = EnumPrintersW(
                flags,
                ptr::null(),
                2,
                buffer.as_mut_ptr().cast::<u8>(),
                (buffer.len() * 8) as u32,
                &mut bytes_needed,
                &mut returned,
            );
            if ok == 0 {
                return Err(last_error("Could not enumerate Windows printers"));
            }
            let entries = std::slice::from_raw_parts(
                buffer.as_ptr().cast::<PRINTER_INFO_2W>(),
                returned as usize,
            );
            Ok(entries
                .iter()
                .map(|printer| {
                    let status = if printer.Status & PRINTER_STATUS_ERROR != 0 {
                        "Printer error"
                    } else if printer.Status & PRINTER_STATUS_PAPER_OUT != 0 {
                        "Paper out"
                    } else if printer.Status & PRINTER_STATUS_PAPER_JAM != 0 {
                        "Paper jam"
                    } else if printer.Status & PRINTER_STATUS_OFFLINE != 0 {
                        "Offline"
                    } else if printer.Status & PRINTER_STATUS_PAUSED != 0 {
                        "Paused"
                    } else if printer.Status & PRINTER_STATUS_USER_INTERVENTION != 0 {
                        "Needs attention"
                    } else if printer.Status & PRINTER_STATUS_PRINTING != 0 {
                        "Printing"
                    } else {
                        "Ready"
                    };
                    let name = wide_ptr_to_string(printer.pPrinterName);
                    PrinterInfo {
                        is_default: default_name.as_deref() == Some(name.as_str()),
                        name,
                        status: status.to_owned(),
                    }
                })
                .collect())
        }
    }

    fn paper_code(name: &str) -> Result<i16, String> {
        match name.to_ascii_lowercase().as_str() {
            "a3" => Ok(DMPAPER_A3 as i16),
            "a4" => Ok(DMPAPER_A4 as i16),
            "a5" => Ok(DMPAPER_A5 as i16),
            "letter" => Ok(DMPAPER_LETTER as i16),
            "legal" => Ok(DMPAPER_LEGAL as i16),
            "custom" => Ok(DMPAPER_USER as i16),
            _ => Err(format!("Unsupported paper size: {name}")),
        }
    }

    fn open_printer_and_devmode(
        printer_name: &str,
        orientation: &str,
        paper: &str,
        custom_width_mm: Option<f64>,
        custom_height_mm: Option<f64>,
        color: bool,
    ) -> Result<Vec<u64>, String> {
        use windows_sys::Win32::Graphics::Gdi::{DEVMODEW, DMORIENT_LANDSCAPE, DMORIENT_PORTRAIT};

        let name = wide(printer_name);
        unsafe {
            let mut printer = windows_sys::Win32::Graphics::Printing::PRINTER_HANDLE::default();
            if OpenPrinterW(name.as_ptr(), &mut printer, ptr::null()) == 0 {
                return Err(last_error(&format!(
                    "Could not open printer '{printer_name}'"
                )));
            }
            let bytes = DocumentPropertiesW(
                ptr::null_mut(),
                printer,
                name.as_ptr(),
                ptr::null_mut(),
                ptr::null(),
                0,
            );
            if bytes <= 0 {
                let _ = ClosePrinter(printer);
                return Err(last_error("Could not read printer defaults"));
            }
            let words = (bytes as usize).div_ceil(8);
            let mut defaults = vec![0u64; words];
            let default_mode = defaults.as_mut_ptr().cast::<DEVMODEW>();
            if DocumentPropertiesW(
                ptr::null_mut(),
                printer,
                name.as_ptr(),
                default_mode,
                ptr::null(),
                DM_OUT_BUFFER,
            ) != 1
            {
                let _ = ClosePrinter(printer);
                return Err(last_error("Could not load printer defaults"));
            }

            let mode = &mut *default_mode;
            let orientation_value = match orientation.to_ascii_lowercase().as_str() {
                "portrait" => DMORIENT_PORTRAIT as i16,
                "landscape" => DMORIENT_LANDSCAPE as i16,
                _ => {
                    let _ = ClosePrinter(printer);
                    return Err("Choose portrait or landscape orientation".into());
                }
            };
            mode.dmFields |= DM_ORIENTATION | DM_PAPERSIZE | DM_COLOR | DM_COPIES;
            mode.Anonymous1.Anonymous1.dmOrientation = orientation_value;
            mode.Anonymous1.Anonymous1.dmPaperSize = paper_code(paper)?;
            mode.Anonymous1.Anonymous1.dmCopies = 1;
            mode.dmColor = if color {
                DMCOLOR_COLOR
            } else {
                DMCOLOR_MONOCHROME
            };
            if paper.eq_ignore_ascii_case("custom") {
                let width = custom_width_mm.ok_or("Enter a custom paper width")?;
                let height = custom_height_mm.ok_or("Enter a custom paper height")?;
                let (width, height) = if orientation_value == DMORIENT_LANDSCAPE as i16 {
                    (width.max(height), width.min(height))
                } else {
                    (width.min(height), width.max(height))
                };
                if !(50.0..=3276.0).contains(&width) || !(50.0..=3276.0).contains(&height) {
                    let _ = ClosePrinter(printer);
                    return Err("Custom paper dimensions must be between 50 and 3276 mm".into());
                }
                mode.dmFields |= DM_PAPERWIDTH | DM_PAPERLENGTH;
                mode.Anonymous1.Anonymous1.dmPaperWidth = (width * 10.0).round() as i16;
                mode.Anonymous1.Anonymous1.dmPaperLength = (height * 10.0).round() as i16;
            }

            let mut merged = vec![0u64; words];
            let merged_mode = merged.as_mut_ptr().cast::<DEVMODEW>();
            let result = DocumentPropertiesW(
                ptr::null_mut(),
                printer,
                name.as_ptr(),
                merged_mode,
                default_mode,
                DM_IN_BUFFER | DM_OUT_BUFFER,
            );
            let _ = ClosePrinter(printer);
            if result != 1 {
                return Err(last_error(
                    "The printer driver rejected the selected settings",
                ));
            }
            Ok(merged)
        }
    }

    fn validated_devmode(
        printer_name: &str,
        orientation: &str,
        paper: &str,
        custom_width_mm: Option<f64>,
        custom_height_mm: Option<f64>,
        color: bool,
    ) -> Result<Vec<u64>, String> {
        open_printer_and_devmode(
            printer_name,
            orientation,
            paper,
            custom_width_mm,
            custom_height_mm,
            color,
        )
    }

    fn create_printer_dc(
        printer_name: &str,
        orientation: &str,
        paper: &str,
        custom_width_mm: Option<f64>,
        custom_height_mm: Option<f64>,
        color: bool,
    ) -> Result<windows_sys::Win32::Graphics::Gdi::HDC, String> {
        let mode = validated_devmode(
            printer_name,
            orientation,
            paper,
            custom_width_mm,
            custom_height_mm,
            color,
        )?;
        let printer_name_w = wide(printer_name);
        let driver_name = wide("WINSPOOL");
        let hdc = unsafe {
            CreateDCW(
                driver_name.as_ptr(),
                printer_name_w.as_ptr(),
                ptr::null(),
                mode.as_ptr().cast(),
            )
        };
        if hdc.is_null() {
            Err(last_error(&format!(
                "Could not connect to printer '{printer_name}'"
            )))
        } else {
            Ok(hdc)
        }
    }

    fn metrics_for_dc(
        hdc: windows_sys::Win32::Graphics::Gdi::HDC,
    ) -> Result<PrinterMetrics, String> {
        use windows_sys::Win32::Graphics::Gdi::{
            GetDeviceCaps, HORZRES, LOGPIXELSX, LOGPIXELSY, PHYSICALHEIGHT, PHYSICALOFFSETX,
            PHYSICALOFFSETY, PHYSICALWIDTH, VERTRES,
        };
        let width = unsafe { GetDeviceCaps(hdc, HORZRES as i32) };
        let height = unsafe { GetDeviceCaps(hdc, VERTRES as i32) };
        let dpi_x = unsafe { GetDeviceCaps(hdc, LOGPIXELSX as i32) };
        let dpi_y = unsafe { GetDeviceCaps(hdc, LOGPIXELSY as i32) };
        let physical_width = unsafe { GetDeviceCaps(hdc, PHYSICALWIDTH as i32) };
        let physical_height = unsafe { GetDeviceCaps(hdc, PHYSICALHEIGHT as i32) };
        let offset_x = unsafe { GetDeviceCaps(hdc, PHYSICALOFFSETX as i32) };
        let offset_y = unsafe { GetDeviceCaps(hdc, PHYSICALOFFSETY as i32) };
        if width <= 0
            || height <= 0
            || dpi_x <= 0
            || dpi_y <= 0
            || physical_width <= 0
            || physical_height <= 0
        {
            return Err(last_error("The printer reported invalid page dimensions"));
        }
        Ok(PrinterMetrics {
            dpi_x: dpi_x as u32,
            dpi_y: dpi_y as u32,
            printable_width: width as u32,
            printable_height: height as u32,
            physical_width: physical_width as u32,
            physical_height: physical_height as u32,
            offset_x: offset_x.max(0) as u32,
            offset_y: offset_y.max(0) as u32,
        })
    }

    pub fn query_printer_metrics(settings: PrintSettings<'_>) -> Result<PrinterMetrics, String> {
        let hdc = create_printer_dc(
            settings.printer_name,
            settings.orientation,
            settings.paper,
            settings.custom_width_mm,
            settings.custom_height_mm,
            settings.color,
        )?;
        let result = metrics_for_dc(hdc);
        unsafe {
            let _ = DeleteDC(hdc);
        }
        result
    }

    pub fn begin_print(
        state: &PrintingState,
        settings: PrintSettings<'_>,
        fit: bool,
    ) -> Result<PrintJobInfo, String> {
        let hdc = create_printer_dc(
            settings.printer_name,
            settings.orientation,
            settings.paper,
            settings.custom_width_mm,
            settings.custom_height_mm,
            settings.color,
        )?;
        let metrics = match metrics_for_dc(hdc) {
            Ok(metrics) => metrics,
            Err(error) => {
                unsafe {
                    let _ = DeleteDC(hdc);
                }
                return Err(error);
            }
        };
        if metrics.printable_width == 0 || metrics.printable_height == 0 {
            unsafe {
                let _ = DeleteDC(hdc);
            }
            return Err("The printer reported a zero-sized printable area".into());
        }
        let document_name = wide(settings.document_name);
        let info = DOCINFOW {
            cbSize: std::mem::size_of::<DOCINFOW>() as i32,
            lpszDocName: document_name.as_ptr(),
            ..Default::default()
        };
        if unsafe { StartDocW(hdc, &info) } <= 0 {
            unsafe {
                let _ = DeleteDC(hdc);
            }
            return Err(last_error("Windows could not start the print job"));
        }
        let job_id = NEXT_JOB.fetch_add(1, Ordering::Relaxed).to_string();
        let job = PrintJob {
            hdc: hdc as usize,
            width: metrics.printable_width as i32,
            height: metrics.printable_height as i32,
            dpi_x: metrics.dpi_x as i32,
            dpi_y: metrics.dpi_y as i32,
            fit,
            active: true,
        };
        state
            .jobs
            .lock()
            .map_err(|_| "Print jobs are unavailable".to_owned())?
            .insert(job_id.clone(), job);
        Ok(PrintJobInfo {
            job_id,
            dpi_x: metrics.dpi_x,
            dpi_y: metrics.dpi_y,
            printable_width: metrics.printable_width,
            printable_height: metrics.printable_height,
            physical_width: metrics.physical_width,
            physical_height: metrics.physical_height,
            offset_x: metrics.offset_x,
            offset_y: metrics.offset_y,
        })
    }

    fn decode_png(data: &str) -> Result<(u32, u32, Vec<u8>), String> {
        let encoded = data.strip_prefix("data:image/png;base64,").unwrap_or(data);
        let bytes = STANDARD
            .decode(encoded)
            .map_err(|error| format!("Invalid page image: {error}"))?;
        let mut decoder = png::Decoder::new(Cursor::new(bytes));
        decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
        let mut reader = decoder
            .read_info()
            .map_err(|error| format!("Could not decode rendered PDF page: {error}"))?;
        let width = reader.info().width;
        let height = reader.info().height;
        if width == 0
            || height == 0
            || width > 16000
            || height > 16000
            || u64::from(width) * u64::from(height) > 50_000_000
        {
            return Err("Rendered page exceeds the safe print image size".into());
        }
        let mut source = vec![
            0u8;
            reader
                .output_buffer_size()
                .ok_or("Rendered PNG is too large")?
        ];
        let frame = reader
            .next_frame(&mut source)
            .map_err(|error| format!("Could not read rendered PDF page: {error}"))?;
        let source = &source[..frame.buffer_size()];
        let channels = match frame.color_type {
            png::ColorType::Rgb => 3,
            png::ColorType::Rgba => 4,
            png::ColorType::Grayscale => 1,
            png::ColorType::GrayscaleAlpha => 2,
            png::ColorType::Indexed => {
                return Err("PNG palette was not expanded by the decoder".into())
            }
        };
        let mut bgra = Vec::with_capacity(width as usize * height as usize * 4);
        for pixel in source.chunks_exact(channels) {
            let (red, green, blue, alpha) = match channels {
                1 => (pixel[0], pixel[0], pixel[0], 255),
                2 => (pixel[0], pixel[0], pixel[0], pixel[1]),
                3 => (pixel[0], pixel[1], pixel[2], 255),
                _ => (pixel[0], pixel[1], pixel[2], pixel[3]),
            };
            let composite = |component: u8| -> u8 {
                ((u16::from(component) * u16::from(alpha) + 255 * (255 - u16::from(alpha))) / 255)
                    as u8
            };
            bgra.extend_from_slice(&[composite(blue), composite(green), composite(red), 0]);
        }
        Ok((width, height, bgra))
    }

    pub fn print_page(
        state: &PrintingState,
        job_id: &str,
        data: &str,
        raster_dpi: f64,
    ) -> Result<(), String> {
        if !raster_dpi.is_finite() || !(36.0..=1200.0).contains(&raster_dpi) {
            return Err("The page render resolution is invalid".into());
        }
        let (source_width, source_height, mut bgra) = decode_png(data)?;
        let mut jobs = state
            .jobs
            .lock()
            .map_err(|_| "Print jobs are unavailable".to_owned())?;
        let job = jobs
            .get_mut(job_id)
            .ok_or_else(|| "Print job has expired".to_owned())?;
        let hdc = job.hdc as windows_sys::Win32::Graphics::Gdi::HDC;
        if unsafe { StartPage(hdc) } <= 0 {
            jobs.remove(job_id);
            return Err(last_error(
                "The printer could not start a page; check printer status and paper",
            ));
        }
        let source_width_i = source_width as i32;
        let source_height_i = source_height as i32;
        let (dest_width, dest_height) = if job.fit {
            let scale = (job.width as f64 / source_width as f64)
                .min(job.height as f64 / source_height as f64);
            (
                (source_width as f64 * scale).round() as i32,
                (source_height as f64 * scale).round() as i32,
            )
        } else {
            (
                (source_width as f64 * job.dpi_x as f64 / raster_dpi).round() as i32,
                (source_height as f64 * job.dpi_y as f64 / raster_dpi).round() as i32,
            )
        };
        let x = (job.width - dest_width) / 2;
        let y = (job.height - dest_height) / 2;
        let mut bitmap = BITMAPINFO::default();
        bitmap.bmiHeader.biSize =
            std::mem::size_of::<windows_sys::Win32::Graphics::Gdi::BITMAPINFOHEADER>() as u32;
        bitmap.bmiHeader.biWidth = source_width_i;
        bitmap.bmiHeader.biHeight = -source_height_i;
        bitmap.bmiHeader.biPlanes = 1;
        bitmap.bmiHeader.biBitCount = 32;
        bitmap.bmiHeader.biCompression = BI_RGB;
        let copied = unsafe {
            StretchDIBits(
                hdc,
                x,
                y,
                dest_width,
                dest_height,
                0,
                0,
                source_width_i,
                source_height_i,
                bgra.as_mut_ptr().cast(),
                &bitmap,
                DIB_RGB_COLORS,
                SRCCOPY,
            )
        };
        if copied == 0 || copied == -1 {
            jobs.remove(job_id);
            return Err(last_error("The printer driver rejected the page image"));
        }
        if unsafe { EndPage(hdc) } <= 0 {
            jobs.remove(job_id);
            return Err(last_error("The printer could not finish the page"));
        }
        Ok(())
    }

    pub fn end_print(state: &PrintingState, job_id: &str) -> Result<(), String> {
        let mut job = state
            .jobs
            .lock()
            .map_err(|_| "Print jobs are unavailable".to_owned())?
            .remove(job_id)
            .ok_or_else(|| "Print job has expired".to_owned())?;
        let hdc = job.hdc as windows_sys::Win32::Graphics::Gdi::HDC;
        let result = unsafe { EndDoc(hdc) };
        job.active = false;
        if result <= 0 {
            return Err(last_error("Windows could not submit the print job"));
        }
        Ok(())
    }

    pub fn cancel_print(state: &PrintingState, job_id: &str) -> Result<(), String> {
        let job = state
            .jobs
            .lock()
            .map_err(|_| "Print jobs are unavailable".to_owned())?
            .remove(job_id);
        if job.is_none() {
            return Err("Print job has expired".into());
        }
        drop(job);
        Ok(())
    }

    pub fn open_driver_settings(printer_name: &str) -> Result<(), String> {
        use windows_sys::Win32::Graphics::Gdi::DEVMODEW;
        let name = wide(printer_name);
        unsafe {
            let mut printer = windows_sys::Win32::Graphics::Printing::PRINTER_HANDLE::default();
            if OpenPrinterW(name.as_ptr(), &mut printer, ptr::null()) == 0 {
                return Err(last_error(&format!(
                    "Could not open printer '{printer_name}'"
                )));
            }
            let bytes = DocumentPropertiesW(
                ptr::null_mut(),
                printer,
                name.as_ptr(),
                ptr::null_mut(),
                ptr::null(),
                0,
            );
            if bytes <= 0 {
                let _ = ClosePrinter(printer);
                return Err(last_error("Could not read printer driver settings"));
            }
            let mut mode = vec![0u64; (bytes as usize).div_ceil(8)];
            let mode_ptr = mode.as_mut_ptr().cast::<DEVMODEW>();
            let loaded = DocumentPropertiesW(
                ptr::null_mut(),
                printer,
                name.as_ptr(),
                mode_ptr,
                ptr::null(),
                DM_OUT_BUFFER,
            );
            if loaded != 1 {
                let _ = ClosePrinter(printer);
                return Err(last_error("Could not load printer driver settings"));
            }
            let mut edited_mode = vec![0u64; (bytes as usize).div_ceil(8)];
            let result = DocumentPropertiesW(
                ptr::null_mut(),
                printer,
                name.as_ptr(),
                edited_mode.as_mut_ptr().cast::<DEVMODEW>(),
                mode_ptr,
                DM_IN_PROMPT | DM_IN_BUFFER | DM_OUT_BUFFER,
            );
            let _ = ClosePrinter(printer);
            if result < 0 {
                return Err(last_error("Could not open printer settings"));
            }
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{PrintJobInfo, PrintSettings, PrinterInfo, PrinterMetrics};
    #[derive(Default)]
    pub struct PrintingState;
    pub fn query_printer_metrics(_: PrintSettings<'_>) -> Result<PrinterMetrics, String> {
        Err("Printing is supported on Windows only".into())
    }
    pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
        Err("Printing is supported on Windows only".into())
    }
    pub fn begin_print(
        _: &PrintingState,
        _: PrintSettings<'_>,
        _: bool,
    ) -> Result<PrintJobInfo, String> {
        Err("Printing is supported on Windows only".into())
    }
    pub fn print_page(_: &PrintingState, _: &str, _: &str, _: f64) -> Result<(), String> {
        Err("Printing is supported on Windows only".into())
    }
    pub fn end_print(_: &PrintingState, _: &str) -> Result<(), String> {
        Err("Printing is supported on Windows only".into())
    }
    pub fn cancel_print(_: &PrintingState, _: &str) -> Result<(), String> {
        Err("Printing is supported on Windows only".into())
    }
    pub fn open_driver_settings(_: &str) -> Result<(), String> {
        Err("Printing is supported on Windows only".into())
    }
}

pub use platform::{
    begin_print, cancel_print, end_print, list_printers, open_driver_settings, print_page,
    query_printer_metrics, PrintingState,
};

#[cfg(test)]
mod tests {
    use super::parse_page_range;

    #[test]
    fn parses_single_pages_and_ranges() {
        assert_eq!(
            parse_page_range("1, 3, 5-7", 10).unwrap(),
            vec![1, 3, 5, 6, 7]
        );
    }

    #[test]
    fn rejects_invalid_or_out_of_bounds_ranges() {
        assert!(parse_page_range("0, 2", 10).is_err());
        assert!(parse_page_range("2-1", 10).is_err());
        assert!(parse_page_range("1, 11", 10).is_err());
        assert!(parse_page_range("1,,3", 10).is_err());
        assert!(parse_page_range("1-4294967295", u32::MAX).is_err());
    }
}
