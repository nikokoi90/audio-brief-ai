# AudioBrief AI

[![CI](https://github.com/nikokoi90/audio-brief-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/nikokoi90/audio-brief-ai/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/Next.js-15-black)
![OpenRouter](https://img.shields.io/badge/OpenRouter-ready-2563eb)
![License](https://img.shields.io/badge/license-MIT-green)

**Русский:** веб-приложение для расшифровки аудио и видео, подготовки краткого резюме, протокола встречи или списка задач и экспорта результата в TXT, Markdown и DOCX.

**English:** a web app for transcribing audio and video, generating concise summaries, meeting minutes or action items, and exporting results as TXT, Markdown or DOCX.

![Main screen](screenshots/main.png)

## Возможности

- Загрузка больших аудио и видео файлов: `mp3`, `mp4`, `m4a`, `wav`, `webm`, `mov`, `mkv`, `avi`, `ogg`, `flac`, `aac`, `opus`, `wma`, `amr`, `3gp`.
- Автоматическое извлечение аудио через `ffmpeg-static`.
- Нарезка длинных записей на части, чтобы обходить лимиты API.
- Транскрибация через OpenAI или OpenRouter.
- Саммари: короткая выжимка, официальный протокол или список задач.
- Экспорт в TXT, Markdown и DOCX.
- Встроенный вход, админка и управление пользователями.

## Features

- Upload large audio and video files.
- Normalize media with `ffmpeg-static`.
- Split long recordings into API-friendly chunks.
- Transcribe via OpenAI or OpenRouter.
- Generate summaries, meeting minutes and action items.
- Export to TXT, Markdown and DOCX.
- Built-in login and a small admin panel for access management.

## Screenshots

| Login | Admin |
|---|---|
| ![Login](screenshots/login.png) | ![Admin](screenshots/admin.png) |

## How It Works

```mermaid
flowchart LR
  A["Audio / video upload"] --> B["ffmpeg normalization"]
  B --> C["MP3 16 kHz mono chunks"]
  C --> D["OpenAI or OpenRouter transcription"]
  D --> E["Summary / protocol / tasks"]
  E --> F["TXT / Markdown / DOCX export"]
```

The server writes temporary media chunks to the OS temp directory, removes them after processing, and stores only access users in `data/users.json` by default.

## Быстрый Старт

```bash
npm install
cp .env.example .env.local
npm run dev
```

Откройте `http://localhost:3000`.

## Куда Вставить Ключ OpenRouter

Откройте файл `.env.local` и вставьте ключ в одну строку:

```bash
OPENROUTER_API_KEY=your-openrouter-api-key-here
```

Если задан `OPENROUTER_API_KEY`, приложение автоматически использует OpenRouter для транскрибации и саммари.

Можно отдельно указать модели:

```bash
OPENROUTER_TRANSCRIBE_MODEL=openai/whisper-1
OPENROUTER_SUMMARY_MODEL=google/gemini-2.5-flash-lite
```

## OpenRouter Key Setup

Create `.env.local` from `.env.example` and add one line:

```bash
OPENROUTER_API_KEY=your-openrouter-api-key-here
```

When `OPENROUTER_API_KEY` is present, the app automatically uses OpenRouter for transcription and summarization.

## OpenAI Setup

If you prefer OpenAI directly, use:

```bash
OPENAI_API_KEY=your-openai-api-key-here
TRANSCRIBE_PROVIDER=openai
SUMMARY_PROVIDER=openai
```

## Environment Variables

```bash
# One-line OpenRouter setup
OPENROUTER_API_KEY=your-openrouter-api-key-here

# Optional OpenRouter model settings
OPENROUTER_TRANSCRIBE_MODEL=openai/whisper-1
OPENROUTER_SUMMARY_MODEL=google/gemini-2.5-flash-lite
OPENROUTER_SITE_URL=http://localhost:3000
OPENROUTER_APP_TITLE=AudioBrief AI

# Optional OpenAI setup
OPENAI_API_KEY=your-openai-api-key-here
OPENAI_TRANSCRIBE_MODEL=gpt-4o-transcribe
OPENAI_SUMMARY_MODEL=gpt-5.2

# Processing
MAX_UPLOAD_MB=500
AUDIO_CHUNK_SECONDS=600
AUDIO_BITRATE=32k
TRANSCRIBE_CONCURRENCY=3
SUMMARY_MAX_TOKENS=6000
TEMP_WORKDIR_MAX_AGE_MINUTES=60

# Auth
AUTH_SECRET=change-this-long-random-string
ADMIN_USERNAME=admin
ADMIN_PASSWORD=change-this-admin-password
USERS_FILE_PATH=./data/users.json
```

## Scripts

```bash
npm run dev        # local development
npm run typecheck  # TypeScript check
npm run build      # production build
npm run start      # start production server
```

## Deploy

### VPS / PM2 Recommended

VPS deployment is the simplest production path because the app uses local file storage for users by default.

```bash
npm ci
npm run build
AUTH_SECRET=your-long-random-secret \
ADMIN_USERNAME=admin \
ADMIN_PASSWORD=your-strong-admin-password \
OPENROUTER_API_KEY=your-openrouter-api-key-here \
npm run start
```

For PM2, use `ecosystem.config.cjs` and set production environment variables outside the repository.

### Vercel / Serverless

The app can build on Vercel, but `data/users.json` is not a durable database on serverless hosting. For a real Vercel production deployment, replace file-based user storage with a persistent database or set `USERS_FILE_PATH` to durable mounted storage if your platform supports it.

## Production Security

- Do not commit `.env`, `.env.local`, API keys, passwords or `data/users.json`.
- `AUTH_SECRET` is required in production.
- `ADMIN_PASSWORD` is required before the first production start.
- The default `admin / admin12345` credentials are development-only.
- Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production.

## Troubleshooting

If `npm install` prints many `TAR_ENTRY_ERROR`, `EBADF`, `EPERM` or `UNKNOWN: unknown error, write` warnings on Windows, move the project out of Google Drive, OneDrive or any synced folder. Use a normal local path such as:

```powershell
git clone https://github.com/nikokoi90/audio-brief-ai.git C:\dev\audio-brief-ai
cd C:\dev\audio-brief-ai
npm ci
```

## Limitations

- Speech recognition can make mistakes; review important transcripts before publishing or sending decisions.
- Very large files need enough server disk space and execution time.
- File-based user storage is convenient for VPS/self-hosting, but a database is better for multi-instance or serverless deployments.

## License

MIT
