---
name: replay-accessibility
description: Accessibility requirements for REPLAY desktop, mobile, and cinema video OSD — keyboard navigation, focus management, contrast over video, subtitle safe zones, touch targets, reduced motion, and reduced transparency. Use on any interactive UI or player feature.
---

# REPLAY — Acessibilidade & Ergonomia

Baseada em `AGENTS.md` e em `takaokensei/apple-design-skill` (`references/hig/accessibility.md`, `references/hig/liquid-glass.md`, `references/hig/motion.md`).

## Regras obrigatórias

1. **Semântica nativa e ARIA precisa**
   - Use `<button>`, `<input>`, `<nav>`, `<main>`, `<aside>` e `role="dialog"` / `role="slider"` / `role="menu"` / `role="menuitemradio"` / `role="switch"` apenas onde apropriado. Nunca use `<div>` clicável sem papel semântico.
   - Todo controle apenas com ícone exige `aria-label` específico e localizado (EN / JA / PT-BR).

2. **Foco por teclado e não-ocultação prematura**
   - Todos os controles interativos devem ter foco visível (`focus-visible:ring`).
   - No player de vídeo, enquanto o foco de teclado estiver dentro da barra superior, controles centrais, scrubber, menu de configurações ou gaveta de episódios, **o OSD não pode desaparecer por temporizador** (diretriz de `accessibility.md` sobre minimizar elementos que somem por tempo).
   - `Escape` fecha camadas na ordem inversa (submenu → menu/gaveta → player → modal) sem perder o contexto da tela de detalhes.

3. **Legendas nunca cobertas pelo OSD**
   - Quando legendas WebVTT estiverem ativas e o OSD inferior estiver visível, eleve a posição das legendas acima da barra de controles (via regra CSS dedicada sobre `video::cue` / container de legenda) para que o texto jamais seja sobreposto pelo scrubber.
   - Permita ajustar o tamanho da fonte da legenda (`Pequena` / `Média` / `Grande`) com fundo escuro translúcido legível sobre qualquer cena.

4. **Alvos de toque e responsividade**
   - Mobile (`< 640px`): alvos de toque confortáveis (≥ 44×44 px para controles principais do player e navegação inferior) e menus em folha/painel sem overflow horizontal.
   - Desktop: alvos de controle ≥ 32×32 px (acima do mínimo Apple de 28 pt).

5. **Preferências do sistema**
   - **`prefers-reduced-motion`:** desative animações de mola, deslocamentos verticais e transições desnecessárias no player e na biblioteca.
   - **Transparência reduzida (`reduced-transparency`):** substitua preenchimentos translúcidos do OSD e popovers por superfícies sólidas/opacas de alto contraste.
   - **Controle de autoplay:** sempre oferecer opção persistente para desligar o autoplay do próximo episódio.
