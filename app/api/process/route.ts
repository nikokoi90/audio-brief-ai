import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import OpenAI, { toFile } from "openai";
import { NextResponse } from "next/server";
import ffmpegPath from "ffmpeg-static";
import { requireUser } from "../../lib/auth";
import type { OutputMode, SummaryStyle } from "../../lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const execFileAsync = promisify(execFile);
const MB = 1024 * 1024;
const OPENAI_AUDIO_LIMIT_BYTES = 25 * MB;
const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_MB ?? 500) * MB;
const CHUNK_SECONDS = Number(process.env.AUDIO_CHUNK_SECONDS ?? 600);
const AUDIO_BITRATE = process.env.AUDIO_BITRATE ?? "32k";
const TRANSCRIBE_CONCURRENCY = Math.max(1, Math.min(Number(process.env.TRANSCRIBE_CONCURRENCY ?? 3), 6));
const TRANSCRIPT_CHARS_PER_SUMMARY_CHUNK = 50000;
const FFMPEG_BINARY_NAME = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
const OPENROUTER_BASE_URL = process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1";
const OPENROUTER_APP_TITLE = process.env.OPENROUTER_APP_TITLE ?? "AudioBrief AI";
const SUMMARY_MAX_TOKENS = Number(process.env.SUMMARY_MAX_TOKENS ?? 6000);
const TEMP_WORKDIR_PREFIX = "audio-brief-ai-";
const TEMP_WORKDIR_MAX_AGE_MS = Number(process.env.TEMP_WORKDIR_MAX_AGE_MINUTES ?? 60) * 60 * 1000;
const activeWorkDirs = new Set<string>();
const ALLOWED_EXTENSIONS = new Set([
  "3gp",
  "aac",
  "aif",
  "aiff",
  "amr",
  "avi",
  "caf",
  "flac",
  "m4a",
  "m4b",
  "m4v",
  "mkv",
  "mov",
  "mp3",
  "mp4",
  "mpeg",
  "mpga",
  "oga",
  "ogg",
  "opus",
  "wav",
  "webm",
  "wma"
]);

const summaryLabels: Record<SummaryStyle, string> = {
  short: "короткое executive summary на 5-8 пунктов",
  protocol: "офисный протокол встречи: тема, решения, риски, следующие шаги",
  tasks: "список задач: действие, ответственный если назван, срок если назван, контекст"
};

function getExtension(fileName: string) {
  return fileName.split(".").pop()?.toLowerCase() ?? "";
}

function getTranscribeProvider() {
  return process.env.TRANSCRIBE_PROVIDER === "openrouter" ||
    process.env.OPENROUTER_TRANSCRIBE_API_KEY ||
    process.env.OPENROUTER_API_KEY
    ? "openrouter"
    : "openai";
}

function getSummaryProvider() {
  return process.env.SUMMARY_PROVIDER === "openrouter" ||
    process.env.OPENROUTER_SUMMARY_API_KEY ||
    process.env.OPENROUTER_API_KEY
    ? "openrouter"
    : "openai";
}

function getOpenRouterTranscribeKey() {
  return process.env.OPENROUTER_TRANSCRIBE_API_KEY ?? process.env.OPENROUTER_API_KEY ?? "";
}

function getOpenRouterSummaryKey() {
  return process.env.OPENROUTER_SUMMARY_API_KEY ?? process.env.OPENROUTER_API_KEY ?? "";
}

function isUploadedFile(value: FormDataEntryValue | null): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    "arrayBuffer" in value &&
    "name" in value &&
    "size" in value &&
    typeof value.arrayBuffer === "function" &&
    typeof value.name === "string" &&
    typeof value.size === "number"
  );
}

function resolveFfmpegPath() {
  const candidates = [
    process.env.FFMPEG_BIN,
    ffmpegPath,
    path.join(process.cwd(), "node_modules", "ffmpeg-static", FFMPEG_BINARY_NAME),
    "ffmpeg"
  ].filter((value): value is string => Boolean(value));

  return candidates.find((candidate) => candidate === "ffmpeg" || existsSync(candidate)) ?? null;
}

function safeFileName(fileName: string) {
  const extension = getExtension(fileName);
  const baseName = fileName
    .replace(/\.[^/.]+$/, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "_")
    .slice(0, 80);

  return `${baseName || "upload"}.${extension || "bin"}`;
}

function normalizeSummaryStyle(value: FormDataEntryValue | null): SummaryStyle {
  if (value === "protocol" || value === "tasks") {
    return value;
  }

  return "short";
}

function normalizeOutputMode(value: FormDataEntryValue | null): OutputMode {
  return value === "longread" ? "longread" : "summary";
}

function getLanguageName(language: string) {
  const names: Record<string, string> = {
    auto: "автоопределение",
    ru: "русский",
    en: "английский",
    de: "немецкий",
    es: "испанский",
    fr: "французский"
  };

  return names[language] ?? language;
}

function getMeetingTypeInstructions(meetingType: string) {
  const normalized = meetingType.toLowerCase();

  if (normalized.includes("брейншторм")) {
    return [
      "Инструкция по типу записи: это брейншторм.",
      "Главная ценность — идеи, гипотезы, направления мысли и спорные предложения, а не формальные решения.",
      "Кластеризуй идеи по темам, отмечай повторяющиеся мотивы, сырые идеи, сильные идеи, спорные идеи и то, что можно забрать в работу.",
      "Не превращай брейншторм в обычный протокол совещания: если решений не принимали, так и пиши."
    ];
  }

  if (normalized.includes("интервью")) {
    return [
      "Инструкция по типу записи: это интервью.",
      "Отделяй вопросы интервьюера от ответов собеседника, если это различимо по тексту.",
      "Выделяй позицию собеседника, ключевые тезисы, сильные цитаты и факты, которые он сообщает.",
      "Не приписывай фразы конкретным людям, если имя или роль не указаны явно."
    ];
  }

  if (normalized.includes("лекц")) {
    return [
      "Инструкция по типу записи: это лекция.",
      "Делай структурированный конспект: тема, логика объяснения, определения, тезисы, примеры, выводы.",
      "Не ищи поручения и решения там, где их нет: для лекции важнее содержание и структура материала.",
      "Если лектор называет термины или классификации, сохраняй их максимально точно."
    ];
  }

  if (normalized.includes("диктов")) {
    return [
      "Инструкция по типу записи: это диктовка.",
      "Преобразуй речь в связный письменный материал, сохраняя смысл автора.",
      "Не оформляй диктовку как встречу: не добавляй решения, задачи, участников или протокол, если они не звучали.",
      "Если текст похож на черновик документа, помоги увидеть структуру, тезисы и недостающие места."
    ];
  }

  if (normalized.includes("клиент")) {
    return [
      "Инструкция по типу записи: это созвон с клиентом.",
      "Выделяй запрос клиента, боли, обещания команды, договорённости, риски сделки и следующие шаги.",
      "Отдельно помечай, что нужно отправить клиенту, что нужно уточнить внутри команды и какие сроки прозвучали.",
      "Не приписывай клиенту согласие или решение, если оно не прозвучало явно."
    ];
  }

  return [
    "Инструкция по типу записи: это офисная встреча.",
    "Выделяй решения, поручения, владельцев, сроки, риски и открытые вопросы.",
    "Если участники только обсуждали тему и не приняли решение, не называй это решением.",
    "Не приписывай реплики конкретным людям, если имя или роль не указаны явно."
  ];
}

function buildSummaryPrompt(args: {
  transcript: string;
  language: string;
  meetingType: string;
  summaryStyle: SummaryStyle;
  outputMode: OutputMode;
}) {
  const meetingType = args.meetingType || "офисная встреча";
  const meetingTypeInstructions = getMeetingTypeInstructions(meetingType);
  const transcriptLines = [`Транскрипт (${getLanguageName(args.language)}):`, args.transcript];
  const commonRules = [
    `Тип записей: ${meetingType}.`,
    `Язык результата: русский, даже если часть транскрипта на другом языке.`,
    "Не выдумывай имена, сроки, решения, цитаты или цифры. Если в транскрипте чего-то нет, напиши 'не указано'.",
    "Если в записи несколько голосов, различай их только по явным признакам из транскрипта. Имена людей не угадывай.",
    ...meetingTypeInstructions,
    ...transcriptLines
  ];

  if (args.outputMode === "longread") {
    return [
      ...commonRules.slice(0, -2),
      "",
      "На основе всех записей сделай чёткий лонгрид идей для внутреннего использования.",
      "Нужен не пересказ подряд, а связный материал: главная мысль, логика, сильные идеи, противоречия, практические выводы.",
      "Пиши уверенно, но только по фактам из транскрипта. Не добавляй внешнюю политику, лозунги или неуказанные выводы.",
      "Ответ оформи в Markdown с такими заголовками:",
      "## Заголовок",
      "## Главная идея",
      "## Контекст",
      "## Ключевые тезисы",
      "## Идеи для развития",
      "## Что можно сделать",
      "## Риски и спорные места",
      "## Материал для публикации",
      "",
      ...transcriptLines
    ].join("\n");
  }

  const baseInstructions = [
    `Тип записей: ${meetingType}.`,
    `Язык результата: русский, даже если часть транскрипта на другом языке.`,
    `Режим выдачи: ${summaryLabels[args.summaryStyle]}.`,
    "Не выдумывай имена, сроки, решения, цитаты или цифры. Если в транскрипте чего-то нет, напиши 'не указано'.",
    "Если в записи несколько голосов, различай их только по явным признакам из транскрипта. Имена людей не угадывай.",
    "Пиши без воды, общих фраз и пересказа по кругу.",
    ...meetingTypeInstructions
  ];

  if (args.summaryStyle === "protocol") {
    return [
      ...baseInstructions,
      "",
      "Сделай именно протокол встречи, а не краткое саммари и не список задач.",
      "Фиксируй ход обсуждения, решения, спорные места и открытые вопросы. Не превращай каждый тезис в задачу.",
      "Ответ оформи в Markdown строго с такими заголовками:",
      "## Протокол",
      "## Повестка и контекст",
      "## Ход обсуждения",
      "## Зафиксированные решения",
      "## Разногласия и риски",
      "## Открытые вопросы",
      "## Что вынести на следующее обсуждение",
      "",
      ...transcriptLines
    ].join("\n");
  }

  if (args.summaryStyle === "tasks") {
    return [
      ...baseInstructions,
      "",
      "Сделай именно рабочий список задач/action items, а не протокол и не обзорную выжимку.",
      "Вытащи только действия, которые можно кому-то поручить. Если действие не сформулировано явно, сформулируй аккуратно из контекста и пометь недостающие поля как 'не указано'.",
      "Группируй задачи по направлениям. Для каждой задачи используй формат:",
      "- Действие: ...",
      "  Ответственный: ...",
      "  Срок: ...",
      "  Приоритет: высокий/средний/низкий",
      "  Контекст: ...",
      "Ответ оформи в Markdown строго с такими заголовками:",
      "## Задачи к исполнению",
      "## Нужно уточнить перед запуском",
      "## Потенциальные владельцы",
      "## Риски исполнения",
      "",
      ...transcriptLines
    ].join("\n");
  }

  return [
    ...baseInstructions,
    "",
    "Сделай именно короткую управленческую выжимку. Не делай подробный протокол и не расписывай длинный список задач.",
    "Дай только самое важное, чтобы человек понял суть за 1-2 минуты.",
    "Ответ оформи в Markdown строго с такими заголовками:",
    "## Главное за 1 минуту",
    "## Ключевые идеи",
    "## Что решили или зафиксировали",
    "## Риски",
    "## Что дальше",
    "",
    ...transcriptLines
  ].join("\n");
}

function splitText(text: string, maxLength: number) {
  const parts: string[] = [];
  let buffer = "";

  for (const paragraph of text.split(/\n+/)) {
    if ((buffer + "\n" + paragraph).length > maxLength && buffer) {
      parts.push(buffer.trim());
      buffer = "";
    }

    if (paragraph.length > maxLength) {
      const chunks = paragraph.match(new RegExp(`.{1,${maxLength}}`, "gs")) ?? [];
      parts.push(...chunks.map((chunk) => chunk.trim()).filter(Boolean));
      continue;
    }

    buffer += `${buffer ? "\n" : ""}${paragraph}`;
  }

  if (buffer.trim()) {
    parts.push(buffer.trim());
  }

  return parts;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  callback: (item: T, index: number) => Promise<R>
) {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await callback(items[currentIndex], currentIndex);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));

  return results;
}

function buildNormalizedFormat() {
  return `mp3 16 kHz mono ${AUDIO_BITRATE}`;
}

async function cleanupStaleWorkDirs() {
  try {
    const entries = await readdir(tmpdir(), { withFileTypes: true });
    const now = Date.now();

    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory() && entry.name.startsWith(TEMP_WORKDIR_PREFIX))
        .map(async (entry) => {
          const workDir = path.join(tmpdir(), entry.name);
          if (activeWorkDirs.has(workDir)) return;

          const info = await stat(workDir).catch(() => null);
          if (!info || now - info.mtimeMs < TEMP_WORKDIR_MAX_AGE_MS) return;

          await rm(workDir, { force: true, recursive: true });
        })
    );
  } catch {
    // Cleanup must never break a user's transcription request.
  }
}

async function normalizeIntoAudioChunks(file: File) {
  const resolvedFfmpegPath = resolveFfmpegPath();

  if (!resolvedFfmpegPath) {
    throw new Error("ffmpeg не найден. Установите ffmpeg-static или добавьте ffmpeg в окружение.");
  }

  const workDir = path.join(tmpdir(), `${TEMP_WORKDIR_PREFIX}${randomUUID()}`);
  await mkdir(workDir, { recursive: true });

  const inputPath = path.join(workDir, safeFileName(file.name));
  await writeFile(inputPath, Buffer.from(await file.arrayBuffer()));

  const chunkPattern = path.join(workDir, "chunk-%03d.mp3");

  await execFileAsync(
    resolvedFfmpegPath,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      inputPath,
      "-map",
      "0:a:0",
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-b:a",
      AUDIO_BITRATE,
      "-f",
      "segment",
      "-segment_time",
      String(CHUNK_SECONDS),
      "-reset_timestamps",
      "1",
      chunkPattern
    ],
    { timeout: 10 * 60 * 1000, maxBuffer: 8 * MB }
  );

  const chunkPaths = (await readdir(workDir))
    .filter((fileName) => /^chunk-\d+\.mp3$/.test(fileName))
    .sort()
    .map((fileName) => path.join(workDir, fileName));

  if (!chunkPaths.length) {
    throw new Error("Не удалось извлечь аудио из файла. Проверьте, что в записи есть звуковая дорожка.");
  }

  for (const chunkPath of chunkPaths) {
    const chunk = await readFile(chunkPath);

    if (chunk.byteLength > OPENAI_AUDIO_LIMIT_BYTES) {
      throw new Error("Один из аудио-фрагментов превысил 25 MB. Уменьшите AUDIO_CHUNK_SECONDS.");
    }
  }

  return { workDir, chunkPaths };
}

async function transcribeChunk(args: {
  client?: OpenAI;
  chunkPath: string;
  index: number;
  language: string;
}) {
  const chunkBuffer = await readFile(args.chunkPath);

  if (getTranscribeProvider() === "openrouter") {
    const apiKey = getOpenRouterTranscribeKey();

    if (!apiKey) {
      throw new Error("OPENROUTER_API_KEY не задан.");
    }

    const response = await fetch(`${OPENROUTER_BASE_URL}/audio/transcriptions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.OPENROUTER_SITE_URL ?? "http://localhost:3000",
        "X-OpenRouter-Title": OPENROUTER_APP_TITLE
      },
      body: JSON.stringify({
        input_audio: {
          data: chunkBuffer.toString("base64"),
          format: "mp3"
        },
        model: process.env.OPENROUTER_TRANSCRIBE_MODEL ?? "openai/whisper-1",
        ...(args.language && args.language !== "auto" ? { language: args.language } : {})
      })
    });
    const payload = (await response.json().catch(() => null)) as { text?: string; error?: { message?: string } } | null;

    if (!response.ok) {
      throw new Error(payload?.error?.message ?? `OpenRouter transcription error: HTTP ${response.status}`);
    }

    return payload?.text?.trim() ?? "";
  }

  if (!args.client) {
    throw new Error("OPENAI_API_KEY не задан для транскрибации.");
  }

  const upload = await toFile(chunkBuffer, `part-${String(args.index + 1).padStart(3, "0")}.mp3`, {
    type: "audio/mpeg"
  });
  const transcription = await args.client.audio.transcriptions.create({
    file: upload,
    model: process.env.OPENAI_TRANSCRIBE_MODEL ?? "gpt-4o-transcribe",
    ...(args.language && args.language !== "auto" ? { language: args.language } : {}),
    prompt:
      "Это часть длинной офисной встречи, звонка, интервью или рабочей записи. Сохраняй термины, имена продуктов и аббревиатуры как можно точнее."
  });

  return transcription.text?.trim() ?? "";
}

async function generateSummaryText(args: { client?: OpenAI; input: string }) {
  if (getSummaryProvider() === "openrouter") {
    const apiKey = getOpenRouterSummaryKey();

    if (!apiKey) {
      throw new Error("OPENROUTER_API_KEY не задан.");
    }

    const response = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.OPENROUTER_SITE_URL ?? "http://localhost:3000",
        "X-OpenRouter-Title": OPENROUTER_APP_TITLE
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_SUMMARY_MODEL ?? "google/gemini-2.5-flash-lite",
        messages: [{ role: "user", content: args.input }],
        temperature: 0.2,
        max_tokens: SUMMARY_MAX_TOKENS
      })
    });
    const payload = (await response.json().catch(() => null)) as
      | { choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>; error?: { message?: string } }
      | null;

    if (!response.ok) {
      throw new Error(payload?.error?.message ?? `OpenRouter summary error: HTTP ${response.status}`);
    }

    const content = payload?.choices?.[0]?.message?.content;

    if (typeof content === "string") {
      return content.trim();
    }

    if (Array.isArray(content)) {
      return content.map((part) => part.text ?? "").join("").trim();
    }

    return "";
  }

  if (!args.client) {
    throw new Error("OPENAI_API_KEY не задан для саммари.");
  }

  const response = await args.client.responses.create({
    model: process.env.OPENAI_SUMMARY_MODEL ?? "gpt-5.2",
    input: args.input
  });

  return response.output_text?.trim() ?? "";
}

async function summarizeTranscript(args: {
  client?: OpenAI;
  transcript: string;
  language: string;
  meetingType: string;
  summaryStyle: SummaryStyle;
  outputMode: OutputMode;
}) {
  const transcriptChunks = splitText(args.transcript, TRANSCRIPT_CHARS_PER_SUMMARY_CHUNK);

  if (transcriptChunks.length <= 1) {
    return generateSummaryText({
      client: args.client,
      input: buildSummaryPrompt(args)
    });
  }

  const partialSummaries: string[] = [];

  for (const [index, chunk] of transcriptChunks.entries()) {
    const text = await generateSummaryText({
      client: args.client,
      input: [
        `Это часть ${index + 1} из ${transcriptChunks.length} длинной расшифровки.`,
        args.outputMode === "longread"
          ? "Сделай промежуточную выжимку идей на русском: главные мысли, сильные тезисы, практические выводы, противоречия."
          : "Сделай промежуточное саммари на русском: факты, решения, задачи, риски, открытые вопросы.",
        "Пиши чётко и кратко. Не выдумывай данные. Сохрани имена, сроки и цифры только если они есть в тексте.",
        "",
        chunk
      ].join("\n")
    });

    partialSummaries.push(text);
  }

  return generateSummaryText({
    client: args.client,
    input: buildSummaryPrompt({
      ...args,
      transcript: partialSummaries.map((summary, index) => `Часть ${index + 1}\n${summary}`).join("\n\n")
    })
  });
}

export async function POST(request: Request) {
  try {
    await requireUser(request);
  } catch {
    return NextResponse.json({ error: "Нужен вход в систему." }, { status: 401 });
  }

  await cleanupStaleWorkDirs();

  if (getTranscribeProvider() === "openai" && !process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY не задан для транскрибации." },
      { status: 500 }
    );
  }

  if (getSummaryProvider() === "openai" && !process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY не задан для саммари." },
      { status: 500 }
    );
  }

  if (getTranscribeProvider() === "openrouter" && !getOpenRouterTranscribeKey()) {
    return NextResponse.json(
      { error: "OPENROUTER_API_KEY не задан для транскрибации." },
      { status: 500 }
    );
  }

  if (getSummaryProvider() === "openrouter" && !getOpenRouterSummaryKey()) {
    return NextResponse.json(
      { error: "OPENROUTER_API_KEY не задан для саммари." },
      { status: 500 }
    );
  }

  const formData = await request.formData();
  const uploadedFiles = formData
    .getAll("files")
    .filter((value): value is File => isUploadedFile(value) && value.size > 0);
  const legacyFile = formData.get("file");
  const files = uploadedFiles.length
    ? uploadedFiles
    : isUploadedFile(legacyFile) && legacyFile.size > 0
      ? [legacyFile]
      : [];

  if (!files.length) {
    return NextResponse.json({ error: "Загрузите один или несколько аудио/видео файлов." }, { status: 400 });
  }

  const totalSize = files.reduce((sum, file) => sum + file.size, 0);

  if (totalSize > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: `Файлы суммарно больше ${Math.round(MAX_UPLOAD_BYTES / MB)} MB. Увеличьте MAX_UPLOAD_MB или загрузите записи частями.` },
      { status: 400 }
    );
  }

  const invalidFile = files.find((file) => !ALLOWED_EXTENSIONS.has(getExtension(file.name)));

  if (invalidFile) {
    return NextResponse.json(
      { error: `Формат файла ${invalidFile.name} не распознан. Поддерживаются основные аудио и видео форматы: mp3, mp4, m4a, wav, webm, mov, mkv, avi, ogg, flac, aac, opus и другие.` },
      { status: 400 }
    );
  }

  const language = String(formData.get("language") ?? "auto");
  const meetingType = String(formData.get("meetingType") ?? "офисная встреча");
  const summaryStyle = normalizeSummaryStyle(formData.get("summaryStyle"));
  const outputMode = normalizeOutputMode(formData.get("outputMode"));
  const client =
    getTranscribeProvider() === "openai" || getSummaryProvider() === "openai"
      ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
      : undefined;
  const workDirs: string[] = [];

  try {
    const transcriptParts: string[] = [];
    let chunkCount = 0;

    for (const [fileIndex, fileValue] of files.entries()) {
      const normalized = await normalizeIntoAudioChunks(fileValue);
      workDirs.push(normalized.workDir);
      activeWorkDirs.add(normalized.workDir);
      const fileTranscriptParts = await mapWithConcurrency(
        normalized.chunkPaths,
        TRANSCRIBE_CONCURRENCY,
        async (chunkPath, index) => {
          const text = await transcribeChunk({
          client,
          chunkPath,
          index,
          language
        });

          return text ? `[Фрагмент ${index + 1}]\n${text}` : "";
        }
      );

      chunkCount += normalized.chunkPaths.length;
      transcriptParts.push(
        [
          `# Запись ${fileIndex + 1}: ${fileValue.name}`,
          `Размер: ${(fileValue.size / MB).toFixed(1)} MB`,
          "",
          fileTranscriptParts.join("\n\n").trim()
        ].join("\n")
      );
    }

    const transcript = transcriptParts.join("\n\n").trim();

    if (!transcript) {
      return NextResponse.json({ error: "OpenAI вернул пустой транскрипт." }, { status: 502 });
    }

    const summary = await summarizeTranscript({
      client,
      transcript,
      language,
      meetingType,
      summaryStyle,
      outputMode
    });

    return NextResponse.json({
      fileName: files.length === 1 ? files[0].name : `Пакет из ${files.length} записей`,
      uploadedFiles: files.map((file) => file.name),
      transcript,
      summary,
      language,
      meetingType,
      summaryStyle,
      outputMode,
      chunkCount,
      normalizedFormat: buildNormalizedFormat(),
      createdAt: new Date().toISOString()
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Неизвестная ошибка";

    return NextResponse.json({ error: message }, { status: 500 });
  } finally {
    for (const workDir of workDirs) {
      try {
        await rm(workDir, { force: true, recursive: true });
      } finally {
        activeWorkDirs.delete(workDir);
      }
    }
  }
}
