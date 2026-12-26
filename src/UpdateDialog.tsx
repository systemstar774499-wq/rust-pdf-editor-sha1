import type { Language } from "./types";
import type { InstallationBlockReason } from "./updateProtection";

export type UpdateViewState = "checking" | "current" | "available" | "downloading" | "downloaded" | "error";

type Props = {
  language: Language;
  state: UpdateViewState;
  currentVersion?: string;
  newVersion?: string;
  notes?: string;
  releasedAt?: string;
  downloadedBytes: number;
  contentLength?: number;
  error?: string;
  installationBlockReason?: InstallationBlockReason;
  busy: boolean;
  onDownload: () => void;
  onInstall: () => void;
  onCheckAgain: () => void;
  onLater: () => void;
};

type UpdateTranslations = {
  title: string;
  checking: string;
  current: string;
  available: string;
  installed: string;
  new: string;
  notes: string;
  released: string;
  download: string;
  downloading: string;
  downloaded: string;
  install: string;
  later: string;
  checkAgain: string;
  wait: string;
  errorTitle: string;
  unknownError: string;
  unsaved: string;
  saving: string;
  closing: string;
  transferred: string;
  of: string;
};

const text = {
  en: {
    title: "Software update",
    checking: "Checking for updates…",
    current: "You have the latest version.",
    available: "An update is available.",
    installed: "Current version",
    new: "New version",
    notes: "Release notes",
    released: "Released",
    download: "Download update",
    downloading: "Downloading update…",
    downloaded: "The update is downloaded. Install it and restart the app?",
    install: "Install and restart",
    later: "Later",
    checkAgain: "Check again",
    wait: "Please wait…",
    errorTitle: "Update failed",
    unknownError: "An unknown error occurred.",
    unsaved: "Save or discard document changes before installing the update.",
    saving: "Wait for the current document save to finish before installing the update.",
    closing: "Wait for the document to finish closing before installing the update.",
    transferred: "Downloaded",
    of: "of",
  },
  ru: {
    title: "Обновление программы",
    checking: "Проверка обновлений…",
    current: "У вас установлена последняя версия.",
    available: "Доступно обновление.",
    installed: "Текущая версия",
    new: "Новая версия",
    notes: "Описание изменений",
    released: "Дата выпуска",
    download: "Скачать обновление",
    downloading: "Загрузка обновления…",
    downloaded: "Обновление загружено. Установить его и перезапустить приложение?",
    install: "Установить и перезапустить",
    later: "Позже",
    checkAgain: "Проверить ещё раз",
    wait: "Подождите…",
    errorTitle: "Не удалось обновить программу",
    unknownError: "Произошла неизвестная ошибка.",
    unsaved: "Перед установкой сохраните изменения документа или отмените их.",
    saving: "Дождитесь завершения сохранения документа перед установкой обновления.",
    closing: "Дождитесь завершения закрытия документа перед установкой обновления.",
    transferred: "Загружено",
    of: "из",
  },
  uz: {
    title: "Dastur yangilanishi",
    checking: "Yangilanishlar tekshirilmoqda…",
    current: "Sizda eng so‘nggi versiya o‘rnatilgan.",
    available: "Yangilanish mavjud.",
    installed: "Joriy versiya",
    new: "Yangi versiya",
    notes: "O‘zgarishlar tavsifi",
    released: "Chiqarilgan sana",
    download: "Yangilanishni yuklab olish",
    downloading: "Yangilanish yuklanmoqda…",
    downloaded: "Yangilanish yuklandi. Uni o‘rnatib, dasturni qayta ishga tushirasizmi?",
    install: "O‘rnatish va qayta ishga tushirish",
    later: "Keyinroq",
    checkAgain: "Qayta tekshirish",
    wait: "Kuting…",
    errorTitle: "Yangilash amalga oshmadi",
    unknownError: "Noma’lum xatolik yuz berdi.",
    unsaved: "Yangilashdan oldin hujjatdagi o‘zgarishlarni saqlang yoki bekor qiling.",
    saving: "Yangilashdan oldin hujjat saqlanishi tugashini kuting.",
    closing: "Yangilashdan oldin hujjat yopilishini kuting.",
    transferred: "Yuklandi",
    of: "dan",
  },
} satisfies Record<Language, UpdateTranslations>;

function formatBytes(bytes: number) {
  const safeBytes = Math.max(0, bytes);
  if (safeBytes < 1024) return `${safeBytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = safeBytes / 1024;
  let unit = units[0];
  for (let index = 1; value >= 1024 && index < units.length; index++) {
    value /= 1024;
    unit = units[index];
  }
  return `${value.toFixed(1)} ${unit}`;
}

export function UpdateDialog(props: Props) {
  const t = text[props.language];
  const percent = props.contentLength && props.contentLength > 0
    ? Math.min(100, Math.floor(props.downloadedBytes / props.contentLength * 100))
    : undefined;
  const timestamp = props.releasedAt ? Date.parse(props.releasedAt) : Number.NaN;
  const releaseDate = Number.isFinite(timestamp)
    ? new Intl.DateTimeFormat(props.language === "ru" ? "ru-RU" : props.language === "uz" ? "uz-UZ" : "en-US", { dateStyle: "medium" }).format(timestamp)
    : undefined;

  return <div className="modalBackdrop updateBackdrop"><section className="updateDialog" role="dialog" aria-modal="true" aria-labelledby="update-dialog-title">
    <div className="updateHeader"><h2 id="update-dialog-title">{t.title}</h2>{props.state !== "checking" && props.state !== "downloading" && <button onClick={props.onLater}>{t.later}</button>}</div>
    <div className="updateContent">
      {props.state === "checking" && <div className="updateMessage"><span className="updateSpinner" aria-hidden="true"/>{t.checking}</div>}
      {props.state === "current" && <div className="updateMessage updateSuccess">{t.current}</div>}
      {props.state === "available" && <>
        <p>{t.available}</p>
        <div className="updateVersions"><div><span>{t.installed}</span><strong>{props.currentVersion ?? "—"}</strong></div><div><span>{t.new}</span><strong>{props.newVersion ?? "—"}</strong></div></div>
        {releaseDate && <p className="updateDate">{t.released}: {releaseDate}</p>}
        {props.notes && <section className="updateNotes"><strong>{t.notes}</strong><div>{props.notes}</div></section>}
      </>}
      {props.state === "downloading" && <>
        <p>{t.downloading}</p>
        <progress className="updateProgress" max={100} value={percent}/>
        <div className="updateTransfer">{t.transferred}: {formatBytes(props.downloadedBytes)}{props.contentLength ? ` ${t.of} ${formatBytes(props.contentLength)}` : ""}{percent !== undefined ? ` · ${percent}%` : ""}</div>
      </>}
      {props.state === "downloaded" && <div className="updateMessage">{t.downloaded}</div>}
      {props.state === "error" && <div className="updateError" role="alert"><strong>{t.errorTitle}:</strong> {props.error || t.unknownError}</div>}
      {props.installationBlockReason && <div className="updateBlocked" role="alert">{t[props.installationBlockReason]}</div>}
    </div>
    <div className="updateFooter">
      {props.state === "available" && <button className="primary" disabled={props.busy} onClick={props.onDownload}>{props.busy ? t.wait : t.download}</button>}
      {props.state === "downloaded" && <button className="primary" disabled={props.busy || Boolean(props.installationBlockReason)} onClick={props.onInstall}>{props.busy ? t.wait : t.install}</button>}
      {props.state === "error" && <button className="primary" disabled={props.busy} onClick={props.onCheckAgain}>{props.busy ? t.wait : t.checkAgain}</button>}
      {(props.state === "current" || props.state === "available" || props.state === "downloaded" || props.state === "error") && <button disabled={props.busy} onClick={props.onLater}>{t.later}</button>}
    </div>
  </section></div>;
}
