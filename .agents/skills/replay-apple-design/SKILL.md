---
name: replay-apple-design
description: Visual design, Liquid Glass layer discipline, color budget, typography, spacing, and macOS-native craft for REPLAY. Use whenever designing, restyling, or auditing REPLAY screens, modals, toolbars, sidebars, or player overlays. Do not use for backend APIs or media transcoding logic.
---

# REPLAY — Apple Design & Liquid Glass

Baseada em `AGENTS.md` e na leitura integral de `takaokensei/apple-design-skill` (`SKILL.md`, `references/hig/liquid-glass.md`, `references/hig/motion.md`).

## Princípios inegociáveis no REPLAY

1. **Disciplina de camadas (Liquid Glass)**
   - Liquid Glass pertence **exclusivamente à camada funcional** (sidebar, toolbar, popovers, menus, pílulas transitórias e controles do OSD).
   - **Nunca** aplique glass/blur em capas de jogos/animes, cards de conteúdo, notas ou fundos principais.
   - Sobre vídeo/mídia rica (player de cinema), use a variante **Clear** translúcida apoiada por gradientes escuros medidos (*scrims*, ~35%–85% nas bordas) para garantir contraste estável mesmo em cenas muito claras.
   - Em painéis com muito texto (menu de configurações do player, gaveta de episódios, popovers), use a variante **Regular** (maior opacidade + blur) para manter leitura imediata.
   - Respeite a preferência de **transparência reduzida** (`data-reduced-transparency` / opção do app) oferecendo superfícies opacas de alto contraste sem perder hierarquia.

2. **Orçamento de cor**
   - Superfícies neutras (preto, branco e tons de cinza; evitar preto absoluto `#000000` em todas as superfícies da biblioteca — reservar `#000000` para o palco cinematográfico do vídeo).
   - **Azul Apple** (`#0A84FF` / `var(--accent)`) restrito a **no máximo 1–2 ações primárias por tela**, estado ativo/selecionado, barra de progresso reproduzida e anel de foco.
   - Sobre Liquid Glass, ícones e rótulos permanecem monocromáticos (branco sobre mídia escura); destaque a ação primária colorindo o fundo do botão, não vários ícones ao mesmo tempo.
   - Proibido usar neon, ciano, roxo decorativo, dourado, laranja ou gradientes chamativos.

3. **Tipografia e ritmo espacial**
   - Pilha de fontes nativa do sistema (`Inter` / `-apple-system`, `SF Pro`) com números tabulares (`tabular-nums`) em timecodes, contadores, episódios e durações.
   - Evite rótulos em caixa alta desnecessária, bordas repetidas em volta de cada bloco e excesso de cards arredondados.
   - Espaçamento generoso e alinhamento consistente entre sidebar, toolbar, títulos e grade.

4. **Movimento com propósito**
   - Prefira transições curtas e precisas (`APPLE_EASE` / `0.16s–0.24s`) em resposta direta a ações do usuário.
   - Nunca bloqueie a próxima interação esperando uma animação terminar.
   - Respeite `prefers-reduced-motion` eliminando deslocamentos e molas quando ativo.

## Checklist rápido antes de concluir UI
- Conferir modos **Claro** e **Escuro** em `1440×900` e largura compacta/mobile (`390×844`).
- Verificar que nenhum texto perde contraste (< 4.5:1 em corpo / < 3:1 em controles) sobre cenas claras ou escuras.
- Remover qualquer decoração sem função informativa.
