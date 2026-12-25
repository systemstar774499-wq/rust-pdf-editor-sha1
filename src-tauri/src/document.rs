use serde::Serialize;
use std::path::Path;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum PdfError {
    #[error("Could not read PDF: {0}")]
    Load(#[from] lopdf::Error),
    #[error("Page {0} does not exist")]
    MissingPage(u32),
    #[error("A PDF must contain at least one page")]
    LastPage,
    #[error("Could not write PDF: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Serialize)]
pub struct PdfInfo {
    pub page_count: usize,
    pub file_size: u64,
}

pub fn load(path: &str) -> Result<lopdf::Document, PdfError> {
    let metadata = std::fs::metadata(path)?;
    if metadata.len() > 2_000_000_000 {
        return Err(PdfError::Io(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "PDF exceeds the 2 GB safety limit",
        )));
    }
    Ok(lopdf::Document::load(path)?)
}

pub fn info(path: &str) -> Result<PdfInfo, PdfError> {
    let doc = load(path)?;
    let file_size = std::fs::metadata(path)?.len();
    Ok(PdfInfo {
        page_count: doc.get_pages().len(),
        file_size,
    })
}

pub fn atomic_save(doc: &mut lopdf::Document, path: &str) -> Result<(), PdfError> {
    let target = Path::new(path);
    let tmp = target.with_extension("pdf.tmp");
    let backup = target.with_extension("pdf.bak");
    doc.save(&tmp)?;
    if target.exists() {
        replace_existing(target, &tmp, Some(&backup))?;
        return Ok(());
    }
    std::fs::rename(&tmp, target)?;
    Ok(())
}

pub fn restore_file(target: &Path, replacement: &Path) -> Result<(), std::io::Error> {
    let local_replacement = target.with_extension("pdf.restore.tmp");
    std::fs::copy(replacement, &local_replacement)?;
    replace_existing(target, &local_replacement, None)
}

fn replace_existing(
    target: &Path,
    replacement: &Path,
    backup: Option<&Path>,
) -> Result<(), std::io::Error> {
    #[cfg(windows)]
    {
        use std::{ffi::OsStr, os::windows::ffi::OsStrExt};
        use windows_sys::Win32::Storage::FileSystem::ReplaceFileW;
        let target_w: Vec<u16> = OsStr::new(target).encode_wide().chain(Some(0)).collect();
        let replacement_w: Vec<u16> = OsStr::new(replacement)
            .encode_wide()
            .chain(Some(0))
            .collect();
        let backup_w = backup.map(|path| {
            OsStr::new(path)
                .encode_wide()
                .chain(Some(0))
                .collect::<Vec<_>>()
        });
        if let Some(path) = backup {
            if path.exists() {
                std::fs::remove_file(path)?;
            }
        }
        // SAFETY: every supplied path is a live, null-terminated UTF-16 buffer for this call.
        let replaced = unsafe {
            ReplaceFileW(
                target_w.as_ptr(),
                replacement_w.as_ptr(),
                backup_w
                    .as_ref()
                    .map_or(std::ptr::null(), |value| value.as_ptr()),
                0,
                std::ptr::null(),
                std::ptr::null(),
            )
        };
        if replaced == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        if let Some(path) = backup {
            std::fs::copy(target, path)?;
        }
        std::fs::rename(replacement, target)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replacing_existing_file_preserves_backup() {
        let path =
            std::env::temp_dir().join(format!("pdf-editor-atomic-{}.pdf", std::process::id()));
        let backup = path.with_extension("pdf.bak");
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(&backup);
        std::fs::write(&path, b"original contents").expect("create source file");
        let mut doc = lopdf::Document::with_version("1.5");
        atomic_save(&mut doc, path.to_str().expect("temporary path is UTF-8"))
            .expect("replace source PDF");
        assert_eq!(
            std::fs::read(&backup).expect("backup exists"),
            b"original contents"
        );
        assert!(std::fs::read(&path)
            .expect("new PDF exists")
            .starts_with(b"%PDF-"));
        let _ = std::fs::remove_file(path);
        let _ = std::fs::remove_file(backup);
    }
}
