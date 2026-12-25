# PDF Merge and Page Management

Structural page changes run in Rust through `lopdf`. pdf.js renders previews only.

## Implemented operations

- Merge ordered PDF files with an independently parsed page range for each file.
- Insert selected pages from a source PDF before or after the current page, at the beginning, or at the end of the active PDF.
- Apply an ordered page plan that can repeat pages, assign page rotation, remove pages, and move single or selected groups.
- Extract the selected pages, preserving the selection order, to a new PDF.
- Use the file picker or Tauri's Explorer drag/drop event to add merge sources; individual merge entries can be removed or moved up/down.
- Open page thumbnails for merge sources and the insert source. The organizer uses lazy page thumbnails, multi-selection, group move controls, reverse-selected order, rotation, duplication, deletion, and extraction.
- Right-click a sidebar thumbnail for insert, duplicate, delete, rotate, move to start/end, or extract actions.

## Rust behavior and limits

Page dictionaries, inherited page boxes/resources, content streams and reachable resource objects are copied/remapped in Rust. Imported pages are placed in a fresh `/Pages` tree; the active document is saved using the existing atomic replacement path and participates in Undo/Redo.

PDF page annotations may contain references to pages omitted from a selected range. Such references are not fully rewritten to equivalent destination pages. Catalog-level structures (outlines/bookmarks, AcroForm, document-level metadata and named destinations) are not merged between source files. Encrypted/permission-restricted PDFs depend on `lopdf` load behavior and should be surfaced as errors. Validate these cases before claiming compatibility.

## Automated checks

`cargo test --lib pages::tests` verifies that merge, insert, extract, reorder, rotation and duplicate results can be reopened and have the expected page count/order markers. The full Rust suite and frontend TypeScript/Vite production build are also required after changes.

## Manual acceptance scenario

1. Open a multi-page PDF, open **Pages → Organize pages**, drag page 4 before page 2, select pages 3 and 5, rotate and duplicate them, then apply.
2. Confirm the viewer/thumbnail numbering updates, use Undo and Redo, save, close, and reopen the PDF. Confirm the order, page count, and rotations in this editor and an independent PDF reader.
3. Open **Pages → Add pages from PDF**, select a source range such as `3, 5, 8-12`, choose insertion after page 10, apply, and confirm the page count rises by seven.
4. Open **Pages → Merge PDFs**, add three PDFs, change their order, adjust at least one page range, remove and re-add a file with Explorer drag/drop, merge to a new path, then reopen and verify the page count and order.
5. Select multiple pages in the organizer and test move-to-number, move to start/end, extract, delete, and right-click sidebar actions. Verify generated PDFs open in an independent reader.

The application has not yet been manually exercised on a real large PDF in this environment.
