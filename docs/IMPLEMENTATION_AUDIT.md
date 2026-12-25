# Implementation audit

Audit date: 2026-12-25. Scope: source in this repository and checks executed in this workspace. `DONE` is reserved for features that are both implemented and verified. The application has not yet been manually exercised against a broad corpus of real PDFs or physical printer/scanner hardware.

## Existing architecture

```text
React + TypeScript (src/App.tsx)
  ├─ pdf.js: PDF page rendering, thumbnails, text search
  └─ Tauri JS API: dialog, invoke commands and official updater client
       └─ Tauri 2 Rust command layer (src-tauri/src/commands.rs)
            ├─ lopdf document/page mutations
            ├─ Windows Print Spooler/GDI print backend and WIA scan dialog
            └─ per-process undo history snapshots in the temp directory
```

The viewer uses pdf.js, not PDFium. `pdfium-render` is optional, disabled by default, and no PDFium runtime is bundled. Document mutations are in Rust through lopdf. Preferences are currently limited to language in browser localStorage; there is no SQLite storage service.

## Feature status

| ID | Function | Status | Actual implementation | What remains |
| -- | ------- | ------ | --------------------- | ------------ |
| V-01 | Open local PDF | PARTIAL | Dialog selects a path; Rust reads metadata and pdf.js loads via Tauri asset protocol. | Validate encrypted, malformed, and unusual PDFs; handle replacement/reload errors and locked files. |
| V-02 | View and navigate pages | PARTIAL | pdf.js renders the current page; page number and previous/next controls work in source. | Verify real PDFs, high-DPI behavior, rotations/crops, fit width/height and fullscreen. |
| V-03 | Page thumbnails | PARTIAL | Lazy canvas thumbnails render visible pages using pdf.js. | Add thumbnail error states and verify large documents/resource release. |
| V-04 | Text search | PARTIAL | Extracts text page by page and jumps to the first page with a match. | Highlight all matches, next/previous match navigation, cancellation, and scan/OCR text. |
| V-05 | Select/copy text, context menu | NOT IMPLEMENTED | Main page is a canvas without a selectable text layer. | Add text-layer selection, clipboard actions, and context menu. |
| V-06 | Zoom | PARTIAL | Scale buttons change current canvas zoom. | Fit width/height, zoom presets, and verify scroll anchoring. |
| T-01 | Add new text | NOT IMPLEMENTED | Explicitly removed from the UI, Tauri command and Rust page module per the latest request. | Re-add only if requested. |
| T-02 | Edit existing PDF text | NOT IMPLEMENTED | No existing text object replacement or glyph/font analysis exists. | Implement a safe text-content editor with font/encoding/layout analysis and explicit unsupported-case reporting. White overlays are not used as a substitute. |
| I-01 | Add/edit images | NOT IMPLEMENTED | No image command or image object model. | Import PNG/JPEG, transform, order, remove, and save with PDF round-trip tests. |
| P-01 | Rotate page | PARTIAL | Rust updates page `/Rotate`, saves atomically, and command is undoable. | Add real-PDF round-trip tests for 90/180/270 and inherited page-tree values. |
| P-02 | Delete page | PARTIAL | Rust deletes a page and rejects deleting the final page; command is undoable. | Test page tree/bookmarks/forms references, malformed PDFs, and saved file reopening. |
| P-03 | Add, duplicate, reorder, extract, resize pages | PARTIAL | Rust can insert selected pages, apply a page order/rotation plan, duplicate and extract pages; React has a thumbnail organizer, multi-select actions and page context menu. Rust tests reopen outputs for insert/reorder/duplicate/extract. Resize is not implemented; multi-page drag as one group is available through move controls, while drag/drop moves one page. | Add resize; improve multi-page drag and verify page links/bookmarks/forms on representative PDFs. Run manual GUI scenarios with large real PDFs. |
| P-04 | Merge and split PDFs | PARTIAL | Rust merges selected ranges from ordered files and extracts selected pages into a new PDF. React supports multi-file picker, file order/removal, per-file ranges, page thumbnails, and Explorer drag/drop while the merge dialog is open. Split-by-range UI is not implemented. | Add a dedicated split workflow; verify mixed-version, encrypted, forms, bookmarks and cross-page-link behavior with real PDFs and independent viewers. |
| A-01 | Highlight, underline, strikeout, comments, shapes, ink, stamps, page numbers | NOT IMPLEMENTED | No annotation subsystem. | Add PDF annotation objects, editing UI, persistence and tests. |
| F-01 | AcroForm viewing/filling | NOT IMPLEMENTED | No form field inspection or editing. | Support text, checkbox, radio and choice fields with saved-value tests. |
| S-01 | Passwords and permission settings | NOT IMPLEMENTED | No encryption/security commands. | Add permitted password/encryption operations and refuse unsupported or unauthorized changes. |
| O-01 | OCR | NOT IMPLEMENTED | Scanner saves a PNG; no OCR engine, text layer or searchable OCR index. | Integrate local Tesseract and language packs, searchable hidden text, and Russian/Uzbek/English tests. |
| X-01 | Compression/optimization | NOT IMPLEMENTED | No PDF optimization pipeline. | Add safe object/image optimization with size and visual regression checks. |
| X-02 | Export PDF to text or PNG/JPEG | NOT IMPLEMENTED | No export commands. | Implement Rust/PDFium-backed export and test content/output. |
| X-03 | Printing | PARTIAL | In-app preview/settings call `EnumPrintersW`, `DocumentPropertiesW`, `CreateDCW`, `GetDeviceCaps`, and GDI `StartDocW`/`StretchDIBits`/`EndDoc`. Pages are rendered from the PDF by pdf.js at print resolution and sent one at a time. | Runtime test with Microsoft Print to PDF and physical printers; verify driver-specific paper/copies/status behavior and saved output. This environment has no spooler service or enumerated printer. |
| X-04 | Scanning | NOT VERIFIED | PowerShell COM calls WIA `ShowAcquireImage` and saves selected PNG path. | Verify with physical WIA scanner, cancellation, output format, and add scanned pages to PDFs. |
| H-01 | Undo/redo | PARTIAL | Rust records up to 20 changes per open process and restores snapshots; automated state test covers undo/redo. | Test actual page/text commands through undo/redo, cleanup after crashes, and semantics across Save/reopen. |
| H-02 | Close prompt: Save / Don't Save / Cancel | PARTIAL | Main-window close is intercepted once; Save waits for `save_pdf`, Don't Save restores the saved history snapshot, and Cancel keeps the editor open. `core:window:allow-destroy` is scoped to the main window. Closing a document clears its history and keeps the app open. | Manual test window X/Alt+F4, document close, and all three choices; ensure OS shutdown/window teardown behavior. |
| H-03 | Autosave and crash recovery | PARTIAL | Page mutations are written immediately with a `.bak`; undo snapshots are temporary and deleted on normal shutdown. | Durable recovery journal, crash recovery UI, backup retention policy, and failure-injection tests. |
| L-01 | Language switching | PARTIAL | English, Russian and Uzbek strings; selection persists in localStorage. | Translate backend errors, scanner/print statuses and remaining accessibility strings; translation completeness check. |
| L-02 | Themes, keyboard shortcuts, drag/drop | NOT IMPLEMENTED | No themes/shortcut map. Drop handler depends on a `File.path` property that WebView2 does not guarantee. | Use Tauri native drag/drop events, add theme and keyboard shortcuts, test Windows WebView2. |
| R-01 | Large-file/memory behavior | PARTIAL | Main page and nearby thumbnails render on demand. Rust `lopdf::Document::load` loads document structures; files over 2 GB are rejected. | Benchmark 500 MB PDFs, bound history disk use, stream/worker structural work and profile malformed inputs. |
| R-02 | Corrupt/encrypted PDF handling | PARTIAL | Errors are surfaced from lopdf/pdf.js. | Fuzzing, recovery behavior, encrypted-file handling and systematic malformed corpus tests. |
| R-03 | Local-only/privacy/security | PARTIAL | PDF commands operate on local paths; the updater contacts only the configured HTTPS GitHub Releases endpoint and no telemetry is added. Tauri verifies update signatures against the configured public key. Unsafe Windows FFI is isolated and documented. | Narrow the Tauri asset protocol scope (currently `**`), validate command paths, harden WIA subprocess/output handling and review temp-file permissions. Configure and test signing keys/secrets and review temp-file permissions. |
| R-04 | SQLite history/preferences | NOT IMPLEMENTED | Language is stored in localStorage; undo state is transient files. | Add SQLite migrations, recent files, settings and durable operation/recovery metadata. |
| B-01 | Windows installer | PARTIAL | `npm run tauri build` produced x64 NSIS and MSI installers. Local artifacts are not updater-signed because no private signing key is configured. | Install/test on clean Windows 10/11; verify offline runtimes, upgrades and uninstall; configure signing and test the release artifacts. |
| U-01 | Automatic updates | PARTIAL | Official Tauri updater plugin, quiet startup check and manual check are implemented. A blank public key prevents network checking; signed-version verification is required and downgrades are disabled. Installation requires explicit confirmation and is blocked by dirty state, an active save/mutation, or document close; Rust history is checked again before install. Eight updater-guard unit tests cover clean, dirty, saving, mutation, close and cancel states. GitHub Actions builds updater artifacts and stages the updater JSON/signatures in a draft. | Add the owner's real public key and private key/password Actions secrets, publish the first signed release manually, then verify a real signed update, invalid signature, offline/error behavior and restart. Existing 0.1.0 installs need a manual bootstrap install. |
| Q-01 | Automated tests | PARTIAL | Six Rust tests cover atomic replacement/backup, page rotate/delete with reopen, undo/redo/savepoint state, print range parsing and page merge/insert/extract/reorder operations. Frontend production build passes. | Add malformed/encrypted/large cases, forms, updater signing/install integration, printer/scanner manual checks and Windows CI. |

## Latest automated validation in this workspace

- `npm ci` and `npm run build`: passed.
- `node --experimental-strip-types --test tests/updateProtection.test.mjs`: passed (8 updater-install guard cases).
- `cargo check --locked --manifest-path src-tauri/Cargo.toml`, `cargo test --locked --manifest-path src-tauri/Cargo.toml --no-fail-fast` (6 passed), and `cargo fmt --check --manifest-path src-tauri/Cargo.toml`: passed.
- `npm run tauri build`: produced the Release x64 executable and NSIS/MSI installers. This build did not create updater signatures because the public/private signing setup is intentionally not configured.
- Signed release and live update scenarios remain unverified until the project owner configures the public key and GitHub secrets and publishes a release. Manual GUI close-dialog behavior and printer/scanner hardware remain unverified here.
- Remaining editor gaps include manual close-flow checks, real-world PDF corpus validation, split-by-range, selectable text, OCR and unimplemented form/annotation/image tools.

## Primary technical risks

1. Existing-text editing is a separate PDF-content/font problem; lopdf does not provide a layout-preserving semantic editor.
2. PDF.js is the current renderer. PDFium is not active and there is no bundled PDFium DLL/runtime.
3. lopdf loads the object graph, so a 500 MB file can require substantially more memory than its on-disk size.
4. Save/discard and undo snapshots touch full PDF files. Disk exhaustion, open handles and process crashes need explicit recovery behavior.
5. Windows printer behavior still depends on driver capabilities; the new Spooler/GDI path has not been exercised against an installed printer in this environment. WIA availability and output format depend on driver/device behavior.
6. Broad asset-protocol scope and shell/PowerShell integrations need a targeted security review before release.

See [ROADMAP.md](ROADMAP.md) for the staged completion plan.
