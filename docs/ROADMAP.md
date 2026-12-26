# Development roadmap

This roadmap follows the existing Tauri 2 + Rust + React architecture. Each stage ends with a production build, automated tests, a documented manual scenario where hardware/UI behavior is involved, and updates to `IMPLEMENTATION_AUDIT.md`.

## Stage 1 — Critical errors and core reliability

**In progress.** Windows atomic replacement, page-operation correctness, undo/redo, and a three-choice close flow are implemented and covered by Rust tests where practical. Add saved-state rollback and close-flow manual checks remain. Validate open, view, search, rotate, delete and reopen output. The Add Text tool was removed per the latest request.

Acceptance: Windows x64 `cargo test` and frontend build pass; all core mutations reopen; close dialog follows each choice without data loss; no failing critical flow.

## Stage 2 — Full PDF text editing

Build a text-object inspection layer that reports page, font, encoding and bounding box. Implement edits only when the content/font mapping can be preserved; otherwise explain why exact replacement is unsupported. Add embedded/subset font handling, Cyrillic/Unicode insertion, selection and text-layer UI. Do not erase original text with white rectangles.

Acceptance: edit supported existing text in fixtures, save/reopen and compare extracted text/render; unsupported-font fixtures produce an accurate limitation message and preserve the original.

## Stage 3 — Images, annotations and page management

**In progress.** Added Rust-side PDF merge with per-file page ranges, insert pages from another PDF, extract selected pages, apply order and rotation plans, and duplicate/delete/rotate/move batches through a thumbnail organizer. The UI has file ordering, page-range inputs, lazy page previews, Explorer drop support, visual drag target, group move controls, language labels, and a thumbnail context menu. Rust tests reopen merge, insert, extract, reorder and duplicate outputs. Resize, dedicated split-by-range UI, image tools, annotation tools and robust link/bookmark/form preservation still remain. The GUI has not been manually exercised against a large real PDF in this environment.

Acceptance: add resize and dedicated split UI; validate all page operations with actual PDFs and an independent reader; preserve or clearly report link/bookmark/form references; manually test drag/drop, ranges, undo/redo, save and reopen.

## Stage 4 — Forms and security

Inspect and fill AcroForm fields, persist values, and add supported password/permission operations. Detect encryption and permissions first. Never bypass unknown passwords or access restrictions.

Acceptance: form fields and security settings survive reopening in independent PDF viewers; unsupported XFA/encryption states are reported.

## Stage 5 — OCR and additional tools

Add local Tesseract integration and language packs for Russian, Uzbek and English; preserve source page image and add searchable text layer. Implement watermark/header/footer, page numbering, image-to-PDF, text export, page image export and compression. Print setup and Spooler/GDI dispatch now exist but still need real-printer and Microsoft Print to PDF acceptance tests.

Acceptance: no document leaves the machine; OCR text is searchable after reopen; exports and scans are validated against source pages.

## Stage 6 — Performance and optimization

Benchmark 500 MB files and long documents, bound page/thumbnail caches and undo storage, move heavy parsing to workers, improve cancellation, and review PDFium adoption/runtime packaging. Profile peak memory and test malformed inputs.

Acceptance: published test corpus has measured load/render/save times and memory ceilings; no UI-thread stalls during long operations.

## Stage 7 — Testing and Windows installer

Expand integration, regression, fuzz and recovery tests. Build NSIS/MSI x64 packages on clean Windows 10/11 machines, verify WebView2/PDFium/OCR runtime handling, upgrades, uninstall and offline operation. Review dependency licenses and security configuration. The app now has a signed Tauri updater flow and a tag-triggered draft-release workflow; add the real public key and GitHub signing secrets, then manually publish and validate the first updater-enabled release. Existing 0.1.0 installations require manual installation of that bootstrap release.

Acceptance: reproducible release build and installer smoke test on both supported Windows versions, with documented checksums/versioning and no unresolved critical defects. Verify a real signed update, signature rejection, offline failure handling and restart before marking the updater complete.
