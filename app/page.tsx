"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Download,
  FileAudio,
  FileText,
  Files,
  LogOut,
  Loader2,
  Mic2,
  Scissors,
  Sparkles,
  Upload,
  X
} from "lucide-react";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import type { ApiError, OutputMode, ProcessResponse, SummaryStyle } from "./lib/types";

type Tab = "transcript" | "summary";
type ProgressStage = "idle" | "uploading" | "processing";

const languageOptions = [
  { value: "auto", label: "Авто" },
  { value: "ru", label: "Русский" },
  { value: "en", label: "English" },
  { value: "de", label: "Deutsch" },
  { value: "es", label: "Español" },
  { value: "fr", label: "Français" }
];

const meetingTypes = [
  "Офисная встреча",
  "Созвон с клиентом",
  "Интервью",
  "Лекция",
  "Брейншторм",
  "Диктовка"
];

const summaryStyles: Array<{ value: SummaryStyle; label: string; hint: string }> = [
  { value: "short", label: "Коротко", hint: "Главное без лишнего" },
  { value: "protocol", label: "Протокол", hint: "Решения, риски, шаги" },
  { value: "tasks", label: "Задачи", hint: "Action items" }
];

const outputModes: Array<{ value: OutputMode; label: string; hint: string }> = [
  { value: "summary", label: "Саммари", hint: "Чёткая выжимка" },
  { value: "longread", label: "Лонгрид идей", hint: "Одна статья по пакету" }
];

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";

  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);

  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;

  return minutes ? `${minutes}:${String(rest).padStart(2, "0")}` : `0:${String(rest).padStart(2, "0")}`;
}

function createDownload(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function safeBaseName(fileName: string) {
  return fileName.replace(/\.[^/.]+$/, "").replace(/[^\p{L}\p{N}_-]+/gu, "_") || "transcript";
}

function makeMarkdown(result: ProcessResponse) {
  return [
    `# ${result.fileName}`,
    "",
    `Дата: ${new Date(result.createdAt).toLocaleString("ru-RU")}`,
    `Тип: ${result.meetingType}`,
    `Режим: ${result.outputMode === "longread" ? "Лонгрид идей" : "Саммари"}`,
    `Файлы: ${result.uploadedFiles.join(", ")}`,
    `Фрагментов: ${result.chunkCount}`,
    `Нормализация: ${result.normalizedFormat}`,
    "",
    "## Саммари",
    result.summary,
    "",
    "## Транскрипт",
    result.transcript
  ].join("\n");
}

function paragraphLines(text: string) {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function downloadDocx(result: ProcessResponse) {
  const document = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            text: result.fileName,
            heading: HeadingLevel.TITLE
          }),
          new Paragraph({
            children: [
              new TextRun({ text: `Дата: ${new Date(result.createdAt).toLocaleString("ru-RU")}` }),
              new TextRun({ text: `Тип: ${result.meetingType}`, break: 1 }),
              new TextRun({ text: `Режим: ${result.outputMode === "longread" ? "Лонгрид идей" : "Саммари"}`, break: 1 }),
              new TextRun({ text: `Файлы: ${result.uploadedFiles.join(", ")}`, break: 1 }),
              new TextRun({ text: `Фрагментов: ${result.chunkCount}`, break: 1 }),
              new TextRun({ text: `Нормализация: ${result.normalizedFormat}`, break: 1 })
            ]
          }),
          new Paragraph({ text: "Саммари", heading: HeadingLevel.HEADING_1 }),
          ...paragraphLines(result.summary).map((line) => new Paragraph(line)),
          new Paragraph({ text: "Транскрипт", heading: HeadingLevel.HEADING_1 }),
          ...paragraphLines(result.transcript).map((line) => new Paragraph(line))
        ]
      }
    ]
  });
  const blob = await Packer.toBlob(document);

  createDownload(`${safeBaseName(result.fileName)}.docx`, blob);
}

export default function Home() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [language, setLanguage] = useState("auto");
  const [meetingType, setMeetingType] = useState(meetingTypes[0]);
  const [summaryStyle, setSummaryStyle] = useState<SummaryStyle>("short");
  const [outputMode, setOutputMode] = useState<OutputMode>("summary");
  const [activeTab, setActiveTab] = useState<Tab>("summary");
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressStage, setProgressStage] = useState<ProgressStage>("idle");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ProcessResponse | null>(null);

  const canSubmit = files.length > 0 && !isProcessing;
  const totalBytes = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);
  const progressPercent = progressStage === "processing" ? 100 : uploadProgress;
  const progressTitle = progressStage === "processing" ? "Файл принят сервером" : "Загрузка на сервер";
  const progressText =
    progressStage === "processing"
      ? "Идёт конвертация, транскрипция и подготовка саммари. Большие записи могут обрабатываться несколько минут."
      : `${uploadProgress}% · ${formatBytes(uploadedBytes)} из ${formatBytes(totalBytes)}`;
  const selectedStyle = useMemo(
    () => summaryStyles.find((style) => style.value === summaryStyle) ?? summaryStyles[0],
    [summaryStyle]
  );

  useEffect(() => {
    if (!isProcessing || !startedAt) return;

    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isProcessing, startedAt]);

  function resetProgress() {
    setProgressStage("idle");
    setUploadProgress(0);
    setUploadedBytes(0);
    setStartedAt(null);
    setElapsedSeconds(0);
  }

  function chooseFiles(nextFiles?: FileList | File[]) {
    const picked = Array.from(nextFiles ?? []).filter((file) => file.size > 0);
    if (!picked.length) return;

    setFiles(picked);
    setError("");
    setResult(null);
    resetProgress();
  }

  function sendForProcessing(formData: FormData) {
    return new Promise<ProcessResponse>((resolve, reject) => {
      const request = new XMLHttpRequest();

      request.open("POST", "/api/process");

      request.upload.onprogress = (event) => {
        if (!event.lengthComputable) {
          setUploadedBytes(event.loaded);
          return;
        }

        const percent = Math.min(99, Math.round((event.loaded / event.total) * 100));

        setProgressStage("uploading");
        setUploadedBytes(event.loaded);
        setUploadProgress(percent);
      };

      request.upload.onload = () => {
        setUploadedBytes(totalBytes);
        setUploadProgress(100);
        setProgressStage("processing");
      };

      request.onload = () => {
        const text = request.responseText;
        let payload: ProcessResponse | ApiError;

        try {
          payload = text
            ? (JSON.parse(text) as ProcessResponse | ApiError)
            : ({ error: "Сервер вернул пустой ответ. Попробуйте ещё раз или уменьшите пакет." } satisfies ApiError);
        } catch {
          payload = { error: "Сервер вернул не JSON-ответ. Проверьте логи или попробуйте меньший пакет." };
        }

        if (request.status < 200 || request.status >= 300 || "error" in payload) {
          reject(new Error("error" in payload ? payload.error : "Ошибка обработки"));
          return;
        }

        resolve(payload);
      };

      request.onerror = () => reject(new Error("Сеть оборвалась во время загрузки."));
      request.onabort = () => reject(new Error("Загрузка отменена."));
      request.send(formData);
    });
  }

  async function handleSubmit() {
    if (!files.length) {
      setError("Сначала добавьте один или несколько файлов.");
      return;
    }

    setIsProcessing(true);
    setProgressStage("uploading");
    setUploadProgress(0);
    setUploadedBytes(0);
    setStartedAt(Date.now());
    setElapsedSeconds(0);
    setError("");
    setResult(null);

    const formData = new FormData();
    for (const file of files) {
      formData.append("files", file);
    }
    formData.append("language", language);
    formData.append("meetingType", meetingType);
    formData.append("summaryStyle", summaryStyle);
    formData.append("outputMode", outputMode);

    try {
      const payload = await sendForProcessing(formData);
      setResult(payload);
      setActiveTab("summary");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось обработать файл.");
    } finally {
      setIsProcessing(false);
      setProgressStage("idle");
    }
  }

  function downloadText(kind: "txt" | "md") {
    if (!result) return;

    const base = safeBaseName(result.fileName);

    if (kind === "md") {
      createDownload(`${base}.md`, new Blob([makeMarkdown(result)], { type: "text/markdown;charset=utf-8" }));
      return;
    }

    createDownload(
      `${base}.txt`,
      new Blob([`Саммари\n\n${result.summary}\n\nТранскрипт\n\n${result.transcript}`], {
        type: "text/plain;charset=utf-8"
      })
    );
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brandIcon">
            <Mic2 size={19} />
          </span>
          <span>AudioBrief AI</span>
        </div>
        <div className="topbarStatus">
          <span className="statusDot" />
          Серверная обработка аудио и видео
        </div>
        <nav className="topActions" aria-label="Навигация">
          <a className="navLink" href="/admin">
            Админка
          </a>
          <button className="navButton" onClick={logout} type="button">
            <LogOut size={16} />
            Выйти
          </button>
        </nav>
      </header>

      <section className="workspace" aria-label="Рабочая область транскрибации">
        <div className="uploadPane">
          <div>
            <p className="sectionLabel">Новая обработка</p>
            <h1>Транскрипт и саммари для рабочих записей</h1>
            <p className="lede">
              Загрузите одну запись или пакет файлов. Сервис соберёт полную расшифровку по всем материалам и выдаст чёткое саммари или лонгрид идей.
            </p>
          </div>

          <button
            className={`dropzone ${isDragging ? "isDragging" : ""}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              chooseFiles(event.dataTransfer.files);
            }}
            type="button"
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".mp3,.mp4,.mpeg,.mpga,.m4a,.m4b,.m4v,.wav,.webm,.mov,.mkv,.avi,.ogg,.oga,.opus,.flac,.aac,.wma,.amr,.3gp,audio/*,video/*"
              onChange={(event) => chooseFiles(event.target.files ?? undefined)}
              hidden
            />
            <span className="dropIcon">
              {files.length > 1 ? <Files size={30} /> : <Upload size={30} />}
            </span>
            <span className="dropTitle">
              {files.length ? `${files.length} файл(а) выбрано` : "Перетащите записи сюда"}
            </span>
            <span className="dropHint">
              {files.length ? `${formatBytes(totalBytes)} суммарно · нажмите, чтобы заменить` : "mp3, mp4, mov, mkv, wav, ogg, flac, webm"}
            </span>
          </button>

          {files.length ? (
            <div className="fileStack">
              {files.map((file) => (
                <div className="fileRow" key={`${file.name}-${file.size}-${file.lastModified}`}>
                  <FileAudio size={18} />
                  <span>{file.name}</span>
                  <strong>{formatBytes(file.size)}</strong>
                </div>
              ))}
              <button
                className="clearButton"
                onClick={() => {
                  setFiles([]);
                  setResult(null);
                  resetProgress();
                }}
                type="button"
              >
                <X size={16} />
                Очистить пакет
              </button>
            </div>
          ) : null}

          <div className="controlsGrid">
            <label className="field">
              <span>Язык</span>
              <select value={language} onChange={(event) => setLanguage(event.target.value)}>
                {languageOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Тип записи</span>
              <select value={meetingType} onChange={(event) => setMeetingType(event.target.value)}>
                {meetingTypes.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="modeGroup" aria-label="Режим выдачи">
            {outputModes.map((mode) => (
              <button
                className={outputMode === mode.value ? "modeButton active" : "modeButton"}
                key={mode.value}
                onClick={() => setOutputMode(mode.value)}
                type="button"
              >
                <span>{mode.label}</span>
                <small>{mode.hint}</small>
              </button>
            ))}
          </div>

          <div className="styleGroup" aria-label="Стиль саммари">
            {summaryStyles.map((style) => (
              <button
                className={summaryStyle === style.value ? "styleButton active" : "styleButton"}
                key={style.value}
                onClick={() => setSummaryStyle(style.value)}
                type="button"
              >
                <span>{style.label}</span>
                <small>{style.hint}</small>
              </button>
            ))}
          </div>

          <button className="primaryButton" disabled={!canSubmit} onClick={handleSubmit} type="button">
            {isProcessing ? <Loader2 className="spin" size={19} /> : <Sparkles size={19} />}
            {isProcessing ? "Обрабатываю..." : "Расшифровать и сделать саммари"}
          </button>

          {isProcessing ? (
            <div className="progressCard" aria-live="polite">
              <div className="progressHeader">
                <strong>{progressTitle}</strong>
                <span>{formatDuration(elapsedSeconds)}</span>
              </div>
              <div
                className={progressStage === "processing" ? "progressBar processing" : "progressBar"}
                aria-label={progressTitle}
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={progressPercent}
                role="progressbar"
              >
                <span style={{ width: `${progressPercent}%` }} />
              </div>
              <p>{progressText}</p>
            </div>
          ) : null}

          <div className="noteBox">
            <Scissors size={17} />
            <span>Большие файлы автоматически конвертируются в MP3 16 kHz и режутся на фрагменты до отправки в выбранный AI-провайдер.</span>
          </div>

          {error ? <p className="errorText">{error}</p> : null}
        </div>

        <div className="resultPane">
          <div className="resultHeader">
            <div>
              <p className="sectionLabel">Результат</p>
              <h2>{result ? result.fileName : "Ожидаю файл"}</h2>
              {result ? (
                <p className="resultMeta">
                  {result.uploadedFiles.length} файл(а) · {result.chunkCount} фрагм. · {result.normalizedFormat}
                </p>
              ) : null}
            </div>
            <div className={result ? "readyBadge" : "idleBadge"}>
              {result ? <CheckCircle2 size={16} /> : <ClipboardList size={16} />}
              {result ? "Готово" : outputMode === "longread" ? "Лонгрид" : selectedStyle.label}
            </div>
          </div>

          <div className="tabs" role="tablist" aria-label="Результаты">
            <button
              aria-selected={activeTab === "summary"}
              className={activeTab === "summary" ? "tab active" : "tab"}
              onClick={() => setActiveTab("summary")}
              role="tab"
              type="button"
            >
              <Sparkles size={16} />
              {outputMode === "longread" ? "Лонгрид" : "Саммари"}
            </button>
            <button
              aria-selected={activeTab === "transcript"}
              className={activeTab === "transcript" ? "tab active" : "tab"}
              onClick={() => setActiveTab("transcript")}
              role="tab"
              type="button"
            >
              <FileText size={16} />
              Транскрипт
            </button>
          </div>

          <div className="resultBody">
            {isProcessing ? (
              <div className="emptyState">
                <Loader2 className="spin" size={34} />
                <strong>{progressTitle}</strong>
                <span>{progressText}</span>
              </div>
            ) : result ? (
              <pre>{activeTab === "summary" ? result.summary : result.transcript}</pre>
            ) : (
              <div className="emptyState">
                <FileAudio size={34} />
                <strong>Здесь появится расшифровка</strong>
                <span>После обработки можно будет скачать результат в удобном формате.</span>
              </div>
            )}
          </div>

          <div className="exportBar">
            <button disabled={!result} onClick={() => downloadText("txt")} type="button">
              <Download size={16} />
              TXT
            </button>
            <button disabled={!result} onClick={() => downloadText("md")} type="button">
              <Download size={16} />
              Markdown
            </button>
            <button disabled={!result} onClick={() => result && downloadDocx(result)} type="button">
              <Download size={16} />
              DOCX
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
