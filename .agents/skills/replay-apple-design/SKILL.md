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

5. **Auditoria de Estados de Transição e Carregamento (Obrigatório)**
   - **Nunca exibir estado vazio ou de erro durante carregamento assíncrono**: enquanto uma requisição (ex.: AniList, MAL, Google Drive) estiver em andamento, renderize *skeletons* calmos com geometria preservada — jamais deixe piscar textos como *"Nenhuma biografia disponível"* ou *"0 itens"* por uma fração de segundo antes da resposta chegar.
   - **Continuidade visual da mídia clicada**: ao abrir um modal ou página a partir de um retrato/capa já visível, mantenha essa imagem como foto principal (`1 / N`) sem trocá-la abruptamente quando o enriquecimento remoto retornar; caso chegue uma arte oficial distinta, ofereça alternância suave (ex.: seletor `1 / 2`) controlada pelo usuário.
   - **Invariância de identidade e estado após hidratação**: IDs, formatos de nome (`"Sobrenome, Nome"` vs. `"Nome Sobrenome"`), estado de favorito e permissões de botões nunca podem inverter ou desabilitar sozinhos quando os dados assíncronos terminam de carregar.
   - **Pré-carregamento em intenção de foco/hover**: sempre que um card abrir detalhes remotos previsíveis, dispare *prefetch* discreto em `onPointerEnter` / `onFocus` para eliminar esperas perceptíveis.
   - **Verificação visual obrigatória de estados intermediários**: no QA com navegador real, valide explicitamente o **estado intermediário de carregamento** (ex.: interceptando a API com latência controlada), **hover/tooltips**, **foco por teclado** e **transição de abertura/fechamento** — nunca valide apenas a tela estática final.

## Checklist rápido antes de concluir UI
- Conferir modos **Claro** e **Escuro** em `1440×900` e largura compacta/mobile (`390×844`).
- Inspecionar explicitamente **estados intermediários** (loading/skeleton, hover/focus, troca de mídia, abertura/fechamento de modais) garantindo zero *flash* de texto vazio ou troca brusca de imagem/estado.
- Verificar que nenhum texto perde contraste (< 4.5:1 em corpo / < 3:1 em controles) sobre cenas claras ou escuras.
- Remover qualquer decoração sem função informativa.

