---
name: replay-player-osd
description: Streaming OSD interaction patterns, playback session state, resume behavior, audio/subtitle controls, and keyboard/touch ergonomics for REPLAY's integrated anime player. Use when building or refining AnimeCinemaPlayer, playback preferences, episode navigation, or watch modals. Do not use for non-video library views.
---

# REPLAY — Player & Streaming OSD

Baseada na arquitetura confirmada de `src/components/AnimeCinemaPlayer.tsx`, `src/components/AnimeWatchDriveModal.tsx`, `src/lib/player-utils.ts` e nas referências estudadas (`takaokensei/apple-design-skill/references/hig/playing-video.md`, padrões Apple TV+, Netflix e Crunchyroll).

## Separação de responsabilidades confirmada

| Camada | Arquivos no REPLAY | Responsabilidade |
|---|---|---|
| Lógica pura & formatação | `src/lib/player-utils.ts`, `src/lib/player-prefs.ts` | Timecodes, seek, heurísticas de Skip Intro/Up Next, conversão SRT→WebVTT, preferências persistidas e mapa LRU de retomada. |
| Adaptador de sessão Drive | `src/lib/google-drive.ts` | Emissão de ticket (`requestDriveStreamSession`), probe de duração/faixas (`probeDriveStreamMedia`) e URLs de stream/transcode/legenda. |
| Orquestração de origem | `src/components/AnimeWatchDriveModal.tsx` | Vínculo com pasta/arquivo no Google Drive ou seleção de arquivos locais + fila de episódios. |
| Camada visual OSD & sessão | `src/components/AnimeCinemaPlayer.tsx` | Palco `<video>` em 3 níveis (`direct` → `transcode` → `cloud`), controles, atalhos, menu de configurações e gaveta de episódios. |

## Padrões obrigatórios do OSD

1. **Hierarquia espacial (inspiração Apple TV+ / Netflix / Crunchyroll)**
   - **Topo:** botão voltar, título do anime + modo de reprodução + episódio atual à esquerda; ações contextuais enxutas à direita (*Marcar Ep como assistido*, *Episódios*).
   - **Centro:** transporte claro (`-Xs`, hero *Play/Pause*, `+Xs`) com feedback transitório conciso (ex.: `+10s`, `1.25×`, `Retomado de 12:34`).
   - **Base:** timeline de precisão de ponta a ponta (buffer + barra azul Apple + preview de tempo no hover), seguida por transporte/volume/timecode à esquerda e *Próximo episódio*, *Configurações (Áudio, Legendas, Velocidade, Autoplay, Salto)*, *PiP* e *Tela cheia* à direita.
   - **Aspecto original sempre:** `object-contain` em fundo `#000000`, sem cortar ou distorcer o vídeo.

2. **Retomada automática e preferências persistidas**
   - Seguindo `playing-video.md`: **retome automaticamente** do último ponto salvo sem abrir modal bloqueante perguntando se deseja continuar; ofereça uma ação discreta *Recomeçar* quando houver retomada.
   - Zere o ponto de retomada quando o episódio atingir ≥ 92% de conclusão.
   - Persista volume, mute, velocidade, intervalo de salto (`5s/10s/15s`), autoplay do próximo episódio e preferências de idioma/tamanho de legenda em `localStorage` com chave versionada.

3. **Menu unificado de configurações (padrão Crunchyroll + Apple Glass)**
   - Mostre o valor atualmente selecionado em cada linha (*Autoplay*, *Áudio*, *Legendas*, *Velocidade*, *Salto*, *Modo de stream*).
   - Exiba estados claros quando uma faixa de áudio ou legenda não estiver disponível no arquivo; permita carregar arquivo de legenda externo (`.vtt`/`.srt`).

4. **Política rigorosa de auto-hide e cliques**
   - Exiba o OSD ao mover o mouse, tocar no palco, pausar ou navegar por teclado.
   - Oculte após inatividade apenas durante reprodução ativa; **nunca** oculte enquanto pausado, arrastando o scrubber, com menu/gaveta aberto ou com foco de teclado dentro dos controles.
   - Impeça propagação de clique nos controles (`stopPropagation`) para nunca pausar o vídeo acidentalmente.
   - Marcar um episódio como assistido ou atualizar o progresso na biblioteca **jamais** deve desmontar ou fechar o player aberto.

5. **Atalhos de teclado padrão**
   - `Space` / `K`: reproduzir/pausar
   - `←` / `→` / `J` / `L`: voltar/avançar conforme intervalo configurado
   - `↑` / `↓`: volume ±10%
   - `M`: silenciar
   - `S`: pular abertura (+85s)
   - `C`: alternar legendas (quando houver faixa)
   - `N`: próximo episódio · `E`: gaveta de episódios · `F`: tela cheia
   - `Escape` em camadas: fecha primeiro popover/gaveta aberta; só fecha o player quando nenhum painel secundário estiver aberto.
