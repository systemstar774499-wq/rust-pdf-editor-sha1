mod commands;
mod document;
mod pages;
mod printing;
mod windows_tools;

pub fn run() {
    tauri::Builder::default()
        .manage(commands::HistoryState::default())
        .manage(printing::PrintingState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            commands::updater_is_configured,
            commands::inspect_pdf,
            commands::rotate_page,
            commands::delete_page,
            commands::merge_pdfs,
            commands::insert_pages_from_pdf,
            commands::apply_page_plan,
            commands::extract_pages,
            commands::save_pdf,
            commands::list_printers,
            commands::parse_print_pages,
            commands::query_printer_metrics,
            commands::begin_print,
            commands::print_page,
            commands::end_print,
            commands::cancel_print,
            commands::open_printer_settings,
            commands::scan_image,
            commands::history_availability,
            commands::undo,
            commands::redo,
            commands::discard_changes,
            commands::forget_document_history
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Rust PDF Editor");
}
