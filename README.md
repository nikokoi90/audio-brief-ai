# AudioBrief AI

**Русский:** веб-приложение для расшифровки аудио и видео, подготовки краткого резюме, протокола встречи или списка задач и экспорта результата в TXT, Markdown и DOCX.

**English:** a web app for transcribing audio and video, generating concise summaries, meeting minutes or action items, and exporting results as TXT, Markdown or DOCX.

## Возможности

- Загрузка больших аудио и видео файлов: `mp3`, `mp4`, `m4a`, `wav`, `webm`, `mov`, `mkv`, `avi`, `ogg`, `flac`, `aac`, `opus`, `wma`, `amr`, `3gp`.
- Автоматическое извлечение аудио через `ffmpeg-static`.
- Нарезка длинных записей на части, чтобы обходить лимиты API.
- Транскрибация через OpenAI или OpenRouter.
- Саммари: короткая выжимка, официальный протокол или список задач.
- Экспорт в TXT, Markdown и DOCX.
- Простая авторизация и админка для управления пользователями.

## Features

- Upload large audio and video files.
- Normalize media with `ffmpeg-static`.
- Split long recordings into chunks for API-friendly processing.
- Transcribe via OpenAI or OpenRouter.
- Generate summaries, meeting minutes and action items.
- Export to TXT, Markdown and DOCX.
- Built-in login and a small admin panel for user management.

## Быстрый старт

```bash
npm install
cp .env.example .env.local
npm run dev
```

Откройте `http://localhost:3000`.

## Куда вставить ключ OpenRouter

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

## OpenRouter key setup

Create `.env.local` from `.env.example` and add one line:

```bash
OPENROUTER_API_KEY=your-openrouter-api-key-here
```

When `OPENROUTER_API_KEY` is present, the app automatically uses OpenRouter for transcription and summarization.

## OpenAI setup

If you prefer OpenAI directly, use:

```bash
OPENAI_API_KEY=your-openai-api-key-here
TRANSCRIBE_PROVIDER=openai
SUMMARY_PROVIDER=openai
```

## Environment variables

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

# App settings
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
npm run dev      # local development
npm run build    # production build
npm run start    # start production server
```

## Deploy

The project is a Next.js app and can be deployed to Vercel, a VPS, Docker/PM2, or any Node.js hosting that supports Next.js.

For production, set these variables in your hosting dashboard instead of committing `.env.local`:

```bash
OPENROUTER_API_KEY=your-openrouter-api-key-here
AUTH_SECRET=your-long-random-secret
ADMIN_USERNAME=admin
ADMIN_PASSWORD=your-strong-admin-password
```

## Security

- Do not commit `.env`, `.env.local`, API keys, passwords or `data/users.json`.
- The repository contains `.env.example` only.
- User data is stored in `data/users.json` by default and is ignored by Git.
- Replace `AUTH_SECRET` and `ADMIN_PASSWORD` before production use.

## License

MIT
