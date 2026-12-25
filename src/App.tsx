import { useEffect, useRef, useState } from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { check as checkForUpdate, type Update } from "@tauri-apps/plugin-updater";
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { UpdateDialog, type UpdateViewState } from "./UpdateDialog";
import { getInstallationBlockReason } from "./updateProtection";
import type { Language } from "./types";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type Info = { page_count: number; file_size: number };
type CloseTarget = "application" | "document";
type PrinterInfo = { name: string; status: string; is_default: boolean };
type PrinterMetrics = { dpi_x: number; dpi_y: number; printable_width: number; printable_height: number; physical_width: number; physical_height: number; offset_x: number; offset_y: number };
type PrintRangeMode = "all" | "current" | "custom";
type MergeRow = { path: string; page_count: number; page_spec: string };
type PagePlanItem = { source_page: number; rotation_degrees: number };
const pageLabels = {
  en: { pagesMenu: "Pages", merge: "Merge PDFs", addPages: "Insert pages from PDF", organize: "Organize pages", extract: "Extract pages", selected: "Selected pages", dragHint: "Drag a page onto another position to reorder it", selectAll: "Select all", clearSelection: "Clear selection", moveTop: "Move to start", moveEnd: "Move to end", moveTo: "Move before #", move: "Move", reverse: "Reverse selection", duplicate: "Duplicate", deleteSelected: "Delete selected", rotateLeft: "Rotate left", rotateRight: "Rotate right", mergeTitle: "Merge PDF files", addFiles: "Add PDFs", output: "Output file", mergeNow: "Merge", pageRange: "Pages (for example 1, 3-5)", insertTitle: "Insert pages from PDF", insertAt: "Insert", atStart: "At start", atEnd: "At end", beforeCurrent: "Before current page", afterCurrent: "After current page", insertNow: "Insert pages", organizeTitle: "Organize pages", apply: "Apply changes", remove: "Remove", up: "Up", down: "Down", preview: "Preview pages", dropHint: "Drop PDF files here", extractNow: "Extract selected", close: "Close", context: "Page actions", all: "All pages", noSelection: "Select at least one page", file: "File", cancel: "Cancel" },
  ru: { pagesMenu: "Страницы", merge: "Объединить PDF", addPages: "Добавить страницы из PDF", organize: "Упорядочить страницы", extract: "Извлечь страницы", selected: "Выбрано страниц", dragHint: "Перетащите страницу на новое место, чтобы изменить порядок", selectAll: "Выбрать все", clearSelection: "Снять выделение", moveTop: "В начало", moveEnd: "В конец", moveTo: "Перед №", move: "Переместить", reverse: "Изменить порядок выбранных", duplicate: "Дублировать", deleteSelected: "Удалить выбранные", rotateLeft: "Повернуть влево", rotateRight: "Повернуть вправо", mergeTitle: "Объединить PDF файлы", addFiles: "Добавить PDF", output: "Итоговый файл", mergeNow: "Объединить", pageRange: "Страницы (например 1, 3-5)", insertTitle: "Добавить страницы из PDF", insertAt: "Место вставки", atStart: "В начало", atEnd: "В конец", beforeCurrent: "Перед текущей страницей", afterCurrent: "После текущей страницы", insertNow: "Вставить страницы", organizeTitle: "Упорядочить страницы", apply: "Применить изменения", remove: "Удалить", up: "Выше", down: "Ниже", preview: "Миниатюры страниц", dropHint: "Перетащите PDF сюда", extractNow: "Извлечь выбранные", close: "Закрыть", context: "Действия со страницей", all: "Все страницы", noSelection: "Выберите хотя бы одну страницу", file: "Файл", cancel: "Отмена" },
  uz: { pagesMenu: "Sahifalar", merge: "PDF-larni birlashtirish", addPages: "PDF-dan sahifalar qo‘shish", organize: "Sahifalarni tartiblash", extract: "Sahifalarni ajratish", selected: "Tanlangan sahifalar", dragHint: "Sahifani yangi joyga sudrab, tartibni o‘zgartiring", selectAll: "Hammasini tanlash", clearSelection: "Tanlovni bekor qilish", moveTop: "Boshiga", moveEnd: "Oxiriga", moveTo: "Oldidan №", move: "Ko‘chirish", reverse: "Tanlov tartibini almashtirish", duplicate: "Nusxalash", deleteSelected: "Tanlanganlarni o‘chirish", rotateLeft: "Chapga burish", rotateRight: "O‘ngga burish", mergeTitle: "PDF fayllarni birlashtirish", addFiles: "PDF qo‘shish", output: "Natija fayli", mergeNow: "Birlashtirish", pageRange: "Sahifalar (masalan 1, 3-5)", insertTitle: "PDF-dan sahifalar qo‘shish", insertAt: "Joylashuv", atStart: "Boshiga", atEnd: "Oxiriga", beforeCurrent: "Joriy sahifadan oldin", afterCurrent: "Joriy sahifadan keyin", insertNow: "Sahifalarni qo‘shish", organizeTitle: "Sahifalarni tartiblash", apply: "O‘zgarishlarni qo‘llash", remove: "O‘chirish", up: "Yuqoriga", down: "Pastga", preview: "Sahifa rasmlari", dropHint: "PDF fayllarni shu yerga tashlang", extractNow: "Tanlanganlarni ajratish", close: "Yopish", context: "Sahifa amallari", all: "Barcha sahifalar", noSelection: "Kamida bitta sahifani tanlang", file: "Fayl", cancel: "Bekor qilish" }
} satisfies Record<Language, Record<string, string>>;
const labels = {
  en: { open: "Open", rotate: "Rotate", delete: "Delete page", undo: "Undo", redo: "Redo", closeDocument: "Close PDF", closeTitle: "Save changes before closing?", closeMessage: "This document has unsaved changes.", closeSave: "Save", closeDiscard: "Don't Save", closeCancel: "Cancel", save: "Save", print: "Print", scan: "Scan", search: "Search text", find: "Find", pages: "PAGES", document: "DOCUMENT", noDocument: "No document", page: "pages", ready: "Ready", openStart: "Open a PDF to begin", opening: "Opening PDF…", found: "Found on page", noMatches: "No matches found", searching: "Searching…", saved: "Saved changes", savedDone: "Saved", choose: "Choose PDF", openTitle: "Open a document", intro: "View pages, search text, rotate or remove pages.", local: "Local document", language: "Language", hint: "Changes are saved locally to the open file. A .bak copy is created before each mutation.", printSent: "Print job sent", scanning: "Scanning…", printTitle: "Print PDF", printer: "Printer", printerStatus: "Status", refresh: "Refresh", driverSettings: "Printer settings", pageRange: "Pages", allPages: "All pages", currentPage: "Current page", customRange: "Custom range", copies: "Copies", collate: "Collate copies", reverse: "Reverse order", orientation: "Orientation", portrait: "Portrait", landscape: "Landscape", autoRotate: "Auto-rotate pages", fitPage: "Fit to paper and center", actualSize: "Actual size, centered", paperSize: "Paper size", customPaper: "Custom", color: "Color", grayscale: "Black and white", annotations: "Print annotations", preview: "Preview", printNow: "Print", cancelPrint: "Cancel", printingPage: "Sending page", noPrinters: "No Windows printers found", printError: "Print error" },
  ru: { open: "Открыть", rotate: "Повернуть", delete: "Удалить страницу", undo: "Назад", redo: "Вперёд", closeDocument: "Закрыть PDF", closeTitle: "Сохранить изменения перед выходом?", closeMessage: "В документе есть несохранённые изменения.", closeSave: "Сохранить", closeDiscard: "Не сохранить", closeCancel: "Отменить", save: "Сохранить", print: "Печать", scan: "Сканировать", search: "Поиск текста", find: "Найти", pages: "СТРАНИЦЫ", document: "ДОКУМЕНТ", noDocument: "Нет документа", page: "стр.", ready: "Готово", openStart: "Откройте PDF, чтобы начать", opening: "Открытие PDF…", found: "Найдено на странице", noMatches: "Совпадений нет", searching: "Поиск…", saved: "Изменения сохранены", savedDone: "Сохранено", choose: "Выбрать PDF", openTitle: "Откройте документ", intro: "Просматривайте страницы, ищите текст, поворачивайте и удаляйте страницы.", local: "Локальный документ", language: "Язык", hint: "Изменения сохраняются в открытый файл. Перед изменением создаётся копия .bak.", printSent: "Задание отправлено на печать", scanning: "Сканирование…", printTitle: "Печать PDF", printer: "Принтер", printerStatus: "Состояние", refresh: "Обновить", driverSettings: "Настройки принтера", pageRange: "Страницы", allPages: "Все страницы", currentPage: "Текущая страница", customRange: "Диапазон страниц", copies: "Копии", collate: "Сортировать копии", reverse: "В обратном порядке", orientation: "Ориентация", portrait: "Книжная", landscape: "Альбомная", autoRotate: "Автоповорот страниц", fitPage: "Подогнать и центрировать", actualSize: "Фактический размер, по центру", paperSize: "Размер бумаги", customPaper: "Свой размер", color: "Цветная печать", grayscale: "Чёрно-белая печать", annotations: "Печатать аннотации", preview: "Предпросмотр", printNow: "Печать", cancelPrint: "Отмена", printingPage: "Отправка страницы", noPrinters: "Принтеры Windows не найдены", printError: "Ошибка печати" },
  uz: { open: "Ochish", rotate: "Burish", delete: "Sahifani o‘chirish", undo: "Ortga", redo: "Oldinga", closeDocument: "PDF-ni yopish", closeTitle: "Chiqishdan oldin o‘zgarishlarni saqlaysizmi?", closeMessage: "Hujjatda saqlanmagan o‘zgarishlar bor.", closeSave: "Saqlash", closeDiscard: "Saqlamaslik", closeCancel: "Bekor qilish", save: "Saqlash", print: "Chop etish", scan: "Skanerlash", search: "Matnni qidirish", find: "Topish", pages: "SAHIFALAR", document: "HUJJAT", noDocument: "Hujjat yo‘q", page: "sahifa", ready: "Tayyor", openStart: "Boshlash uchun PDF oching", opening: "PDF ochilmoqda…", found: "Sahifada topildi", noMatches: "Moslik topilmadi", searching: "Qidirilmoqda…", saved: "O‘zgarishlar saqlandi", savedDone: "Saqlandi", choose: "PDF tanlash", openTitle: "Hujjatni oching", intro: "Sahifalarni ko‘ring, matnni qidiring, sahifalarni burang yoki o‘chiring.", local: "Mahalliy hujjat", language: "Til", hint: "O‘zgarishlar ochiq faylga saqlanadi. Har bir o‘zgartirishdan oldin .bak nusxasi yaratiladi.", printSent: "Chop etish topshirig‘i yuborildi", scanning: "Skanerlanmoqda…", printTitle: "PDF-ni chop etish", printer: "Printer", printerStatus: "Holat", refresh: "Yangilash", driverSettings: "Printer sozlamalari", pageRange: "Sahifalar", allPages: "Barcha sahifalar", currentPage: "Joriy sahifa", customRange: "Sahifalar oralig‘i", copies: "Nusxalar", collate: "Nusxalarni tartiblash", reverse: "Teskari tartib", orientation: "Yo‘nalish", portrait: "Portret", landscape: "Albom", autoRotate: "Sahifalarni avtomatik burish", fitPage: "Qog‘ozga moslash va markazlash", actualSize: "Haqiqiy o‘lcham, markazda", paperSize: "Qog‘oz o‘lchami", customPaper: "Maxsus", color: "Rangli", grayscale: "Oq-qora", annotations: "Izohlarni chop etish", preview: "Ko‘rib chiqish", printNow: "Chop etish", cancelPrint: "Bekor qilish", printingPage: "Sahifa yuborilmoqda", noPrinters: "Windows printerlari topilmadi", printError: "Chop etish xatosi" }
} satisfies Record<Language, Record<string, string>>;
function PageThumbnail({ doc, number, labelNumber = number, active, onClick, onContextMenu, selected = false, rotation = 0 }: { doc: PDFDocumentProxy; number: number; labelNumber?: number; active: boolean; onClick: (event: React.MouseEvent<HTMLButtonElement>) => void; onContextMenu?: (event: React.MouseEvent) => void; selected?: boolean; rotation?: number }) {
  const root = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { root: element.parentElement, rootMargin: "180px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let task: { cancel: () => void; promise: Promise<void> } | undefined;
    let cancelled = false;
    const render = async () => {
      if (!visible || !canvas.current) return;
      const pdfPage = await doc.getPage(number);
      if (cancelled || !canvas.current) return;
      const base = pdfPage.getViewport({ scale: 1 });
      const viewport = pdfPage.getViewport({ scale: Math.min(128 / base.width, 72 / base.height) });
      const element = canvas.current;
      element.width = Math.ceil(viewport.width); element.height = Math.ceil(viewport.height);
      const context = element.getContext("2d");
      if (context) { task = pdfPage.render({ canvasContext: context, viewport }); await task.promise; }
    };
    void render().catch(() => undefined);
    return () => { cancelled = true; task?.cancel(); };
  }, [doc, number, visible]);
  return <button ref={root} className={`thumb ${active ? "active" : ""} ${selected ? "selected" : ""}`} onClick={onClick} onContextMenu={onContextMenu}><canvas ref={canvas} style={{ transform: `rotate(${rotation}deg)` }}/><span>{labelNumber}</span></button>;
}
function paperDimensions(name: string, customWidth: number, customHeight: number, orientation: "portrait" | "landscape") {
  const sizes: Record<string, [number, number]> = { a3: [297, 420], a4: [210, 297], a5: [148, 210], letter: [215.9, 279.4], legal: [215.9, 355.6] };
  const [rawWidth, rawHeight] = name === "custom" ? [customWidth, customHeight] : sizes[name] ?? sizes.a4;
  return orientation === "landscape"
    ? { width: Math.max(rawWidth, rawHeight), height: Math.min(rawWidth, rawHeight) }
    : { width: Math.min(rawWidth, rawHeight), height: Math.max(rawWidth, rawHeight) };
}
function PrintPreview({ doc, pageNumber, paperWidth, paperHeight, fitToPage, autoRotate, annotations, zoom, metrics, onError }: {
  doc: PDFDocumentProxy; pageNumber: number; paperWidth: number; paperHeight: number;
  fitToPage: boolean; autoRotate: boolean; annotations: boolean; zoom: number; metrics?: PrinterMetrics; onError: (message: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | undefined;
    const render = async () => {
      const pdfPage = await doc.getPage(pageNumber);
      if (cancelled || !canvasRef.current) return;
      const original = pdfPage.getViewport({ scale: 1, rotation: pdfPage.rotate });
      const paperIsLandscape = metrics ? metrics.printable_width > metrics.printable_height : paperWidth > paperHeight;
      const shouldRotate = autoRotate && ((original.width > original.height) !== paperIsLandscape);
      const rotation = (pdfPage.rotate + (shouldRotate ? 90 : 0)) % 360;
      const frameScale = Math.min(420 * zoom / paperWidth, 560 * zoom / paperHeight);
      const frameWidth = paperWidth * frameScale;
      const frameHeight = paperHeight * frameScale;
      const pageBox = pdfPage.getViewport({ scale: 1, rotation });
      const physicalWidth = metrics?.physical_width ?? paperWidth * 96 / 25.4;
      const physicalHeight = metrics?.physical_height ?? paperHeight * 96 / 25.4;
      const left = metrics ? frameWidth * metrics.offset_x / physicalWidth : frameWidth * .03;
      const top = metrics ? frameHeight * metrics.offset_y / physicalHeight : frameHeight * .03;
      const areaWidth = metrics ? frameWidth * metrics.printable_width / physicalWidth : frameWidth * .94;
      const areaHeight = metrics ? frameHeight * metrics.printable_height / physicalHeight : frameHeight * .94;
      const fitScale = Math.min(areaWidth / pageBox.width, areaHeight / pageBox.height);
      const actualWidth = metrics
        ? pageBox.width / 72 * metrics.dpi_x * frameWidth / physicalWidth
        : pageBox.width * frameScale * 25.4 / 72;
      const actualHeight = metrics
        ? pageBox.height / 72 * metrics.dpi_y * frameHeight / physicalHeight
        : pageBox.height * frameScale * 25.4 / 72;
      const contentWidth = fitToPage ? pageBox.width * fitScale : actualWidth;
      const contentHeight = fitToPage ? pageBox.height * fitScale : actualHeight;
      const renderScale = Math.max(contentWidth / pageBox.width, contentHeight / pageBox.height) * devicePixelRatio;
      const viewport = pdfPage.getViewport({ scale: renderScale, rotation });
      const canvas = canvasRef.current;
      const context = canvas.getContext("2d");
      if (!context) return;
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.style.width = `${contentWidth}px`;
      canvas.style.height = `${contentHeight}px`;
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      task = pdfPage.render({
        canvasContext: context,
        viewport,
        intent: "print",
        background: "#ffffff",
        annotationMode: annotations ? pdfjs.AnnotationMode.ENABLE : pdfjs.AnnotationMode.DISABLE,
      });
      await task.promise;
    };
    void render().catch(error => { if (!cancelled) onError(String(error)); });
    return () => { cancelled = true; task?.cancel(); };
  }, [doc, pageNumber, paperWidth, paperHeight, fitToPage, autoRotate, annotations, zoom, metrics, onError]);
  const scale = Math.min(420 * zoom / paperWidth, 560 * zoom / paperHeight);
  const frameWidth = paperWidth * scale;
  const frameHeight = paperHeight * scale;
  const physicalWidth = metrics?.physical_width ?? paperWidth * 96 / 25.4;
  const physicalHeight = metrics?.physical_height ?? paperHeight * 96 / 25.4;
  const left = metrics ? frameWidth * metrics.offset_x / physicalWidth : frameWidth * .03;
  const top = metrics ? frameHeight * metrics.offset_y / physicalHeight : frameHeight * .03;
  const areaWidth = metrics ? frameWidth * metrics.printable_width / physicalWidth : frameWidth * .94;
  const areaHeight = metrics ? frameHeight * metrics.printable_height / physicalHeight : frameHeight * .94;
  return <div className="printPaper" style={{ width: frameWidth, height: frameHeight }}><div className="printableArea" style={{ left, top, width: areaWidth, height: areaHeight }}><canvas ref={canvasRef}/></div></div>;
}
export default function App() {
  const [language, setLanguage] = useState<Language>(() => {
    const saved = localStorage.getItem("language");
    return saved === "ru" || saved === "uz" ? saved : "en";
  });
  const t = labels[language];
  const pt = pageLabels[language];
  const [path, setPath] = useState<string>();
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [info, setInfo] = useState<Info>();
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(labels[language].openStart);
  const [busy, setBusy] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [documentSaveBusy, setDocumentSaveBusy] = useState(false);
  const [documentCloseBusy, setDocumentCloseBusy] = useState(false);
  const [updaterOpen, setUpdaterOpen] = useState(false);
  const [updaterState, setUpdaterState] = useState<UpdateViewState>("checking");
  const [updaterBusy, setUpdaterBusy] = useState(false);
  const [updaterError, setUpdaterError] = useState("");
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [updateContentLength, setUpdateContentLength] = useState<number>();
  const [updateMetadata, setUpdateMetadata] = useState<{ currentVersion: string; version: string; body?: string; date?: string }>();
  const [closePrompt, setClosePrompt] = useState(false);
  const [closeTarget, setCloseTarget] = useState<CloseTarget>("application");
  const [closeBusy, setCloseBusy] = useState(false);
  const [pendingOpen, setPendingOpen] = useState<string>();
  const closePromptRef = useRef(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [printBusy, setPrintBusy] = useState(false);
  const [printError, setPrintError] = useState("");
  const [printProgress, setPrintProgress] = useState("");
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState("");
  const [printerMetrics, setPrinterMetrics] = useState<PrinterMetrics>();
  const [rangeMode, setRangeMode] = useState<PrintRangeMode>("all");
  const [rangeText, setRangeText] = useState("1-1");
  const [copies, setCopies] = useState(1);
  const [collate, setCollate] = useState(true);
  const [reverseOrder, setReverseOrder] = useState(false);
  const [orientation, setOrientation] = useState<"portrait" | "landscape">("portrait");
  const [paper, setPaper] = useState("a4");
  const [customWidth, setCustomWidth] = useState(210);
  const [customHeight, setCustomHeight] = useState(297);
  const [color, setColor] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [fitToPage, setFitToPage] = useState(true);
  const [printAnnotations, setPrintAnnotations] = useState(true);
  const [previewPage, setPreviewPage] = useState(1);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeRows, setMergeRows] = useState<MergeRow[]>([]);
  const [mergePreview, setMergePreview] = useState<PDFDocumentProxy>();
  const [mergePreviewPath, setMergePreviewPath] = useState("");
  const [mergeError, setMergeError] = useState("");
  const [mergeBusy, setMergeBusy] = useState(false);
  const [insertOpen, setInsertOpen] = useState(false);
  const [insertPath, setInsertPath] = useState("");
  const [insertInfo, setInsertInfo] = useState<Info>();
  const [insertPreview, setInsertPreview] = useState<PDFDocumentProxy>();
  const [insertSpec, setInsertSpec] = useState("1");
  const [insertPosition, setInsertPosition] = useState<"start" | "end" | "before" | "after">("after");
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [pagePlan, setPagePlan] = useState<PagePlanItem[]>([]);
  const [organizeSelected, setOrganizeSelected] = useState<Set<number>>(new Set());
  const [dropIndex, setDropIndex] = useState<number>();
  const [dropAfter, setDropAfter] = useState(false);
  const organizerGridRef = useRef<HTMLDivElement>(null);
  const pointerDragRef = useRef<{ pointerId: number; from: number; startX: number; startY: number; active: boolean }>();
  const [moveTarget, setMoveTarget] = useState("1");
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; page: number }>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pendingMutationRef = useRef<Promise<void> | null>(null);
  const saveOperationRef = useRef<Promise<void> | null>(null);
  const documentClosingRef = useRef(false);
  const installingUpdateRef = useRef(false);
  const updateCandidateRef = useRef<Update | null>(null);
  const updaterBusyRef = useRef(false);
  const updateDownloadCompleteRef = useRef(false);
  const saveCurrentDocument = async (targetPath: string | undefined = path) => {
    if (installingUpdateRef.current) return;
    if (!targetPath) return;
    if (saveOperationRef.current) return await saveOperationRef.current;

    setDocumentSaveBusy(true);
    const operation = invoke("save_pdf", { path: targetPath }).then(() => {
      if (path === targetPath) {
        setStatus(t.savedDone);
        setIsDirty(false);
      }
    });
    saveOperationRef.current = operation;
    try {
      await operation;
    } catch (error) {
      if (path === targetPath) setStatus(String(error));
      throw error;
    } finally {
      if (saveOperationRef.current === operation) {
        saveOperationRef.current = null;
        setDocumentSaveBusy(false);
      }
    }
  };
  const currentInstallationBlockReason = () => getInstallationBlockReason({
    dirty: isDirty,
    mutationPending: Boolean(pendingMutationRef.current),
    savePending: Boolean(saveOperationRef.current) || documentSaveBusy,
    documentClosing: documentClosingRef.current || documentCloseBusy,
    closePromptActive: closePromptRef.current || closePrompt || closeBusy,
  });
  const installationBlockReason = currentInstallationBlockReason();
  const checkUpdates = async (showDialog: boolean) => {
    if (updaterBusyRef.current) return;
    if (updateCandidateRef.current && updateDownloadCompleteRef.current && updaterState === "downloaded") {
      setUpdaterState("downloaded");
      setUpdaterOpen(true);
      return;
    }
    updaterBusyRef.current = true;
    setUpdaterBusy(true);
    setUpdaterError("");
    if (showDialog) { setUpdaterOpen(true); setUpdaterState("checking"); }
    try {
      const configured = await invoke<boolean>("updater_is_configured");
      if (!configured) {
        if (showDialog) {
          setUpdaterError(language === "ru"
            ? "Автообновление не настроено: в конфигурации приложения отсутствует публичный ключ подписи."
            : language === "uz"
              ? "Avtomatik yangilash sozlanmagan: ilova konfiguratsiyasida imzo ochiq kaliti yo‘q."
              : "Automatic updates are not configured: the app has no updater public signing key.");
          setUpdaterState("error");
        }
        return;
      }
      const candidate = await checkForUpdate({ timeout: 20_000 });
      if (!candidate) {
        if (showDialog) setUpdaterState("current");
        return;
      }
      if (updateCandidateRef.current) await updateCandidateRef.current.close().catch(() => undefined);
      updateCandidateRef.current = candidate;
      updateDownloadCompleteRef.current = false;
      setUpdateMetadata({ currentVersion: candidate.currentVersion, version: candidate.version, body: candidate.body, date: candidate.date });
      setDownloadedBytes(0);
      setUpdateContentLength(undefined);
      setUpdaterState("available");
      setUpdaterOpen(true);
    } catch (error) {
      if (showDialog) {
        setUpdaterError(String(error));
        setUpdaterState("error");
      }
    } finally {
      updaterBusyRef.current = false;
      setUpdaterBusy(false);
    }
  };
  const downloadUpdate = async () => {
    const candidate = updateCandidateRef.current;
    if (!candidate || updaterBusyRef.current) return;
    updaterBusyRef.current = true;
    setUpdaterBusy(true);
    setDownloadedBytes(0);
    setUpdateContentLength(undefined);
    setUpdaterError("");
    setUpdaterState("downloading");
    try {
      await candidate.download(event => {
        if (event.event === "Started") setUpdateContentLength(event.data.contentLength);
        if (event.event === "Progress") setDownloadedBytes(value => value + event.data.chunkLength);
      });
      updateDownloadCompleteRef.current = true;
      setUpdaterState("downloaded");
    } catch (error) {
      updateDownloadCompleteRef.current = false;
      setUpdaterError(String(error));
      setUpdaterState("error");
    } finally {
      updaterBusyRef.current = false;
      setUpdaterBusy(false);
    }
  };
  const installUpdate = async () => {
    const candidate = updateCandidateRef.current;
    if (!candidate || updaterBusyRef.current) return;
    if (currentInstallationBlockReason()) return;
    updaterBusyRef.current = true;
    setUpdaterBusy(true);
    setUpdaterError("");
    try {
      if (path) {
        const history = await invoke<{ is_dirty: boolean }>("history_availability", { path });
        if (history.is_dirty) {
          setIsDirty(true);
          return;
        }
        setIsDirty(false);
      }
      if (currentInstallationBlockReason()) return;
      installingUpdateRef.current = true;
      await candidate.install({ restartAfterInstall: true });
      updateCandidateRef.current = null;
      updateDownloadCompleteRef.current = false;
    } catch (error) {
      setUpdaterError(String(error));
      setUpdaterState("error");
    } finally {
      installingUpdateRef.current = false;
      updaterBusyRef.current = false;
      setUpdaterBusy(false);
    }
  };
  const closeUpdaterDialog = () => {
    setUpdaterOpen(false);
    if (updaterState !== "downloaded") {
      const candidate = updateCandidateRef.current;
      updateCandidateRef.current = null;
      updateDownloadCompleteRef.current = false;
      if (candidate) void candidate.close().catch(() => undefined);
    }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => { void checkUpdates(false); }, 2500);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void getCurrentWindow().onCloseRequested(event => {
      if (closePromptRef.current) { event.preventDefault(); return; }
      if (!isDirty && !pendingMutationRef.current && !saveOperationRef.current) return;
      event.preventDefault();
      closePromptRef.current = true;
      setCloseTarget("application");
      setPendingOpen(undefined);
      setClosePrompt(true);
    }).then(handler => { unlisten = handler; });
    return () => unlisten?.();
  }, [isDirty, closePrompt]);
  useEffect(() => {
    if (!printOpen || !selectedPrinter) { setPrinterMetrics(undefined); return; }
    let cancelled = false;
    setPrinterMetrics(undefined);
    void invoke<PrinterMetrics>("query_printer_metrics", {
      printerName: selectedPrinter,
      orientation,
      paper,
      customWidthMm: paper === "custom" ? customWidth : null,
      customHeightMm: paper === "custom" ? customHeight : null,
      color,
    }).then(metrics => { if (!cancelled) setPrinterMetrics(metrics); })
      .catch(error => { if (!cancelled) setPrintError(String(error)); });
    return () => { cancelled = true; };
  }, [printOpen, selectedPrinter, orientation, paper, customWidth, customHeight, color]);
  const openPdf = async (chosen?: string, confirmedClose = false) => {
    if (installingUpdateRef.current) return;
    try {
      if (saveOperationRef.current) await saveOperationRef.current;
      const selected = chosen ?? await open({ multiple: false, filters: [{ name: "PDF", extensions: ["pdf"] }] });
      if (typeof selected !== "string") return;
      if (!confirmedClose && path && selected !== path && isDirty) {
        setPendingOpen(selected);
        setCloseTarget("document");
        closePromptRef.current = true;
        setClosePrompt(true);
        return;
      }
      setBusy(true); setStatus(t.opening);
      const meta = await invoke<Info>("inspect_pdf", { path: selected });
      const loading = pdfjs.getDocument({ url: convertFileSrc(selected) });
      const pdf = await loading.promise;
      if (path && path !== selected) await invoke("forget_document_history", { path });
      if (doc) await doc.destroy();
      setPath(selected); setInfo(meta); setDoc(pdf); setPage(1); setStatus(t.ready);
      const history = await invoke<{ can_undo: boolean; can_redo: boolean; is_dirty: boolean }>("history_availability", { path: selected });
      setCanUndo(history.can_undo); setCanRedo(history.can_redo); setIsDirty(history.is_dirty);
    } catch (error) { setStatus(String(error)); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      if (!doc || !canvasRef.current) return;
      const pdfPage = await doc.getPage(page);
      if (cancelled) return;
      const viewport = pdfPage.getViewport({ scale: zoom });
      const canvas = canvasRef.current; const context = canvas.getContext("2d");
      if (!context) return;
      canvas.width = Math.floor(viewport.width * devicePixelRatio); canvas.height = Math.floor(viewport.height * devicePixelRatio);
      canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`;
      await pdfPage.render({ canvasContext: context, viewport, transform: devicePixelRatio !== 1 ? [devicePixelRatio, 0, 0, devicePixelRatio, 0, 0] : undefined }).promise;
    };
    void render().catch(e => setStatus(String(e)));
    return () => { cancelled = true; };
  }, [doc, page, zoom]);
  const search = async () => {
    if (!doc || !query.trim()) return;
    setStatus(t.searching);
    for (let i = 1; i <= doc.numPages; i++) {
      const content = await (await doc.getPage(i)).getTextContent();
      if (content.items.some(item => "str" in item && item.str.toLowerCase().includes(query.toLowerCase()))) { setPage(i); setStatus(`${t.found} ${i}`); return; }
    }
    setStatus(t.noMatches);
  };
  const mutate = async (command: string, args: Record<string, unknown>) => {
    if (installingUpdateRef.current) return;
    if (!path) return;
    setBusy(true);
    setIsDirty(true);
    const operation = (async () => {
      try { await invoke(command, { path, ...args }); setStatus(t.saved); await openPdf(path); }
      catch (error) {
        setStatus(String(error));
        try {
          const history = await invoke<{ is_dirty: boolean }>("history_availability", { path });
          setIsDirty(history.is_dirty);
        } catch (historyError) { setStatus(`${String(error)}; ${String(historyError)}`); }
      }
    })();
    pendingMutationRef.current = operation;
    try { await operation; }
    finally { if (pendingMutationRef.current === operation) pendingMutationRef.current = null; setBusy(false); }
  };
  const travelHistory = async (direction: "undo" | "redo") => {
    if (installingUpdateRef.current) return;
    if (!path) return;
    setBusy(true);
    setIsDirty(true);
    const operation = (async () => {
      try {
        await invoke(direction, { path });
        setStatus(direction === "undo" ? t.undo : t.redo);
        await openPdf(path);
      } catch (error) {
        setStatus(String(error));
        try {
          const history = await invoke<{ is_dirty: boolean }>("history_availability", { path });
          setIsDirty(history.is_dirty);
        } catch (historyError) { setStatus(`${String(error)}; ${String(historyError)}`); }
      }
    })();
    pendingMutationRef.current = operation;
    try { await operation; }
    finally { if (pendingMutationRef.current === operation) pendingMutationRef.current = null; setBusy(false); }
  };
  const clearDocument = async () => {
    const previous = doc;
    setPath(undefined); setDoc(undefined); setInfo(undefined); setPage(1);
    setCanUndo(false); setCanRedo(false); setIsDirty(false); setQuery(""); setStatus(t.ready);
    if (previous) await previous.destroy();
  };
  const closeCurrentDocument = async () => {
    if (installingUpdateRef.current) return;
    if (!path) return;
    if (documentClosingRef.current) return;
    const closingPath = path;
    setPendingOpen(undefined);
    setCloseTarget("document");
    documentClosingRef.current = true;
    setDocumentCloseBusy(true);
    try {
      if (saveOperationRef.current) await saveOperationRef.current;
      const history = await invoke<{ is_dirty: boolean }>("history_availability", { path: closingPath });
      setIsDirty(history.is_dirty);
      if (history.is_dirty) {
        closePromptRef.current = true;
        setClosePrompt(true);
        return;
      }
      await invoke("forget_document_history", { path: closingPath });
      await clearDocument();
    } catch (error) {
      setStatus(String(error));
    } finally {
      documentClosingRef.current = false;
      setDocumentCloseBusy(false);
    }
  };
  const closeWithChoice = async (choice: "save" | "discard" | "cancel") => {
    if (choice === "cancel") { setPendingOpen(undefined); closePromptRef.current = false; setClosePrompt(false); return; }
    if (closeBusy) return;
    if (!path) { setClosePrompt(false); await getCurrentWindow().destroy(); return; }
    setCloseBusy(true);
    try {
      if (pendingMutationRef.current) await pendingMutationRef.current;
      if (saveOperationRef.current) await saveOperationRef.current;
      if (choice === "save") await saveCurrentDocument(path);
      else await invoke("discard_changes", { path });
      setClosePrompt(false);
      const target = closeTarget;
      const next = pendingOpen;
      setPendingOpen(undefined);
      if (target === "document") {
        await invoke("forget_document_history", { path });
        await clearDocument();
        closePromptRef.current = false;
        setClosePrompt(false);
        if (next) await openPdf(next, true);
      } else {
        await getCurrentWindow().destroy();
      }
    } catch (error) { setStatus(String(error)); }
    finally { setCloseBusy(false); }
  };
  const refreshPrinterList = async () => {
    try {
      const list = await invoke<PrinterInfo[]>("list_printers");
      setPrinters(list);
      setSelectedPrinter(current => list.some(printer => printer.name === current)
        ? current
        : (list.find(printer => printer.is_default)?.name ?? list[0]?.name ?? ""));
      setPrintError(list.length ? "" : t.noPrinters);
    } catch (error) { setPrintError(String(error)); }
  };
  const openPrintDialog = async () => {
    if (!doc || !path) return;
    setPrintError("");
    setPrintProgress("");
    setRangeMode("all");
    setRangeText(`${page}`);
    setPreviewPage(page);
    setPrintOpen(true);
    await refreshPrinterList();
  };
  const print = async () => {
    if (!path || !doc || !selectedPrinter) return;
    if (!Number.isInteger(copies) || copies < 1 || copies > 99) {
      setPrintError(`${t.copies}: 1–99`);
      return;
    }
    setPrintBusy(true);
    setPrintError("");
    let jobId: string | undefined;
    try {
      const specification = rangeMode === "all" ? `1-${doc.numPages}` : rangeMode === "current" ? `${page}` : rangeText;
      const selectedPages = await invoke<number[]>("parse_print_pages", { specification, pageCount: doc.numPages });
      if (selectedPages.length * copies > 100_000) throw new Error("A print request can contain at most 100,000 pages including copies");
      const documentName = path.split(/[\\/]/).pop() ?? "PDF document";
      const job = await invoke<PrinterMetrics & { job_id: string }>("begin_print", {
        printerName: selectedPrinter,
        documentName,
        orientation,
        paper,
        customWidthMm: paper === "custom" ? customWidth : null,
        customHeightMm: paper === "custom" ? customHeight : null,
        color,
        fitToPage,
      });
      jobId = job.job_id;
      let sequence = collate
        ? Array.from({ length: copies }, () => selectedPages).flat()
        : selectedPages.flatMap(selected => Array.from({ length: copies }, () => selected));
      if (reverseOrder) sequence = sequence.reverse();
      const canvas = document.createElement("canvas");
      try {
        for (let index = 0; index < sequence.length; index++) {
          const pageNumber = sequence[index];
          setPrintProgress(`${t.printingPage} ${index + 1}/${sequence.length}`);
          const pdfPage = await doc.getPage(pageNumber);
          const original = pdfPage.getViewport({ scale: 1, rotation: pdfPage.rotate });
          const rotate = autoRotate && ((original.width > original.height) !== (job.printable_width > job.printable_height));
          const rotation = (pdfPage.rotate + (rotate ? 90 : 0)) % 360;
          const pageBox = pdfPage.getViewport({ scale: 1, rotation });
          let effectiveDpi = Math.min(600, Math.max(300, Math.min(job.dpi_x, job.dpi_y)));
          let scale = effectiveDpi / 72;
          scale = Math.min(scale, Math.sqrt(18_000_000 / (pageBox.width * pageBox.height)), 10_000 / Math.max(pageBox.width, pageBox.height));
          effectiveDpi = scale * 72;
          const viewport = pdfPage.getViewport({ scale, rotation });
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Could not create the print page image");
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          await pdfPage.render({
            canvasContext: context,
            viewport,
            intent: "print",
            background: "#ffffff",
            annotationMode: printAnnotations ? pdfjs.AnnotationMode.ENABLE : pdfjs.AnnotationMode.DISABLE,
          }).promise;
          const imageData = canvas.toDataURL("image/png");
          canvas.width = 0;
          canvas.height = 0;
          await invoke("print_page", { jobId, imageData, rasterDpi: effectiveDpi });
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
      await invoke("end_print", { jobId });
      jobId = undefined;
      setPrintOpen(false);
      setStatus(t.printSent);
    } catch (error) {
      let message = String(error);
      if (jobId) {
        try { await invoke("cancel_print", { jobId }); }
        catch (cleanupError) { message += `; cancellation failed: ${String(cleanupError)}`; }
      }
      setPrintError(message);
    } finally {
      setPrintBusy(false);
      setPrintProgress("");
    }
  };
  const openPrinterSettings = async () => {
    if (!selectedPrinter || printBusy) return;
    try {
      await invoke("open_printer_settings", { printerName: selectedPrinter });
      await refreshPrinterList();
    } catch (error) { setPrintError(String(error)); }
  };
  const scan = async () => {
    const output = await save({ defaultPath: "scan.png", filters: [{ name: "PNG image", extensions: ["png"] }] });
    if (!output) return;
    setBusy(true); setStatus(t.scanning);
    try { await invoke("scan_image", { path: output }); setStatus(`Scan saved as PNG: ${output}`); }
    catch (error) { setStatus(String(error)); }
    finally { setBusy(false); }
  };
  const addMergePaths = async (paths: string[]) => {
    setMergeError("");
    const rows: MergeRow[] = [];
    for (const filePath of paths) {
      if (!filePath.toLowerCase().endsWith(".pdf")) continue;
      try {
        const meta = await invoke<Info>("inspect_pdf", { path: filePath });
        rows.push({ path: filePath, page_count: meta.page_count, page_spec: `1-${meta.page_count}` });
      } catch (error) { setMergeError(`${filePath}: ${String(error)}`); }
    }
    setMergeRows(current => {
      const known = new Set(current.map(row => row.path.toLowerCase()));
      return [...current, ...rows.filter(row => !known.has(row.path.toLowerCase()))];
    });
  };
  const chooseMergeFiles = async () => {
    const selected = await open({ multiple: true, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (Array.isArray(selected)) await addMergePaths(selected);
    else if (typeof selected === "string") await addMergePaths([selected]);
  };
  const previewMergeFile = async (filePath: string) => {
    try {
      if (mergePreview) await mergePreview.destroy();
      const preview = await pdfjs.getDocument({ url: convertFileSrc(filePath) }).promise;
      setMergePreview(preview); setMergePreviewPath(filePath);
    } catch (error) { setMergeError(String(error)); }
  };
  const chooseInsertSource = async () => {
    const selected = await open({ multiple: false, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (typeof selected !== "string") return;
    try {
      const meta = await invoke<Info>("inspect_pdf", { path: selected });
      const preview = await pdfjs.getDocument({ url: convertFileSrc(selected) }).promise;
      if (insertPreview) await insertPreview.destroy();
      setInsertPath(selected); setInsertInfo(meta); setInsertPreview(preview); setInsertSpec(`1-${meta.page_count}`);
    } catch (error) { setStatus(String(error)); }
  };
  const openOrganizer = async () => {
    if (!doc) return;
    const plan: PagePlanItem[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const sourcePage = await doc.getPage(number);
      plan.push({ source_page: number, rotation_degrees: sourcePage.rotate % 360 });
    }
    setPagePlan(plan); setOrganizeSelected(new Set()); setMoveTarget("1"); setOrganizeOpen(true); setPageMenuOpen(false);
  };
  const moveSelectedPages = (to: "start" | "end" | number) => {
    if (!organizeSelected.size) return;
    const selectedIndexes = [...organizeSelected].sort((a, b) => a - b);
    const selected = selectedIndexes.map(index => pagePlan[index]);
    const remainder = pagePlan.filter((_, index) => !organizeSelected.has(index));
    const insertion = to === "start" ? 0 : to === "end" ? remainder.length : Math.max(0, Math.min(remainder.length, to - 1));
    remainder.splice(insertion, 0, ...selected);
    setPagePlan(remainder); setOrganizeSelected(new Set());
  };
  const shiftDraggedPage = (from: number, to: number, after = false) => {
    if (from === to || from < 0 || to < 0 || from >= pagePlan.length || to >= pagePlan.length) return;
    const next = [...pagePlan]; const [item] = next.splice(from, 1);
    const targetAfterRemoval = from < to ? to - 1 : to;
    next.splice(targetAfterRemoval + (after ? 1 : 0), 0, item);
    setPagePlan(next);
  };
  const findOrganizerDropTarget = (x: number, y: number) => {
    const card = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-page-index]");
    if (!card) return undefined;
    const bounds = card.getBoundingClientRect();
    return { index: Number(card.dataset.pageIndex), after: x >= bounds.left + bounds.width / 2 };
  };
  const startOrganizerPointerDrag = (event: React.PointerEvent<HTMLDivElement>, index: number) => {
    if (event.button !== 0) return;
    pointerDragRef.current = { pointerId: event.pointerId, from: index, startX: event.clientX, startY: event.clientY, active: false };
  };
  const moveOrganizerPointerDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.active && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;
    if (!drag.active) {
      drag.active = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    const target = findOrganizerDropTarget(event.clientX, event.clientY);
    if (target && Number.isInteger(target.index)) { setDropIndex(target.index); setDropAfter(target.after); }
  };
  const finishOrganizerPointerDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.active) {
      event.preventDefault();
      const target = findOrganizerDropTarget(event.clientX, event.clientY);
      if (target && Number.isInteger(target.index)) shiftDraggedPage(drag.from, target.index, target.after);
      setOrganizeSelected(new Set());
    }
    pointerDragRef.current = undefined;
    setDropIndex(undefined); setDropAfter(false);
    if (organizerGridRef.current?.hasPointerCapture(event.pointerId)) organizerGridRef.current.releasePointerCapture(event.pointerId);
  };
  const cancelOrganizerPointerDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pointerDragRef.current?.pointerId !== event.pointerId) return;
    pointerDragRef.current = undefined; setDropIndex(undefined); setDropAfter(false);
  };
  const duplicateSelectedPages = () => {
    const next: PagePlanItem[] = [];
    pagePlan.forEach((item, index) => { next.push(item); if (organizeSelected.has(index)) next.push({ ...item }); });
    setPagePlan(next); setOrganizeSelected(new Set());
  };
  const deleteSelectedPages = () => {
    if (organizeSelected.size === 0) return;
    if (organizeSelected.size >= pagePlan.length) { setStatus(pt.noSelection); return; }
    setPagePlan(pagePlan.filter((_, index) => !organizeSelected.has(index))); setOrganizeSelected(new Set());
  };
  const rotateSelectedPages = (degrees: number) => setPagePlan(current => current.map((item, index) => organizeSelected.has(index) ? { ...item, rotation_degrees: (item.rotation_degrees + degrees + 360) % 360 } : item));
  const reverseSelectedPages = () => {
    const indexes = [...organizeSelected].sort((a, b) => a - b);
    if (indexes.length < 2) return;
    const next = [...pagePlan]; const values = indexes.map(index => pagePlan[index]).reverse();
    indexes.forEach((index, i) => { next[index] = values[i]; }); setPagePlan(next);
  };
  const extractCurrentSelection = async (selectedPages: number[]) => {
    if (!path || !selectedPages.length) { setStatus(pt.noSelection); return; }
    const outputPath = await save({ defaultPath: "extracted-pages.pdf", filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (!outputPath) return;
    try {
      const count = await invoke<number>("extract_pages", { path, outputPath, selected: selectedPages });
      setStatus(`${pt.extract}: ${count}`);
    } catch (error) { setStatus(String(error)); }
  };
  const insertSelectedPages = async () => {
    if (!path || !insertPath || !insertInfo) return;
    try {
      const selected = await invoke<number[]>("parse_print_pages", { specification: insertSpec, pageCount: insertInfo.page_count });
      const insertAfter = insertPosition === "start" ? 0 : insertPosition === "end" ? (info?.page_count ?? 1) : insertPosition === "before" ? Math.max(0, page - 1) : page;
      setInsertOpen(false);
      await mutate("insert_pages_from_pdf", { sourcePath: insertPath, pageSpec: insertSpec, insertAfter });
      setInsertPath(""); setInsertInfo(undefined); setInsertPreview(undefined);
      setStatus(`${pt.insertNow}: ${selected.length}`);
    } catch (error) { setStatus(String(error)); }
  };
  const mergeFiles = async () => {
    if (!mergeRows.length) { setMergeError(pt.addFiles); return; }
    const outputPath = await save({ defaultPath: "merged.pdf", filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (!outputPath) return;
    setMergeBusy(true); setMergeError("");
    try {
      const count = await invoke<number>("merge_pdfs", { sources: mergeRows.map(({ path: filePath, page_spec }) => ({ path: filePath, page_spec })), outputPath });
      setMergeOpen(false); setStatus(`${pt.merge}: ${count}`);
      await openPdf(outputPath);
    } catch (error) { setMergeError(String(error)); }
    finally { setMergeBusy(false); }
  };
  const applyOrganizer = async () => {
    if (!path) return;
    setOrganizeOpen(false);
    await mutate("apply_page_plan", { plan: pagePlan });
  };
  const contextAction = async (action: string, targetPage: number) => {
    setContextMenu(undefined);
    if (action === "delete") { await mutate("delete_page", { page: targetPage }); return; }
    if (action === "rotateLeft") { await mutate("rotate_page", { page: targetPage, degrees: 270 }); return; }
    if (action === "rotateRight") { await mutate("rotate_page", { page: targetPage, degrees: 90 }); return; }
    if (!doc) return;
    const plan: PagePlanItem[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const sourcePage = await doc.getPage(number); plan.push({ source_page: number, rotation_degrees: sourcePage.rotate % 360 });
    }
    const index = targetPage - 1; const [item] = plan.splice(index, 1);
    if (action === "duplicate") plan.splice(index + 1, 0, { ...item });
    if (action === "top") plan.unshift(item);
    if (action === "end") plan.push(item);
    if (action === "extract") { await extractCurrentSelection([targetPage]); return; }
    await mutate("apply_page_plan", { plan });
  };
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void getCurrentWindow().onDragDropEvent(event => {
      if (event.payload.type !== "drop") return;
      const dropped = event.payload.paths.filter(filePath => filePath.toLowerCase().endsWith(".pdf"));
      if (mergeOpen) void addMergePaths(dropped);
      else if (insertOpen && dropped[0]) void (async () => {
        const filePath = dropped[0]; const meta = await invoke<Info>("inspect_pdf", { path: filePath });
        const preview = await pdfjs.getDocument({ url: convertFileSrc(filePath) }).promise;
        setInsertPath(filePath); setInsertInfo(meta); setInsertPreview(preview); setInsertSpec(`1-${meta.page_count}`);
      })().catch(error => setStatus(String(error)));
      else if (dropped[0]) void openPdf(dropped[0]);
    }).then(handler => { unlisten = handler; });
    return () => unlisten?.();
  }, [mergeOpen, insertOpen, path, isDirty, language]);
  const onDrop = (event: React.DragEvent) => { event.preventDefault(); const f = event.dataTransfer.files[0]; if (f) void openPdf((f as File & { path?: string }).path); };
  return <main onDragOver={e => e.preventDefault()} onDrop={onDrop}>
    <header><div className="brand"><span className="mark">P</span> PDF Editor</div><nav><button onClick={() => void openPdf()}>{t.open}</button><div className="pagesMenuHost"><button onClick={() => setPageMenuOpen(value => !value)}>{pt.pagesMenu} ▾</button>{pageMenuOpen && <div className="pagesDropdown"><button onClick={() => { setPageMenuOpen(false); setMergeOpen(true); setMergeRows([]); setMergeError(""); }}>{pt.merge}</button><button disabled={!path} onClick={() => { setPageMenuOpen(false); setInsertOpen(true); void chooseInsertSource(); }}>{pt.addPages}</button><button disabled={!doc} onClick={() => void openOrganizer()}>{pt.organize}</button><button disabled={!path} onClick={() => { setPageMenuOpen(false); void extractCurrentSelection([page]); }}>{pt.extract} ({page})</button><button disabled={!doc} onClick={() => void contextAction("duplicate", page)}>{pt.duplicate} ({page})</button><button disabled={!doc} onClick={() => void openOrganizer()}>{pt.deleteSelected}</button></div>}</div><button disabled={!path || busy} onClick={() => void mutate("rotate_page", { page, degrees: 90 })}>{t.rotate}</button><button disabled={!path || busy || (info?.page_count ?? 0) < 2} onClick={() => void mutate("delete_page", { page })}>{t.delete}</button><button disabled={!canUndo || busy} onClick={() => void travelHistory("undo")}>{t.undo}</button><button disabled={!canRedo || busy} onClick={() => void travelHistory("redo")}>{t.redo}</button><button disabled={!path || busy || documentSaveBusy || documentCloseBusy} onClick={() => void saveCurrentDocument().catch(() => undefined)}>{t.save}</button><button disabled={!path || busy || documentCloseBusy} onClick={() => void openPrintDialog()}>{t.print}</button><button disabled={busy || documentCloseBusy} onClick={() => void scan()}>{t.scan}</button><button disabled={!path || busy || documentSaveBusy || documentCloseBusy} onClick={() => void closeCurrentDocument()}>{t.closeDocument}</button><button disabled={updaterBusy} title={language === "ru" ? "Проверить обновления" : language === "uz" ? "Yangilanishlarni tekshirish" : "Check for updates"} onClick={() => { if (updateCandidateRef.current && updaterState === "downloaded") setUpdaterOpen(true); else void checkUpdates(true); }}>{language === "ru" ? "Обновления" : language === "uz" ? "Yangilash" : "Updates"}</button></nav><label className="languageLabel">{t.language}<select className="language" value={language} onChange={event => { const next = event.target.value as Language; setLanguage(next); localStorage.setItem("language", next); }}><option value="en">English</option><option value="ru">Русский</option><option value="uz">O‘zbekcha</option></select></label><span className="status">{busy ? "…" : status}</span></header>
    <section className="toolbar"><button disabled={!doc || page <= 1} onClick={() => setPage(p => p - 1)}>‹</button><input className="pageInput" type="number" min="1" max={info?.page_count ?? 1} value={page} onChange={e => setPage(Math.min(info?.page_count ?? 1, Math.max(1, Number(e.target.value))))}/><span>/ {info?.page_count ?? 0}</span><button disabled={!doc || page >= (info?.page_count ?? 1)} onClick={() => setPage(p => p + 1)}>›</button><span className="spacer"/><button onClick={() => setZoom(z => Math.max(.25, z - .1))}>−</button><span>{Math.round(zoom * 100)}%</span><button onClick={() => setZoom(z => Math.min(3, z + .1))}>+</button><input className="search" placeholder={t.search} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => e.key === "Enter" && void search()}/><button onClick={() => void search()}>{t.find}</button></section>
    <div className="workspace"><aside><div className="sideTitle">{t.pages}</div>{doc && Array.from({ length: doc.numPages }, (_, i) => <PageThumbnail doc={doc} number={i + 1} active={page === i + 1} key={`${path}-${i + 1}`} onClick={() => setPage(i + 1)} onContextMenu={event => { event.preventDefault(); setContextMenu({ x: event.clientX, y: event.clientY, page: i + 1 }); }}/>)}</aside><article className="viewer">{doc ? <canvas ref={canvasRef}/> : <div className="welcome"><div className="welcomeIcon">PDF</div><h1>{t.openTitle}</h1><p>{t.intro}</p><button className="primary" onClick={() => void openPdf()}>{t.choose}</button></div>}</article><aside className="properties"><div className="sideTitle">{t.document}</div><p>{path?.split(/[\\/]/).pop() ?? t.noDocument}</p>{info && <p>{(info.file_size / 1024 / 1024).toFixed(2)} MB<br/>{info.page_count} {t.page}</p>}<div className="hint">{t.hint}</div></aside></div>
    <footer><span>{path ? t.local : t.ready}</span><span className="spacer"/><span>{Math.round(zoom * 100)}%</span></footer>
    {contextMenu && <div className="contextBackdrop" onClick={() => setContextMenu(undefined)}><div className="pageContextMenu" style={{ left: contextMenu.x, top: contextMenu.y }} onClick={event => event.stopPropagation()}><div className="contextTitle">{pt.context} · {contextMenu.page}</div><button onClick={() => { setContextMenu(undefined); setInsertPosition("after"); setInsertOpen(true); void chooseInsertSource(); }}>{pt.addPages}</button><button onClick={() => void contextAction("duplicate", contextMenu.page)}>{pt.duplicate}</button><button onClick={() => void contextAction("delete", contextMenu.page)}>{pt.remove}</button><button onClick={() => void contextAction("rotateLeft", contextMenu.page)}>{pt.rotateLeft}</button><button onClick={() => void contextAction("rotateRight", contextMenu.page)}>{pt.rotateRight}</button><button onClick={() => void contextAction("top", contextMenu.page)}>{pt.moveTop}</button><button onClick={() => void contextAction("end", contextMenu.page)}>{pt.moveEnd}</button><button onClick={() => void contextAction("extract", contextMenu.page)}>{pt.extract}</button></div></div>}
    {mergeOpen && <div className="modalBackdrop pagesBackdrop"><section className="pagesDialog" role="dialog" aria-modal="true"><div className="pagesDialogHeader"><div><h2>{pt.mergeTitle}</h2><span>{pt.dropHint}</span></div><button onClick={() => { setMergeOpen(false); setMergeError(""); }}>{pt.close}</button></div><div className="pagesDialogBody mergeBody"><section className="mergeList"><div className="mergeActions"><button onClick={() => void chooseMergeFiles()}>{pt.addFiles}</button><span>{mergeRows.length} PDF</span></div>{mergeRows.map((row, index) => <div className="mergeRow" key={row.path}><div className="mergeFileTitle"><strong>{row.path.split(/[\\/]/).pop()}</strong><span>{row.page_count} {t.page}</span></div><label>{pt.pageRange}<input value={row.page_spec} onChange={event => setMergeRows(current => current.map((item, i) => i === index ? { ...item, page_spec: event.target.value } : item))}/></label><div className="mergeRowActions"><button disabled={index === 0} onClick={() => setMergeRows(current => { const next = [...current]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })}>{pt.up}</button><button disabled={index === mergeRows.length - 1} onClick={() => setMergeRows(current => { const next = [...current]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; return next; })}>{pt.down}</button><button onClick={() => setMergeRows(current => current.filter((_, i) => i !== index))}>{pt.remove}</button><button onClick={() => void previewMergeFile(row.path)}>{pt.preview}</button></div></div>)}{!mergeRows.length && <div className="emptyDrop" onClick={() => void chooseMergeFiles()}>{pt.dropHint}<br/><button>{pt.addFiles}</button></div>}</section><section className="pagePreviewPane"><h3>{mergePreviewPath ? mergePreviewPath.split(/[\\/]/).pop() : pt.preview}</h3>{mergePreview ? <div className="previewThumbGrid">{Array.from({ length: mergePreview.numPages }, (_, index) => <PageThumbnail key={`${mergePreviewPath}-${index + 1}`} doc={mergePreview} number={index + 1} active={false} onClick={() => {}}/>)}</div> : <div className="previewEmpty">{pt.preview}</div>}</section></div>{mergeError && <div className="pagesError">{mergeError}</div>}<div className="pagesDialogFooter"><button disabled={mergeBusy} onClick={() => setMergeOpen(false)}>{pt.cancel}</button><button className="primary" disabled={mergeBusy || !mergeRows.length} onClick={() => void mergeFiles()}>{mergeBusy ? "…" : pt.mergeNow}</button></div></section></div>}
    {insertOpen && <div className="modalBackdrop pagesBackdrop"><section className="pagesDialog insertDialog" role="dialog" aria-modal="true"><div className="pagesDialogHeader"><div><h2>{pt.insertTitle}</h2><span>{path?.split(/[\\/]/).pop()}</span></div><button onClick={() => setInsertOpen(false)}>{pt.close}</button></div><div className="insertSettings"><button onClick={() => void chooseInsertSource()}>{pt.addFiles}</button><span className="insertFileName">{insertPath ? `${insertPath.split(/[\\/]/).pop()} · ${insertInfo?.page_count} ${t.page}` : pt.dropHint}</span><label>{pt.pageRange}<input value={insertSpec} onChange={event => setInsertSpec(event.target.value)} placeholder="1, 3, 5-8"/></label><label>{pt.insertAt}<select value={insertPosition} onChange={event => setInsertPosition(event.target.value as typeof insertPosition)}><option value="start">{pt.atStart}</option><option value="end">{pt.atEnd}</option><option value="before">{pt.beforeCurrent} ({page})</option><option value="after">{pt.afterCurrent} ({page})</option></select></label></div><div className="pagePreviewPane insertPreview"><h3>{pt.preview}</h3>{insertPreview ? <div className="previewThumbGrid">{Array.from({ length: insertPreview.numPages }, (_, index) => <PageThumbnail key={`${insertPath}-${index + 1}`} doc={insertPreview} number={index + 1} active={false} onClick={() => setInsertSpec(String(index + 1))}/>)}</div> : <div className="previewEmpty">{pt.dropHint}</div>}</div><div className="pagesDialogFooter"><button onClick={() => setInsertOpen(false)}>{pt.cancel}</button><button className="primary" disabled={!insertPath || busy} onClick={() => void insertSelectedPages()}>{pt.insertNow}</button></div></section></div>}
    {organizeOpen && doc && <div className="modalBackdrop pagesBackdrop"><section className="pagesDialog organizerDialog" role="dialog" aria-modal="true"><div className="pagesDialogHeader"><div><h2>{pt.organizeTitle}</h2><span>{pt.selected}: {organizeSelected.size} · {pt.dragHint}</span></div><button onClick={() => setOrganizeOpen(false)}>{pt.close}</button></div><div className="organizerToolbar"><button onClick={() => setOrganizeSelected(new Set(pagePlan.map((_, index) => index)))}>{pt.selectAll}</button><button onClick={() => setOrganizeSelected(new Set())}>{pt.clearSelection}</button><button disabled={!organizeSelected.size} onClick={() => moveSelectedPages("start")}>{pt.moveTop}</button><button disabled={!organizeSelected.size} onClick={() => moveSelectedPages("end")}>{pt.moveEnd}</button><label>{pt.moveTo}<input type="number" min="1" max={pagePlan.length} value={moveTarget} onChange={event => setMoveTarget(event.target.value)}/></label><button disabled={!organizeSelected.size} onClick={() => moveSelectedPages(Number(moveTarget) || 1)}>{pt.move}</button><button disabled={organizeSelected.size < 2} onClick={reverseSelectedPages}>{pt.reverse}</button><button disabled={!organizeSelected.size} onClick={() => rotateSelectedPages(270)}>{pt.rotateLeft}</button><button disabled={!organizeSelected.size} onClick={() => rotateSelectedPages(90)}>{pt.rotateRight}</button><button disabled={!organizeSelected.size} onClick={duplicateSelectedPages}>{pt.duplicate}</button><button disabled={!organizeSelected.size || organizeSelected.size >= pagePlan.length} onClick={deleteSelectedPages}>{pt.deleteSelected}</button><button disabled={!organizeSelected.size} onClick={() => void extractCurrentSelection([...organizeSelected].sort((a, b) => a - b).map(index => pagePlan[index].source_page))}>{pt.extractNow}</button></div><div className="organizerGrid" ref={organizerGridRef} onPointerMove={moveOrganizerPointerDrag} onPointerUp={finishOrganizerPointerDrag} onPointerCancel={cancelOrganizerPointerDrag}>{pagePlan.map((item, index) => <div key={`${item.source_page}-${index}`} data-page-index={index} className={`organizerCard ${organizeSelected.has(index) ? "chosen" : ""} ${dropIndex === index ? "dropTarget" : ""} ${dropIndex === index && dropAfter ? "dropAfter" : ""}`} onPointerDown={event => startOrganizerPointerDrag(event, index)}><PageThumbnail doc={doc} number={item.source_page} labelNumber={index + 1} rotation={item.rotation_degrees} active={false} selected={organizeSelected.has(index)} onClick={event => setOrganizeSelected(current => { const next = new Set(current); if (event.ctrlKey || event.metaKey) { if (next.has(index)) next.delete(index); else next.add(index); } else { next.clear(); next.add(index); } return next; })}/></div>)}</div><div className="pagesDialogFooter"><button onClick={() => setOrganizeOpen(false)}>{pt.cancel}</button><button className="primary" disabled={!pagePlan.length || busy} onClick={() => void applyOrganizer()}>{pt.apply}</button></div></section></div>}
    {printOpen && doc && <div className="modalBackdrop printBackdrop"><section className="printDialog" role="dialog" aria-modal="true" aria-label={t.printTitle}>
      <div className="printHeader"><h2>{t.printTitle}</h2><span>{path?.split(/[\\/]/).pop()}</span></div>
      <div className="printBody">
        <fieldset className="printSettings" disabled={printBusy}>
          <label>{t.printer}<select value={selectedPrinter} onChange={event => setSelectedPrinter(event.target.value)}>{printers.map(printer => <option key={printer.name} value={printer.name}>{printer.name}{printer.is_default ? " (default)" : ""}</option>)}</select></label>
          <div className="printerStatus"><span>{t.printerStatus}:</span> {printers.find(printer => printer.name === selectedPrinter)?.status ?? t.noPrinters}</div>
          <div className="settingsButtons"><button onClick={() => void refreshPrinterList()}>{t.refresh}</button><button disabled={!selectedPrinter} onClick={() => void openPrinterSettings()}>{t.driverSettings}</button></div>
          <label>{t.pageRange}<select value={rangeMode} onChange={event => setRangeMode(event.target.value as PrintRangeMode)}><option value="all">{t.allPages} ({doc.numPages})</option><option value="current">{t.currentPage} ({page})</option><option value="custom">{t.customRange}</option></select></label>
          {rangeMode === "custom" && <label className="rangeInput">{t.customRange}<input value={rangeText} onChange={event => setRangeText(event.target.value)} placeholder="1, 3, 5-12"/></label>}
          <div className="printFieldRow"><label>{t.copies}<input type="number" min="1" max="99" value={copies} onChange={event => setCopies(Math.max(1, Math.min(99, Number(event.target.value) || 1)))}/></label><label>{t.orientation}<select value={orientation} onChange={event => setOrientation(event.target.value as "portrait" | "landscape")}><option value="portrait">{t.portrait}</option><option value="landscape">{t.landscape}</option></select></label></div>
          <label>{t.paperSize}<select value={paper} onChange={event => setPaper(event.target.value)}><option value="a4">A4</option><option value="a3">A3</option><option value="a5">A5</option><option value="letter">Letter</option><option value="legal">Legal</option><option value="custom">{t.customPaper}</option></select></label>
          {paper === "custom" && <div className="printFieldRow"><label>Width (mm)<input type="number" min="50" max="3276" value={customWidth} onChange={event => setCustomWidth(Number(event.target.value) || 50)}/></label><label>Height (mm)<input type="number" min="50" max="3276" value={customHeight} onChange={event => setCustomHeight(Number(event.target.value) || 50)}/></label></div>}
          <label>{t.color}<select value={color ? "color" : "mono"} onChange={event => setColor(event.target.value === "color")}><option value="color">{t.color}</option><option value="mono">{t.grayscale}</option></select></label>
          <label className="checkOption"><input type="checkbox" checked={autoRotate} onChange={event => setAutoRotate(event.target.checked)}/>{t.autoRotate}</label>
          <label className="checkOption"><input type="checkbox" checked={fitToPage} onChange={event => setFitToPage(event.target.checked)}/>{fitToPage ? t.fitPage : t.actualSize}</label>
          <label className="checkOption"><input type="checkbox" checked={collate} onChange={event => setCollate(event.target.checked)}/>{t.collate}</label>
          <label className="checkOption"><input type="checkbox" checked={reverseOrder} onChange={event => setReverseOrder(event.target.checked)}/>{t.reverse}</label>
          <label className="checkOption"><input type="checkbox" checked={printAnnotations} onChange={event => setPrintAnnotations(event.target.checked)}/>{t.annotations}</label>
        </fieldset>
        <section className="previewPane">
          <div className="previewToolbar"><strong>{t.preview}</strong><button disabled={previewPage <= 1 || printBusy} onClick={() => setPreviewPage(value => value - 1)}>‹</button><span>{previewPage} / {doc.numPages}</span><button disabled={previewPage >= doc.numPages || printBusy} onClick={() => setPreviewPage(value => value + 1)}>›</button><span className="spacer"/><button onClick={() => setPreviewZoom(value => Math.max(.65, value - .1))}>−</button><span>{Math.round(previewZoom * 100)}%</span><button onClick={() => setPreviewZoom(value => Math.min(1.35, value + .1))}>+</button></div>
          {(() => { const size = paperDimensions(paper, customWidth, customHeight, orientation); return <PrintPreview doc={doc} pageNumber={previewPage} paperWidth={size.width} paperHeight={size.height} fitToPage={fitToPage} autoRotate={autoRotate} annotations={printAnnotations} zoom={previewZoom} metrics={printerMetrics} onError={setPrintError}/>; })()}
          {printProgress && <div className="printProgress">{printProgress}</div>}
        </section>
      </div>
      {printError && <div className="printError">{printError}</div>}
      <div className="printFooter"><button onClick={() => { if (!printBusy) { setPrintOpen(false); setPrintError(""); } }} disabled={printBusy}>{t.cancelPrint}</button><button className="primary" onClick={() => void print()} disabled={printBusy || !selectedPrinter}>{printBusy ? (printProgress || "…") : t.printNow}</button></div>
    </section></div>}
    {closePrompt && <div className="modalBackdrop"><section className="closeDialog" role="dialog" aria-modal="true"><h2>{t.closeTitle}</h2><p>{t.closeMessage}</p><div className="dialogActions"><button className="primary" onClick={() => void closeWithChoice("save")} disabled={closeBusy}>{t.closeSave}</button><button onClick={() => void closeWithChoice("discard")} disabled={closeBusy}>{t.closeDiscard}</button><button onClick={() => void closeWithChoice("cancel")} disabled={closeBusy}>{t.closeCancel}</button></div></section></div>}
    {updaterOpen && <UpdateDialog language={language} state={updaterState} currentVersion={updateMetadata?.currentVersion} newVersion={updateMetadata?.version} notes={updateMetadata?.body} releasedAt={updateMetadata?.date} downloadedBytes={downloadedBytes} contentLength={updateContentLength} error={updaterError} installationBlockReason={installationBlockReason} busy={updaterBusy} onDownload={() => void downloadUpdate()} onInstall={() => void installUpdate()} onCheckAgain={() => void checkUpdates(true)} onLater={closeUpdaterDialog}/>}
  </main>;
}
