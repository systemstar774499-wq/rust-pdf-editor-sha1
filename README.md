# Rust PDF Editor

Windows-first desktop PDF editor built with Tauri 2, Rust, React and TypeScript.

## Architecture and technical decisions

The application is split into a Tauri shell, a React viewer, and Rust document services. Tauri commands own all file access and document mutations. The UI sends explicit operations and receives metadata/results; it does not rewrite PDF structures.

```mermaid
flowchart LR
  UI[React UI: navigation, search, page canvas] -->|Tauri commands| APP[Rust application services]
  APP --> DOC[lopdf: page tree and PDF mutations]
  APP --> VIEW[PDFium adapter: planned native rendering]
  APP --> DB[SQLite preferences and recent files]
  UI --> JSVIEW[pdf.js MVP viewer and text search]
```

The MVP viewer uses Mozilla pdf.js in the WebView because it provides a bundled, browser-side PDF renderer without requiring a PDFium DLL at development time. PDFium remains the target for native page rasterization and extraction behind a Rust adapter. `pdfium-render` 0.9.8 is a maintained wrapper, but its runtime still needs a compatible PDFium binary; that binary must be pinned and shipped before claiming offline native rendering. Its bindings serialize calls for thread safety, so parallel work should use separate documents/processes rather than concurrent calls into one instance. `lopdf` is suitable for structural operations and adding new content streams, but it is not a semantic editor: changing existing text safely requires interpreting content streams, font encodings, glyph maps, and layout. The app must report unsupported cases instead of painting over original text.

The Windows Print command asks the system's default PDF application to print the open file. Scan uses the Windows Image Acquisition (WIA) dialog and saves the captured page as a PNG selected by the user; adding that scan directly as a page to the open PDF is not implemented yet.

### Change model

Mutations are explicit commands against an open document path. Save writes to a sibling temporary file then replaces the destination; a backup is created before overwriting. Undo/redo should use an operation journal with before/after document snapshots or reversible operations, not UI-only state. The MVP implements atomic structural save and begins the operation layer; richer journaling is planned.

### Proposed structure

- `src-tauri/src/commands`: Tauri command boundary and validation.
- `src-tauri/src/document`: metadata and file lifecycle.
- `src-tauri/src/pages`: page operations.
- `src-tauri/src/text`: text overlay encoding and insertion.
- `src-tauri/src/storage`: local settings/history.
- `src`: viewer and toolbar UI.

### Dependencies

- Rust: `tauri` 2, `lopdf` 0.35, `serde`, `thiserror`, `tracing`, `tokio`, `rusqlite` (later), and `pdfium-render` (after runtime packaging is pinned).
- UI: React 18, TypeScript, Vite, `@tauri-apps/api` 2, `@tauri-apps/plugin-dialog` 2, `pdfjs-dist` 4.

Versions are constrained to compatible major releases; Cargo/npm lockfiles record the resolved versions. Tauri 2 uses WebView2 on Windows. MSI/NSIS bundling and PDFium/OCR runtime packaging are release engineering work, not yet complete.

### Risks and implementation sequence

1. MVP: open, render pages on demand, page navigation, zoom, text search, page rotation/deletion, add text, save.
2. Images, annotations, merge/split, and reversible operation journal.
3. AcroForm/security/OCR/watermark/print.
4. Memory profiling, malformed-file hardening, Windows installer and offline runtime packaging.

Primary risks are malformed/encrypted PDFs, font encoding fidelity, PDFium distribution/licensing and ABI compatibility, and memory spikes from very large pages. The viewer renders only the visible page and relies on pdf.js internal worker behavior; a bounded page cache is required as the MVP evolves.

## Development

Install Rust stable, Node.js LTS, and the Tauri Windows prerequisites (MSVC build tools and WebView2). Then run `npm install`, `npm run tauri dev`. The first launch requires package retrieval; the built app itself does not require a network connection.

## Current scope

The repository starts at Stage 1. Features are only described as implemented when present in the code; PDF text replacement, forms, OCR, and installer packaging are not yet implemented.
