---
name: replay-frontend-engineering
description: React 19, TypeScript, state isolation, localStorage schema discipline, i18n parity, and fast unit-testing standards for REPLAY. Use when authoring or refactoring components, hooks, pure logic modules, or tests.
---

# REPLAY — Engenharia Frontend & Qualidade

Baseada na estrutura confirmada do repositório e nos padrões aplicáveis de `vercel-labs/agent-skills` (`skills/react-best-practices/SKILL.md`, `skills/composition-patterns/SKILL.md`).

## Padrões confirmados e obrigatórios

1. **Desacoplar lógica pura da UI**
   - Regras de negócio, formatação, ordenação, parsers, normalização de MIME, persistência e cálculos de player vivem em `src/lib/*.ts` sem dependência de DOM/React sempre que possível.
   - Cada módulo puro em `src/lib/` deve ter testes determinísticos `*.test.ts` usando `node:test` + `node:assert/strict`, executados com:
     ```bash
     npx --yes tsx --test src/lib/*.test.ts
     ```

2. **Efeitos com dependências mínimas e primitivas**
   - Nunca misture sincronização de campos de rascunho com reset de modais/players no mesmo `useEffect`.
   - Exemplo real já corrigido no REPLAY: atualizar `game.episodesWatched` dentro de `GameDetailView` não pode reiniciar `watchModalOpen` — somente a troca de `game.id` / `animeDriveKey` reseta modais transitórios.
   - Prefira `useRef` para temporizadores transitórios (auto-hide, throttling de gravação de retomada, hover do scrubber) para evitar re-renderizações desnecessárias a cada frame.

3. **Persistência segura em `localStorage`**
   - Chaves sempre versionadas com prefixo `replay:` (ex.: `replay:player-prefs:v1`, `replay:player-resume:v1`).
   - Sempre envolver leitura/escrita em `try/catch`, validar cada campo com fallback seguro e limitar o tamanho de coleções (ex.: LRU máximo de entradas de retomada).

4. **Paridade estrita de i18n (`en`, `ja`, `pt-BR`)**
   - Toda nova string de interface deve ser adicionada simultaneamente em `en`, `ja` e `pt-BR` em `src/lib/i18n.ts`.
   - `src/lib/i18n.test.ts` valida paridade recursiva exata entre os três idiomas — rode-o após qualquer edição de texto.
   - Mantenha cópia consciente do tipo de mídia (`isAnime` vs. jogos): nunca vaze termos de jogos (ex.: *Jogando*, *Horas jogadas*, *Plataforma*) para a aba de animes.

5. **Disciplina de dependências e validação**
   - Não instale novas bibliotecas sem necessidade concreta comprovada (reutilize Radix UI, Lucide, Motion, Recharts e Tailwind CSS 4 já presentes).
   - Antes de concluir qualquer mudança: rodar testes unitários (`npx --yes tsx --test ...`), `npm run lint` (`tsc --noEmit`), `npm run build` e verificação real no navegador.
