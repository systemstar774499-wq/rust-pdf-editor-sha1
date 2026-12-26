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
- Added the official Tauri updater plugin, an automatic startup check and a manual update dialog with version details, download progress, explicit install confirmation, localized errors, and a guard against installing while document changes are unsaved.
- Added a signed Windows GitHub Release workflow that checks tag/version/key setup, runs the release checks, and stages a draft release with updater metadata.
- Added updater architecture, signing setup, and manual verification guides. The public key remains intentionally unconfigured; signed releases stay blocked until the project owner supplies a real public key and GitHub signing secrets.
- Enabled `requireSignedVersion`, disabled downgrade updates, removed unused process-plugin permissions, and limited updater capability access to check/download/install. The installer now rechecks Rust document history and blocks while save, mutation, or close work is active.
- Reworked updater copy into explicit English, Russian, and Uzbek UTF-8 strings, added localized failure/blocking messages, and confirmed the file decodes without replacement or mojibake markers.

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
- Automatic update network/signature/install scenarios require a configured public key and published signed release; those credentials and releases were intentionally not created here.
- `npm ci`, `npm run build`, `cargo check --locked --manifest-path src-tauri/Cargo.toml`, `cargo test --locked --manifest-path src-tauri/Cargo.toml --no-fail-fast` (6 passed), and `cargo fmt --check --manifest-path src-tauri/Cargo.toml` passed for the updater changes.
- `node --experimental-strip-types --test tests/updateProtection.test.mjs` passed 8 cases for clean/dirty state, save progress, mutation, closing, and close cancellation.
- `npm run tauri build` produced the Release executable and both x64 NSIS and MSI installers after allowing the bundler to download NSIS. This local build does not generate updater signatures because no signing key is configured.
