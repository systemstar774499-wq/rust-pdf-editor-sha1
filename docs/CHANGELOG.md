# Changelog

## Unreleased

- Replaced the `ShellExecuteW("print")` handoff with an in-app print setup and preview, backed by Windows GDI and Print Spooler APIs.
- Added printer enumeration/status, driver settings, paper and orientation choices, color mode, page ranges, copies/collation, reverse order, fit/actual-size handling, annotation rendering, and per-page high-resolution raster spooling.
- Added printer printable-area metrics so the preview can show driver margins and center/fit behavior.
- Kept application close and document close as separate workflows. Save waits for backend success; discard restores the saved history snapshot; cancel keeps the editor open.
- Allowed `window.destroy()` in the `main` window capability so the close dialog can complete the selected Save/Don't Save action without a Tauri permission error.
- Removed the Add Text interface, frontend handler, Tauri command, and backend function as requested. PDF viewing and text search remain.
- Added validation for page ranges and a cap on expanded print requests.
- Added a Pages menu with Rust-backed PDF merge, insertion from another PDF, page extraction, and a thumbnail organizer for reordering, rotation, duplication, deletion, and batch operations.
- Added merge file ordering/removal, per-file page ranges and previews, insertion location/range controls, Explorer drag-and-drop, and right-click page actions.
- Added round-trip Rust tests for merge, insertion, extraction, reordering, and duplicate pages.
- Improved thumbnail drag-and-drop with explicit drag payloads, before/after insertion markers, and an on-screen reorder hint in the organizer.
- Replaced browser-native HTML dragging in the page organizer with pointer-captured drag handling so page cards reorder reliably inside the Tauri WebView.
- Added `docs/PAGE_MANAGEMENT_IMPLEMENTATION.md` with operation details and manual acceptance scenarios.
- Added `docs/PRINTING_IMPLEMENTATION.md` and `docs/CLOSE_BEHAVIOR.md`.

### Verification

- `npm run build` passed.
- `cargo test --no-fail-fast` passed: 6 library tests, 0 binary tests, and 0 doc tests; merge/insert/extract/reorder/duplicate round trips passed.
- `cargo build --release` passed.
- `cargo fmt --check` passed.
- `npm run build` passed (Vite reports the existing large JavaScript chunk warning).
- GUI interaction against user PDFs and an independent PDF reader has not been run in this environment.
- `npm run tauri build -- --target x86_64-pc-windows-msvc` produced a Release x64 executable.
- `npm run tauri build -- --target x86_64-pc-windows-msvc --no-bundle` passed after adding the scoped `core:window:allow-destroy` permission.
- The NSIS installer bundle was blocked because Tauri could not resolve/download its NSIS tool from GitHub in this environment.
- Printer hardware and Microsoft Print to PDF were not runtime-tested because this environment has no Windows Print Spooler service or enumerated printers.
