# `.agents/` — Base de Conhecimento e Skills do REPLAY

Esta pasta reúne orientações operacionais, curtas e verificáveis construídas especificamente para o **REPLAY** (biblioteca pessoal de **Jogos** e **Animes** com shell desktop/mobile via Tauri 2 + web/API via React 19, Vite, Tailwind CSS 4 e Express/TypeScript).

As skills locais destilam somente o que é aplicável à arquitetura confirmada do projeto, preservando a autoridade de `AGENTS.md` na raiz do repositório.

---

## Inventário de skills locais

| Skill | Caminho | Quando consultar |
|---|---|---|
| `replay-apple-design` | `.agents/skills/replay-apple-design/SKILL.md` | Qualquer trabalho visual, layout, tipografia, paleta, Liquid Glass, modos claro/escuro ou auditoria de UI. |
| `replay-player-osd` | `.agents/skills/replay-player-osd/SKILL.md` | Evolução do player integrado de animes (`AnimeCinemaPlayer`), controles, atalhos, auto-hide, retomada, áudio/legendas e menu de configurações. |
| `replay-media-pipeline` | `.agents/skills/replay-media-pipeline/SKILL.md` | Proxy HTTP Range do Google Drive, `ffprobe`, transcodificação ao vivo com `ffmpeg`, extração de legendas WebVTT e normalização de MIME. |
| `replay-accessibility` | `.agents/skills/replay-accessibility/SKILL.md` | Contraste, foco por teclado, áreas de toque, legendas sobre vídeo, `prefers-reduced-motion` e `reduced-transparency`. |
| `replay-frontend-engineering` | `.agents/skills/replay-frontend-engineering/SKILL.md` | Padrões React 19, composição de componentes, separação de lógica pura testável (`node:test`), performance e persistência em `localStorage`. |

---

## Auditoria das skills de origem lidas

Todas as fontes abaixo foram verificadas via GitHub (leitura direta de `SKILL.md` e referências relevantes, sem clonagem no repositório nem execução de scripts externos).

| Prioridade | Repositório | Caminho exato verificado | Status | Classificação | Conceitos aproveitados no REPLAY |
|---|---|---|---|---|---|
| **P0** | `takaokensei/apple-design-skill` | `SKILL.md`, `references/hig/liquid-glass.md`, `references/hig/playing-video.md`, `references/hig/accessibility.md`, `references/hig/motion.md` | Lida integralmente (arquivos listados) | **APLICÁVEL** | Disciplina de camadas (Liquid Glass só em controles/navegação, variante *Clear* sobre vídeo com escurecimento ~35% em cenas claras), orçamento de cor (1–2 ações primárias em azul), retomada automática sem prompt bloqueante, aspecto original sem distorção, atalho `Space`, alvos de toque (44pt mobile / 28pt desktop), `Reduce Motion` / `Reduce Transparency` e evitar auto-dismiss durante navegação assistiva. |
| P1 | `DabRlin/ffmpeg-skills` | `SKILL.md` | Lida integralmente | **APLICÁVEL** | Inspeção via `ffprobe` (duração e faixas), mapeamento de `yuv420p10le`/`yuv444p` → `yuv420p` para navegadores, uso de `spawn` sem shell, verificação de código de saída e leitura do final de `stderr` para diagnóstico. |
| P1 | `bitmovin/skills` | `skills/bitmovin-player-web/SKILL.md` | Lida (top + estrutura) | **CONDICIONAL** | Separação conceitual entre adaptador de mídia, sessão e UI do player. SDK proprietário Bitmovin é **NÃO APLICÁVEL** (REPLAY usa `<video>` HTML5 nativo + proxy Range/FFmpeg). |
| P1 | `video-db/skills` | `skills/video-clips/SKILL.md` | Lida (estrutura + fluxo) | **NÃO APLICÁVEL** | Voltada a ingestão em nuvem e cortes com VideoDB; fora do escopo de biblioteca pessoal com Google Drive e arquivos locais. |
| P2 | `evilmartians/agent-skills` | `skills/web-video/SKILL.md`, `skills/tailwind-best-practices/SKILL.md` | Lida | **CONDICIONAL** | Compatibilidade de codecs em Safari/Chrome (H.264 8-bit como fallback universal). O script `web-video.sh` é voltado a vídeos estáticos de marketing/docs, não streaming dinâmico do Drive. |
| P2 | `vercel-labs/agent-skills` | `skills/react-best-practices/SKILL.md`, `skills/composition-patterns/SKILL.md` | Lida integralmente | **APLICÁVEL** | Esquema versionado e enxuto em `localStorage`, dependências primitivas em `useEffect`, refs para valores transitórios, evitar proliferação de props booleanas e desacoplar estado da apresentação. |
| P2 | `anthropics/skills` | `skills/frontend-design/SKILL.md` | Lida | **APLICÁVEL (parcial)** | Intencionalidade visual sem clichês genéricos de SaaS, tipografia comedida, estrutura visual informativa e movimento com propósito. |

---

## Fatos confirmados no REPLAY vs. Recomendações

### Confirmados no código atual
- **Propósito:** Biblioteca pessoal multi-mídia para **Jogos** e **Animes**, com metadados (Steam, AniList, MyAnimeList/Tenrai), progresso por horas/episódios, notas, importação/exportação e reprodução integrada de animes via Google Drive ou arquivos locais.
- **Stack:** React 19, TypeScript, Vite 8, Tailwind CSS 4, Radix UI, Motion (`motion/react`), Recharts, Express (`server.ts`), PostgreSQL/Drizzle opcional + Firebase Auth/Google Drive OAuth, Tauri 2 (desktop Linux/macOS/Windows e Android).
- **Engine de vídeo atual:** HTML5 `<video>` nativo em `src/components/AnimeCinemaPlayer.tsx` acoplado a um pipeline em 3 níveis no `server.ts`:
  1. `GET|HEAD /api/drive/stream/:ticket` — proxy HTTP Byte-Range com normalização de MIME (`MKV` → `video/webm`).
  2. `GET /api/drive/transcode/:ticket` — transcodificação ao vivo via `/usr/bin/ffmpeg` para MP4 fragmentado (`libx264 yuv420p` + `aac` estéreo) com seek por `?start=<segundos>` e inspeção via `GET /api/drive/probe/:ticket`.
  3. Fallback em `<iframe>` do Google Drive Cloud apenas se os dois níveis nativos falharem.
- **Guardrails de design:** Definidos em `AGENTS.md` (superfícies neutras, azul Apple apenas para ações primárias/foco/seleção, Liquid Glass restrito a controles, suporte a claro/escuro, `reduced-motion` e `reduced-transparency`, QA visual obrigatório).
- **Testes:** `node:test` executados via `npx --yes tsx --test src/lib/*.test.ts`, checagem de tipos via `npm run lint` (`tsc --noEmit`) e build via `npm run build`.

### Recomendações (ainda condicionais / evolutivas)
- **HLS / DASH / Shaka / hls.js / Vidstack:** **Não adotar agora.** O conteúdo atual vem de arquivos diretos (Google Drive ou disco local), não de manifests adaptativos HLS/DASH nem streams com DRM. Adotar apenas se o REPLAY passar a consumir servidores adaptativos (ex.: Jellyfin/Plex HLS).
- **Preview de thumbnail no scrubber (sprite sheets):** Condicional; exige geração assíncrona em background ou índice prévio para não onerar CPU/banda do Google Drive.
- **Skip Intro por metadados reais (ex.: AniSkip):** Hoje o botão *Skip Intro* usa heurística padrão de anime (~85s na janela inicial). Integrar timestamps precisos por MAL ID/episódio é uma evolução recomendada, desde que opcional e com degradação limpa.
- **Navegação TV / D-pad:** Condicional caso o app venha a ter build Android TV/tvOS; no desktop atual priorizar mouse, teclado e atalhos padronizados.

---

## Guia rápido por tipo de tarefa

- **Nova tela, ajuste visual, tokens ou tema:** `AGENTS.md` + `replay-apple-design` + `replay-accessibility`
- **Mudança no player de anime / OSD / legendas / retomada:** `replay-player-osd` + `replay-apple-design` + `replay-accessibility`
- **Proxy do Drive, FFmpeg, codecs ou faixas:** `replay-media-pipeline`
- **Refatoração de estado, hooks, persistência ou testes:** `replay-frontend-engineering`
