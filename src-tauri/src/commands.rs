use crate::{document, pages, printing, windows_tools};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::State;

#[derive(Serialize)]
pub struct CommandResult {
    pub ok: bool,
}

#[derive(Default)]
struct HistorySnapshot {
    path: PathBuf,
    revision: u64,
}

#[derive(Default)]
struct HistoryStack {
    undo: Vec<HistorySnapshot>,
    redo: Vec<HistorySnapshot>,
    current_revision: u64,
    saved_revision: u64,
    next_revision: u64,
    saved_snapshot: Option<PathBuf>,
}

pub struct HistoryState {
    root: PathBuf,
    stacks: Mutex<HashMap<String, HistoryStack>>,
}

impl Default for HistoryState {
    fn default() -> Self {
        Self {
            root: std::env::temp_dir()
                .join(format!("rust-pdf-editor-history-{}", std::process::id())),
            stacks: Mutex::new(HashMap::new()),
        }
    }
}

impl Drop for HistoryState {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

impl HistoryState {
    fn key(path: &str) -> String {
        path.to_lowercase()
    }

    fn snapshot(&self, path: &str) -> Result<PathBuf, String> {
        std::fs::create_dir_all(&self.root).map_err(|error| error.to_string())?;
        let sequence = HISTORY_SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let target = self.root.join(format!("snapshot-{sequence}.pdf"));
        std::fs::copy(path, &target)
            .map_err(|error| format!("Could not record undo state: {error}"))?;
        Ok(target)
    }

    fn apply(
        &self,
        path: &str,
        operation: impl FnOnce() -> Result<(), String>,
    ) -> Result<(), String> {
        let before = self.snapshot(path)?;
        let mut stacks = self
            .stacks
            .lock()
            .map_err(|_| "History is unavailable".to_owned())?;
        let stack = stacks.entry(Self::key(path)).or_default();
        if stack.saved_snapshot.is_none() {
            stack.saved_snapshot = Some(self.snapshot(path)?);
        }
        let revision = stack.current_revision;
        match operation() {
            Ok(()) => {
                for old in stack.redo.drain(..) {
                    let _ = std::fs::remove_file(old.path);
                }
                stack.undo.push(HistorySnapshot {
                    path: before,
                    revision,
                });
                stack.next_revision += 1;
                stack.current_revision = stack.next_revision;
                while stack.undo.len() > 20 {
                    let old = stack.undo.remove(0);
                    let _ = std::fs::remove_file(old.path);
                }
                Ok(())
            }
            Err(error) => {
                let _ = std::fs::remove_file(before);
                Err(error)
            }
        }
    }

    fn step(&self, path: &str, undo: bool) -> Result<(), String> {
        let mut stacks = self
            .stacks
            .lock()
            .map_err(|_| "History is unavailable".to_owned())?;
        let stack = stacks.entry(Self::key(path)).or_default();
        let source = if undo {
            &mut stack.undo
        } else {
            &mut stack.redo
        };
        let restore = source.pop().ok_or_else(|| {
            if undo {
                "Nothing to undo"
            } else {
                "Nothing to redo"
            }
            .to_owned()
        })?;
        let current = match self.snapshot(path) {
            Ok(current) => current,
            Err(error) => {
                source.push(restore);
                return Err(error);
            }
        };
        let current_revision = stack.current_revision;
        if let Err(error) = document::restore_file(Path::new(path), &restore.path) {
            let _ = std::fs::remove_file(current);
            source.push(restore);
            return Err(format!("Could not restore document: {error}"));
        }
        let _ = std::fs::remove_file(restore.path);
        if undo {
            stack.redo.push(HistorySnapshot {
                path: current,
                revision: current_revision,
            });
        } else {
            stack.undo.push(HistorySnapshot {
                path: current,
                revision: current_revision,
            });
        }
        stack.current_revision = restore.revision;
        Ok(())
    }

    fn mark_saved(&self, path: &str) -> Result<(), String> {
        let snapshot = self.snapshot(path)?;
        let mut stacks = self
            .stacks
            .lock()
            .map_err(|_| "History is unavailable".to_owned())?;
        let stack = stacks.entry(Self::key(path)).or_default();
        if let Some(old) = stack.saved_snapshot.replace(snapshot) {
            let _ = std::fs::remove_file(old);
        }
        stack.saved_revision = stack.current_revision;
        Ok(())
    }

    fn discard_changes(&self, path: &str) -> Result<(), String> {
        let mut stacks = self
            .stacks
            .lock()
            .map_err(|_| "History is unavailable".to_owned())?;
        let stack = stacks.entry(Self::key(path)).or_default();
        let Some(saved) = stack.saved_snapshot.as_ref() else {
            return Ok(());
        };
        document::restore_file(Path::new(path), saved)
            .map_err(|error| format!("Could not restore saved document: {error}"))?;
        for item in stack.undo.drain(..).chain(stack.redo.drain(..)) {
            let _ = std::fs::remove_file(item.path);
        }
        stack.current_revision = stack.saved_revision;
        Ok(())
    }

    fn forget(&self, path: &str) {
        if let Ok(mut stacks) = self.stacks.lock() {
            if let Some(stack) = stacks.remove(&Self::key(path)) {
                if let Some(saved) = stack.saved_snapshot {
                    let _ = std::fs::remove_file(saved);
                }
                for item in stack.undo.into_iter().chain(stack.redo) {
                    let _ = std::fs::remove_file(item.path);
                }
            }
        }
    }

    fn availability(&self, path: &str) -> HistoryAvailability {
        let stacks = self.stacks.lock().ok();
        let stack = stacks
            .as_ref()
            .and_then(|value| value.get(&Self::key(path)));
        HistoryAvailability {
            can_undo: stack.is_some_and(|item| !item.undo.is_empty()),
            can_redo: stack.is_some_and(|item| !item.redo.is_empty()),
            is_dirty: stack.is_some_and(|item| item.current_revision != item.saved_revision),
        }
    }
}

static HISTORY_SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[derive(Serialize)]
pub struct HistoryAvailability {
    pub can_undo: bool,
    pub can_redo: bool,
    pub is_dirty: bool,
}

#[tauri::command]
pub fn inspect_pdf(path: String) -> Result<document::PdfInfo, String> {
    document::info(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn updater_is_configured(app: tauri::AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| config.get("pubkey"))
        .and_then(|key| key.as_str())
        .is_some_and(|key| !key.trim().is_empty())
}

#[tauri::command]
pub fn rotate_page(
    state: State<'_, HistoryState>,
    path: String,
    page: u32,
    degrees: u16,
) -> Result<CommandResult, String> {
    if !matches!(degrees, 90 | 180 | 270) {
        return Err("Rotation must be 90, 180, or 270 degrees".into());
    }
    state.apply(&path, || {
        pages::rotate(&path, page, degrees).map_err(|e| e.to_string())
    })?;
    Ok(CommandResult { ok: true })
}
#[tauri::command]
pub fn delete_page(
    state: State<'_, HistoryState>,
    path: String,
    page: u32,
) -> Result<CommandResult, String> {
    state.apply(&path, || {
        pages::delete(&path, page).map_err(|e| e.to_string())
    })?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub fn merge_pdfs(sources: Vec<pages::MergeSource>, output_path: String) -> Result<usize, String> {
    pages::merge_pdfs(&sources, &output_path)
}

#[tauri::command]
pub fn insert_pages_from_pdf(
    state: State<'_, HistoryState>,
    path: String,
    source_path: String,
    page_spec: String,
    insert_after: u32,
) -> Result<CommandResult, String> {
    let source_info = document::info(&source_path).map_err(|e| e.to_string())?;
    let selected = printing::parse_page_range(&page_spec, source_info.page_count as u32)?;
    state.apply(&path, || {
        pages::insert_pages(&path, &source_path, &selected, insert_after)
    })?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub fn apply_page_plan(
    state: State<'_, HistoryState>,
    path: String,
    plan: Vec<pages::PagePlanItem>,
) -> Result<CommandResult, String> {
    state.apply(&path, || pages::apply_plan(&path, &plan))?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub fn extract_pages(
    path: String,
    output_path: String,
    selected: Vec<u32>,
) -> Result<usize, String> {
    pages::extract_pages(&path, &output_path, &selected)
}
#[tauri::command]
pub fn save_pdf(state: State<'_, HistoryState>, path: String) -> Result<CommandResult, String> {
    let mut doc = document::load(&path).map_err(|e| e.to_string())?;
    document::atomic_save(&mut doc, &path).map_err(|e| e.to_string())?;
    state.mark_saved(&path)?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub fn history_availability(state: State<'_, HistoryState>, path: String) -> HistoryAvailability {
    state.availability(&path)
}

#[tauri::command]
pub fn undo(state: State<'_, HistoryState>, path: String) -> Result<CommandResult, String> {
    state.step(&path, true)?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub fn redo(state: State<'_, HistoryState>, path: String) -> Result<CommandResult, String> {
    state.step(&path, false)?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub fn discard_changes(
    state: State<'_, HistoryState>,
    path: String,
) -> Result<CommandResult, String> {
    state.discard_changes(&path)?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub fn forget_document_history(state: State<'_, HistoryState>, path: String) -> CommandResult {
    state.forget(&path);
    CommandResult { ok: true }
}

#[tauri::command]
pub fn list_printers() -> Result<Vec<printing::PrinterInfo>, String> {
    printing::list_printers()
}

#[tauri::command]
pub fn parse_print_pages(specification: String, page_count: u32) -> Result<Vec<u32>, String> {
    printing::parse_page_range(&specification, page_count)
}

#[tauri::command]
pub fn query_printer_metrics(
    printer_name: String,
    orientation: String,
    paper: String,
    custom_width_mm: Option<f64>,
    custom_height_mm: Option<f64>,
    color: bool,
) -> Result<printing::PrinterMetrics, String> {
    printing::query_printer_metrics(printing::PrintSettings {
        printer_name: &printer_name,
        document_name: "",
        orientation: &orientation,
        paper: &paper,
        custom_width_mm,
        custom_height_mm,
        color,
    })
}

#[tauri::command]
pub fn begin_print(
    state: State<'_, printing::PrintingState>,
    printer_name: String,
    document_name: String,
    orientation: String,
    paper: String,
    custom_width_mm: Option<f64>,
    custom_height_mm: Option<f64>,
    color: bool,
    fit_to_page: bool,
) -> Result<printing::PrintJobInfo, String> {
    printing::begin_print(
        &state,
        printing::PrintSettings {
            printer_name: &printer_name,
            document_name: &document_name,
            orientation: &orientation,
            paper: &paper,
            custom_width_mm,
            custom_height_mm,
            color,
        },
        fit_to_page,
    )
}

#[tauri::command]
pub fn print_page(
    state: State<'_, printing::PrintingState>,
    job_id: String,
    image_data: String,
    raster_dpi: f64,
) -> Result<CommandResult, String> {
    printing::print_page(&state, &job_id, &image_data, raster_dpi)?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub fn end_print(
    state: State<'_, printing::PrintingState>,
    job_id: String,
) -> Result<CommandResult, String> {
    printing::end_print(&state, &job_id)?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub fn cancel_print(
    state: State<'_, printing::PrintingState>,
    job_id: String,
) -> Result<CommandResult, String> {
    printing::cancel_print(&state, &job_id)?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub fn open_printer_settings(printer_name: String) -> Result<CommandResult, String> {
    printing::open_driver_settings(&printer_name)?;
    Ok(CommandResult { ok: true })
}

#[tauri::command]
pub async fn scan_image(path: String) -> Result<CommandResult, String> {
    tauri::async_runtime::spawn_blocking(move || windows_tools::scan_image(&path))
        .await
        .map_err(|error| error.to_string())??;
    Ok(CommandResult { ok: true })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn history_can_undo_and_redo_document_changes() {
        let path = std::env::temp_dir().join(format!(
            "pdf-editor-history-test-{}.pdf",
            std::process::id()
        ));
        std::fs::write(&path, b"before").expect("create test document");
        let state = HistoryState::default();
        let path_string = path.to_string_lossy().into_owned();
        state
            .apply(&path_string, || {
                std::fs::write(&path, b"after").map_err(|error| error.to_string())
            })
            .expect("record mutation");
        assert_eq!(
            std::fs::read(&path).expect("read changed document"),
            b"after"
        );
        state.step(&path_string, true).expect("undo mutation");
        assert_eq!(
            std::fs::read(&path).expect("read undone document"),
            b"before"
        );
        state.step(&path_string, false).expect("redo mutation");
        assert_eq!(
            std::fs::read(&path).expect("read redone document"),
            b"after"
        );
        assert!(state.availability(&path_string).is_dirty);
        state.mark_saved(&path_string).expect("record saved state");
        assert!(!state.availability(&path_string).is_dirty);
        state
            .apply(&path_string, || {
                std::fs::write(&path, b"later edit").map_err(|error| error.to_string())
            })
            .expect("record later edit");
        assert!(state.availability(&path_string).is_dirty);
        state
            .discard_changes(&path_string)
            .expect("restore saved document");
        assert_eq!(
            std::fs::read(&path).expect("read restored saved document"),
            b"after"
        );
        assert!(!state.availability(&path_string).is_dirty);
        drop(state);
        let _ = std::fs::remove_file(path);
    }
}
