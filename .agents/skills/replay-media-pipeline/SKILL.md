---
name: replay-media-pipeline
description: Google Drive HTTP Byte-Range proxy, MIME normalization, ffprobe track inspection, live FFmpeg fragmented-MP4 transcoding, and WebVTT subtitle extraction for REPLAY. Use when changing server.ts streaming endpoints or media URL helpers. Do not use for UI-only styling tasks.
---

# REPLAY — Media & Streaming Pipeline

Baseada em `server.ts`, `src/lib/player-utils.ts`, `DabRlin/ffmpeg-skills/SKILL.md` e `evilmartians/agent-skills/skills/web-video/SKILL.md`.

## Arquitetura de streaming em 3 níveis (confirmada)

1. **Nível 1 — Stream direto com HTTP Range (`GET|HEAD /api/drive/stream/:ticket`)**
   - Tickets opacos de curta duração (TTL 20 min com renovação deslizante, limite de 200 entradas em memória) emitidos por `POST /api/drive/stream-ticket`. O token OAuth do Google Drive **nunca** entra em query strings ou URLs.
   - Normalização de `Content-Type` via `resolvePlayableVideoMimeType`: arquivos `.mkv` (`video/x-matroska` ou `application/octet-stream`) são servidos como `video/webm` com `Content-Disposition: inline`, permitindo decodificação nativa no Chromium quando os codecs são compatíveis (H.264 8-bit/VP9/AV1 + AAC/Opus/FLAC) com custo zero de CPU.
   - **Regra crítica Node.js 18+/22+:** para cancelar o `fetch` upstream quando o cliente fecha ou faz seek, escute **`res.on('close', () => { if (!res.writableEnded) ... })`** — **nunca** `req.on('close')`, que dispara imediatamente em requisições GET sem corpo e mata o stream antes do primeiro byte.

2. **Nível 2 — Transcodificação ao vivo via FFmpeg (`GET /api/drive/transcode/:ticket?start=&audio=`)**
   - Acionado automaticamente pelo player quando `<video>` dispara erro de codec no Nível 1 (ex.: H.264 10-bit Hi10P, HEVC/H.265 10-bit, AC3/DTS ou AVI) ou quando o usuário escolhe outra faixa de áudio.
   - Usa `spawn('ffmpeg', args)` (nunca shell/exec) com `-pix_fmt yuv420p`, `libx264 -preset ultrafast -tune zerolatency`, `aac -ac 2` e `-movflags frag_keyframe+empty_moov+default_base_moof -f mp4 pipe:1`.
   - Mantém no máximo 1 processo FFmpeg ativo por `ticket`: ao realizar seek ou trocar áudio, encerra imediatamente o processo anterior e mata o processo em `res.on('close')` para evitar processos zumbis.

3. **Inspeção de mídia e legendas (`GET /api/drive/probe/:ticket` e `GET /api/drive/subtitle/:ticket/:streamIndex`)**
   - `ffprobe -v error -show_entries format=duration:stream=index,codec_type,codec_name,channels:stream_tags=language,title -of json` retorna duração real, lista de faixas de áudio e faixas de legenda embutidas.
   - Legendas baseadas em texto (`subrip`, `ass`, `ssa`, `webvtt`, `mov_text`) são extraídas sob demanda para WebVTT (`-f webvtt pipe:1`) com `Content-Type: text/vtt; charset=utf-8`. Legendas em bitmap (`hdmv_pgs_subtitle`, `dvd_subtitle`) devem ser sinalizadas como não suportadas diretamente em texto no navegador.

4. **Nível 3 — Fallback Drive Cloud (`<iframe>`)**
   - Utilizado apenas se Nível 1 e Nível 2 falharem ou se o usuário optar manualmente pelo player na nuvem.

## Segurança e higiene obrigatórias
- Validar `fileId` com regex estrita (`/^[a-zA-Z0-9_-]{8,128}$/`).
- Rejeitar tokens contendo `\r` ou `\n` antes de passá-los em `-headers` do `ffmpeg`/`ffprobe`.
- Limitar `start` (`0..43200`) e `streamIndex` (inteiro não negativo `0..64`).
- Validar `ffmpeg`/`ffprobe` com `stderr` limitado e timeouts explícitos.
