# `.agents/` — Skills Oficiais e Base Operacional do REPLAY

Esta pasta reúne as **skills originais completas** puxadas diretamente de seus repositórios oficiais no GitHub (`SKILL.md`, `references/`, `rules/` e guias auxiliares intactos) junto com os overlays específicos do **REPLAY** (`replay-*`), preservando `AGENTS.md` na raiz como guardrail de design do projeto.

---

## Skills originais completas instaladas em `.agents/skills/`

| Skill | Origem (GitHub) | Caminho local | Foco principal |
|---|---|---|---|
| `apple-design-skill` | [takaokensei/apple-design-skill](https://github.com/takaokensei/apple-design-skill) | `.agents/skills/apple-design-skill/SKILL.md` (+ `references/`) | Apple HIG completo, macOS/iOS, Liquid Glass, reprodução de vídeo (`playing-video.md`), motion e acessibilidade. |
| `impeccable` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | `.agents/skills/impeccable/SKILL.md` (+ `reference/`) | Direção de design, auditoria visual, crítica de UI, refinamento tipográfico e acabamento. |
| `frontend-design` | [anthropics/skills](https://github.com/anthropics/skills) | `.agents/skills/frontend-design/SKILL.md` | Estética intencional de produto sem templates genéricos. |
| `react-best-practices` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | `.agents/skills/react-best-practices/SKILL.md` (+ `rules/`) | Engenharia React, performance, renderização, efeitos e estado. |
| `composition-patterns` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | `.agents/skills/composition-patterns/SKILL.md` (+ `rules/`) | Composição limpa de componentes, compound components e desacoplamento. |
| `web-design-guidelines` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | `.agents/skills/web-design-guidelines/SKILL.md` | Auditoria de UX, acessibilidade, foco, semântica e formulários web. |
| `react-view-transitions` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | `.agents/skills/react-view-transitions/SKILL.md` | Transições suaves entre telas e navegação em React. |
| `emil-design-eng` | [emilkowalski/skills](https://github.com/emilkowalski/skills) | `.agents/skills/emil-design-eng/SKILL.md` | Design engineering, polimento tátil e detalhes de interface. |
| `animate` | [emilkowalski/skills](https://github.com/emilkowalski/skills) | `.agents/skills/animate/SKILL.md` | Curvas de easing, springs e timing de micro-interações. |
| `animation-performance` | [emilkowalski/skills](https://github.com/emilkowalski/skills) | `.agents/skills/animation-performance/SKILL.md` | Animações 60/120fps sem layout thrashing. |
| `fix-layout-shift` | [emilkowalski/skills](https://github.com/emilkowalski/skills) | `.agents/skills/fix-layout-shift/SKILL.md` | Eliminação de CLS, flickers e saltos de layout em mídia e listas. |
| `review-animations` | [emilkowalski/skills](https://github.com/emilkowalski/skills) | `.agents/skills/review-animations/SKILL.md` | Revisão técnica de transições existentes. |
| `tailwind-best-practices` | [evilmartians/agent-skills](https://github.com/evilmartians/agent-skills) | `.agents/skills/tailwind-best-practices/SKILL.md` | Boas práticas de Tailwind CSS v4 e tokens semânticos. |
| `web-video` | [evilmartians/agent-skills](https://github.com/evilmartians/agent-skills) | `.agents/skills/web-video/SKILL.md` | Codecs compatíveis entre navegadores e entrega de vídeo na web. |
| `ffmpeg-skills` | [DabRlin/ffmpeg-skills](https://github.com/DabRlin/ffmpeg-skills) | `.agents/skills/ffmpeg-skills/SKILL.md` | `ffprobe`, transcodificação segura com `ffmpeg`, mapeamento de faixas e formatos web. |

---

## Overlays específicos do REPLAY (`replay-*`)

Mantidos como referência específica da arquitetura interna do REPLAY (rotas `/api/drive/*`, `AnimeCinemaPlayer`, cache local e `AGENTS.md`):

- `.agents/skills/replay-apple-design/SKILL.md`
- `.agents/skills/replay-player-osd/SKILL.md`
- `.agents/skills/replay-media-pipeline/SKILL.md`
- `.agents/skills/replay-accessibility/SKILL.md`
- `.agents/skills/replay-frontend-engineering/SKILL.md`

---

## Guia rápido por tipo de tarefa

- **Design Apple / macOS Tahoe / Liquid Glass:** `AGENTS.md` + `apple-design-skill` + `impeccable`
- **Animações, transições e zero flicker:** `emil-design-eng` + `animate` + `animation-performance` + `fix-layout-shift` + `react-view-transitions`
- **Engenharia React / Tailwind / Acessibilidade:** `react-best-practices` + `composition-patterns` + `web-design-guidelines` + `tailwind-best-practices`
- **Player de anime / OSD / FFmpeg / Vídeo:** `apple-design-skill` (`references/hig/playing-video.md`) + `ffmpeg-skills` + `web-video` + `replay-player-osd` + `replay-media-pipeline`
