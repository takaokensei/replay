# REPLAY · Plano de polimento visual e de UX

Medido em 2 de janeiro de 2027, no commit `bafe20c`, com build de produção em Chromium. Telas de 1440 × 900 e 1024 × 768, claro e escuro, capas sintéticas e vídeo local. Não foram testados: Drive real, Safari, Windows, Android, TV e leitor de tela.

Este plano cobre aparência e uso. **O uso vem primeiro:** comece pela [onda 0](#onda-0--defeitos-de-uso). Reprodução, mídia e publicação continuam em [PLANO-REPLAY.md](PLANO-REPLAY.md). As regras de [AGENTS.md](AGENTS.md) valem acima deste texto.

**O objetivo.** O app já tem uma boa base: layout alinhado, dois temas coerentes e nenhuma violação do axe na biblioteca. Por isso **não é um redesenho**. É deixar tudo mais legível, mais calmo e igual em todas as telas. Se alguém notar a interface enquanto assiste a um episódio, ainda há o que tirar.

## 1. O que os últimos PRs fizeram

Os PRs 1 a 35 entraram em 30 de dezembro. Não repita este trabalho.

| Área | O que já mudou |
|---|---|
| Cinema | Espaço aciona o controle focado (#10), arraste do volume termina direito (#16), pular abertura só no começo (#21), progresso protegido ao trocar arquivo (#27) |
| Biblioteca | Capas sem salto (#12), grade visível na troca de aba (#11), três cartões em 1024 px (#26), filtros com retorno melhor (#13), lista mantida ao limpar filtros (#33) |
| Teclado e foco | Abas (#5), categorias dos Ajustes (#6), boas-vindas (#7), Spotlight (#4), episódio (#19), formulário (#15) |
| Aparência | Segue o sistema até a pessoa escolher (#23) |
| Mídia, privacidade e importação | #2, #3, #9, #25, #28 a #32 |
| Verificação | Orçamento de JavaScript (#17), navegador e axe (#18), candidato (#20, #22, #24) |

**Em andamento.** Os PRs 36 a 48 são rascunhos do app de desktop, e vários dependem um do outro. Eles mexem em `AnimeCinemaPlayer.tsx`, `AnimeWatchDriveModal.tsx`, `SystemSettingsDialog.tsx`, `useTheme.ts` e `useAuth.tsx`. Veja a [ordem](#5-ordem-e-conflitos).

## 2. O que foi encontrado

### Uso: o que atrapalha quem assiste e organiza

**U1 a U9 e U13 foram corrigidos** na branch `polish/ux-osd-subtitles`. U10 a U12 continuam abertos.

Reproduzido em 2 de janeiro de 2027 no Chromium, com o servidor real, um Drive simulado e vídeos de 10 minutos. Cada linha diz como repetir.

| # | O que acontece | Causa | O que deve acontecer |
|---|---|---|---|
| U1 | **O OSD nunca some sozinho.** Abra um vídeo e não toque em nada, ou clique em qualquer botão e solte o mouse. Só some depois de clicar no vídeo | Ao abrir, o foco vai para o botão fechar. `focusInsideControlsRef` bloqueia `scheduleOsdHide` enquanto um controle tem foco, mesmo que o foco venha do mouse | Some após 2,8 s sem mouse nem teclado. Só fica com foco se a pessoa estiver usando Tab ou controle de TV, e mesmo assim some após um tempo maior |
| U2 | **Espaço ou Enter logo ao abrir fecha o player.** A pessoa quer pausar e perde a tela | O mesmo foco inicial no botão fechar. Espaço é entregue ao botão focado | O foco inicial vai para o player. Espaço pausa. Só Esc e o X fecham |
| U3 | **Falas sem legenda, caso 1.** Em MKV com "Signs & Songs" ou "Forced" antes da faixa completa, aparece só a tradução de placas | A escolha automática pega a primeira faixa do idioma. O `ffprobe` não pede `disposition`, então não se sabe qual é a padrão ou a forçada | Prefere a faixa completa. Faixa de placas ou forçada só entra se for a única, e o menu diz isso |
| U4 | **Falas sem legenda, caso 2.** Se a leitura do arquivo falha uma vez, o menu diz "Nenhuma legenda embutida" | `probeDriveMediaInfo` devolve uma lista vazia tanto na falha quanto na ausência, sem nova tentativa | Diferenciar "não tem" de "não consegui ler". Tentar de novo sozinho e oferecer "Tentar de novo" |
| U5 | **Falas sem legenda, caso 3.** Se a extração falha, o aviso só existe dentro do menu de legendas | `subtitleLoadError` só é mostrado em `CinemaSettingsMenu.tsx` | Aviso curto no vídeo, com "Tentar de novo". O botão de legenda mostra o erro |
| U6 | **Arquivo `.srt` comum no Brasil aparece como "cora��o".** Em UTF-16 não aparece nada, e sem aviso | `response.text()` lê sempre como UTF-8 | Detectar UTF-8, UTF-16 e Windows-1252. Se nada for lido, dizer |
| U7 | **Clicar fora dos capítulos pausa o vídeo e deixa o menu aberto.** Nos outros menus, o clique fecha | O clique no vídeo trata ajustes e episódios, mas não `chaptersOpen` | Todo menu fecha com um clique fora, sem pausar |
| U8 | **Mouse parado em cima de um botão também prende o OSD** | `pointerOverControlsRef` não tem limite de tempo | Parado é inativo: some após 5 s, mesmo sobre um controle |
| U9 | **Duplo clique na imagem pausa e volta a tocar** antes da ação | Cada clique alterna a reprodução na hora | O duplo clique não mexe na reprodução |
| U10 | **O cadastro perde o que foi digitado.** Esc ou um clique fora fecha sem perguntar | Os dois eventos não verificam se há texto | Com algo digitado, manter o rascunho ou perguntar |
| U11 | **Não dá para cadastrar só com o título.** O estúdio é obrigatório | Validação em `GameFormDialog.tsx` | Só o título é obrigatório. O primeiro campo com erro recebe o foco |
| U12 | **Excluir não tem volta.** Somar um episódio tem "Desfazer" e excluir, não | Só há a confirmação | Oferecer "Desfazer" também ao excluir |
| U13 | **As primeiras falas somem** em toda legenda embutida | `-fflags nobuffer` na extração descarta o que o FFmpeg leu ao examinar o arquivo | A legenda começa na primeira fala |

**Funcionou bem:** legenda ASS, SRT e de MP4 em arquivo com uma faixa, também em HEVC convertido, com busca e com conexão lenta. Retomar de onde parou. Toque na tela. Na biblioteca: a rolagem volta ao lugar, o botão voltar fecha o detalhe, a busca vazia oferece limpar e recarregar mantém a tela.

**Falta conferir:** Drive real, app instalado no Windows, legenda de imagem (PGS) e o player incorporado do Drive, que não recebe legenda nem OSD do REPLAY.

### Cinema e OSD

![OSD e menu sobre uma cena branca](design/baseline/cinema-white.jpg)

O pior caso é uma cena clara. O fundo foi medido na captura e o contraste foi calculado com o branco do texto.

| # | Problema | Medida |
|---|---|---|
| C1 | **O nome do anime some** em cena clara, e o título do episódio quase some | 1,3 a 1,5 : 1 no nome e cerca de 2 : 1 no título. O mínimo é 4,5 : 1, ou 3 : 1 para texto grande |
| C2 | O botão de pular e os ícones centrais perdem contraste | 4,2 : 1 com branco puro, 2,8 : 1 com branco a 65% |
| C3 | Textos secundários dos menus do player ficam fracos | 3,8 : 1 com branco a 65% |
| C4 | **"Marcar episódio como visto" é o item mais chamativo da tela**, azul e sempre visível com o OSD. O vídeo é o conteúdo | Inspeção |
| C5 | Há cinco grupos flutuantes ao mesmo tempo. À direita, pular, controles, linha do tempo e relógio se empilham | Inspeção |
| C6 | Avisos repetidos: volume aparece na cápsula e no meio da tela. Avançar mostra "+10s" e também abre o OSD inteiro | Inspeção |
| C7 | Atalhos de teclado têm botão próprio e também linha nos ajustes | Inspeção |
| C8 | O vidro pega a cor da cena. O mesmo menu fica roxo de um lado e verde do outro | Inspeção |
| C9 | O campo de arquivo escondido não tem nome acessível | axe: 1 violação crítica, `label` |
| C10 | `OSD` aparece como nome para a pessoa em "Player e OSD" e "Tela e OSD" | Inspeção |

### Biblioteca e demais telas

![Biblioteca nos dois temas](design/baseline/library.jpg)

| # | Problema | Medida |
|---|---|---|
| B1 | **Letras cortadas na barra lateral**: o "g" de *Playing* e de *Watching* perde a base | Caixa de 13 px para letra de 14 px, por causa de `leading-none` com `truncate` |
| B2 | "Continue jogando" não segue as colunas da grade em 1440 px e deixa um vazio à direita | 3 cartões terminam antes da 5ª coluna |
| B3 | Detalhe e perfil mantêm "Todos os jogos" selecionado na barra lateral | Inspeção |
| B4 | O resumo de demonstração fica em português com o app em inglês | Elden Ring |
| B5 | Um texto do detalhe não tem contraste suficiente no tema escuro | axe: 1 violação séria, `color-contrast` |
| B6 | Em 1024 px, "· Importado de" quebra a linha e começa com o ponto | Detalhe do jogo |
| B7 | Ajustes abre com o anel azul no botão de fechar. É a primeira coisa que se vê | Inspeção |
| B8 | O menu da conta mistura conta, ajustes, tema, idioma e dados em 12 itens | Inspeção |
| B9 | O coração aparece em toda capa favorita e compete com a arte | Inspeção |

### Consistência do código

| Item | Hoje | Alvo |
|---|---|---|
| Tamanhos de texto em px | 38 diferentes, em 1.446 usos. 1.192 usos ficam entre 11 e 13,5 px, em passos de 0,5 | 9 |
| Texto menor que 11 px | 31 linhas | 0, exceto dentro de imagem exportada |
| Raios em px | 23 diferentes, como 7, 7,5, 8, 9, 10 e 11 | 6 e o redondo |
| Sombras escritas à mão | Cerca de 100 | As 3 de `--shadow-optical-*` e as de vidro |
| Espessura de ícone | 21 valores | 3 |
| Opacidade de texto branco | 25 valores | 4 |
| Duração em animações JavaScript | 23 valores, até 0,95 s | 4 |
| Tradução dentro do componente (`isPt ?`) | 245 linhas em 26 arquivos | 0 nos arquivos tocados |

## 3. Decisões de design

Cada decisão parte de uma fonte ou de uma medida. As fontes estão no [fim](#8-fontes).

1. **Legibilidade vem antes do vidro.** A Apple recomenda vidro só na camada de controles, com moderação, e escurecer o fundo em cerca de 35% quando o conteúdo atrás é claro [1]. O NN/g mostra que texto sobre imagem em movimento falha com frequência [2]. No Cinema, texto nunca depende da cena.
2. **Contraste medido na pior cena.** 4,5 : 1 para texto, 3 : 1 para ícones, linha do tempo e foco [3]. A pior cena é branca.
3. **Uma ação, um aviso.** O retorno aparece perto do controle se ele estiver visível. Se não estiver, aparece um aviso pequeno, sem abrir o OSD inteiro.
4. **Menos coisa na tela.** Um controle só fica no OSD se for usado durante um episódio. O resto vai para um menu.
5. **Resposta imediata.** Até 0,1 s parece instantâneo. Depois de 1 s é preciso mostrar que algo acontece [4].
6. **Movimento curto.** 100 ms para retorno, 200 a 300 ms para painéis, saída mais rápida que entrada. Nada de 500 ms em uso comum [5]. Ação frequente não ganha animação extra [6].
7. **Azul só para ação principal, seleção e foco**, como diz o AGENTS.md. Uma ação principal por tela. No Cinema, o azul fica só para o foco.
8. **Previsível.** Controles não trocam de lugar conforme o contexto. Esta é uma das críticas do NN/g ao vidro da Apple [2].

### Escalas

Nomes em `src/index.css`. Arredonde para o valor mais próximo. Não crie degraus novos.

| Token | Valores |
|---|---|
| Texto | 11 legenda · 12 apoio · 13 corpo e controles · 14 corpo longo · 16 título de grupo · 19 seção · 24 página · 32 destaque · 44 número grande |
| Raio | 6 · 8 · 10 controles · 14 cartões e menus · 18 painéis · 22 folhas · redondo |
| Ícone | 1,75 normal · 2 em destaque ou sobre vídeo · 2,5 marca de seleção |
| Movimento | 100 ms retorno · 160 ms menu · 240 ms painel · 320 ms tela inteira. Saída em cerca de 75%. `APPLE_EASE` e as 3 molas que já existem em `src/lib/motion.ts` |
| Texto sobre vídeo | 100% principal · 85% secundário · 60% desligado · 30% trilho |

O corpo de 13 px e o mínimo de 10 px são os do macOS [7]. O REPLAY usa 11 px como mínimo. Filme, cartão do Recap e medalhas podem ter movimento e números próprios, porque são peças de exibição.

### Referências visuais da Apple

Abra estas imagens antes de desenhar. São telas oficiais. **Não copie os arquivos para o repositório**: elas pertencem à Apple. Extraia a estrutura, não o desenho.

| Imagem | O que levar para o REPLAY | O que não levar |
|---|---|---|
| [Player do Apple TV no Mac](https://support.apple.com/guide/tvapp-mac/atv31d6caa7/mac) | Título embaixo, à esquerda, logo acima da linha do tempo. Tempos nas duas pontas da linha. **Só legendas e áudio** no canto direito. Três controles no centro. Volume no alto, à direita | Compartilhar |
| [Controles da Apple TV](https://support.apple.com/guide/tv/atvb7944597f/tvos) | Episódio pequeno em cima e nome da série grande embaixo. Ícones redondos neutros. Nenhum azul | Abas "Info" e "InSight" |
| [Anatomia do player e botão Skip](https://developer.apple.com/documentation/avkit/customizing-the-tvos-playback-experience) | **Skip aparece sozinho**, com o resto do OSD escondido, em botão claro e opaco. No menu, a linha escolhida é clara, não azul. A base da imagem escurece até o título | As proporções de TV no desktop |
| [Vidro claro, regular sobre claro e sobre escuro](https://developer.apple.com/design/human-interface-guidelines/materials) | O vidro regular borra e acompanha a luz do fundo. Serve para menu com texto. O claro só serve sobre imagem rica | Vidro claro atrás de texto pequeno |
| [Apple Music no macOS Tahoe](https://www.apple.com/newsroom/2025/06/macos-tahoe-26-makes-the-mac-more-capable-productive-and-intelligent-than-ever/) | Barra lateral flutuante com seleção cinza. Capas grandes dominam. A conta é só a foto. As faixas vão até a borda e a última capa aparece cortada, o que mostra que há mais | O vermelho da marca |
| [Ajustes do Sistema no Tahoe](https://support.apple.com/guide/mac-help/mh15217/mac) | Sem subtítulo no topo. Linhas em grupos, com nome à esquerda e controle à direita. Explicação só onde faz falta | Ícones coloridos: o AGENTS.md pede neutros |
| [Central de Controle do Tahoe](https://www.apple.com/newsroom/2025/06/macos-tahoe-26-makes-the-mac-more-capable-productive-and-intelligent-than-ever/) | Ligado é branco cheio. Desligado é vidro. Dá para ver o estado sem ler | A densidade de blocos |

O REPLAY já segue boa parte disso: barra lateral, grupo central e volume estão no mesmo lugar. A diferença é a quantidade. No canto de baixo, a Apple tem dois botões, e o REPLAY tem cinco, mais um sexto logo acima.

### OSD alvo

- **Em cima, à esquerda:** fechar, imagem flutuante e tela cheia, em uma cápsula.
- **Em cima, à direita:** volume.
- **No centro:** voltar, tocar e avançar. Só aparecem com o OSD visível ou ao carregar.
- **Embaixo, à esquerda:** episódio em texto pequeno e nome do anime em destaque, uma linha cada, logo acima da linha do tempo. Hoje a ordem é a contrária.
- **Embaixo, à direita:** episódios, legendas e um menu com o resto. Três itens, sem texto.
- **Linha do tempo:** tempo atual e restante nas pontas, na mesma linha.
- **No menu:** áudio, velocidade, capítulos, preencher a tela, intervalo, atalhos e "termina às".
- **Seleção nos menus do player:** linha clara com texto escuro, no lugar do azul. Ligado é branco cheio.
- **Marcar como visto:** botão neutro na lista de episódios. Se já marca sozinho no fim, continua igual.
- **Um só lugar para convites:** pular abertura, próximo episódio e retomar usam o canto de baixo, à direita, um de cada vez. Pular é um botão claro e opaco, que aparece mesmo com o OSD escondido. Prioridade: erro, próximo episódio, pular, retomar.
- **Fundo:** o escurecimento de baixo sobe até cobrir o título inteiro. É isso que resolve o C1.
- **Legenda:** sobe só o necessário para não tocar no OSD e volta sem salto. No máximo duas linhas [8].
- **Tempo para sumir:** manter 2,8 s com o vídeo tocando. Video.js usa 2 s [9]. Continua visível em pausa ou com menu aberto. Foco deixado pelo mouse não segura o OSD (U1).
- **Espera:** indicador só depois de 400 ms. Depois de 10 s, dizer o que houve e oferecer uma saída.

## 4. Tarefas

Cada tarefa é um PR. "Pronto" inclui os critérios da [seção 7](#7-como-provar-que-ficou-pronto).

### Onda 0 · Defeitos de uso

Vem antes de tudo, porque atrapalha mais que a aparência. São correções pequenas, com teste, que **não esperam** os outros PRs. Mantenha o diff mínimo para facilitar a junção com quem já mexe em `AnimeCinemaPlayer.tsx`.

| Tarefa | Branch | Arquivos | Pronto quando |
|---|---|---|---|
| **X1 · Inatividade e foco** (feita) | `polish/ux-osd-subtitles` | `AnimeCinemaPlayer.tsx`, `cinema-shortcuts.ts` | U1, U2, U7, U8 e U9. Teste no navegador: abrir e não tocar em nada, clicar em cada botão, usar Tab, usar toque. O OSD some em todos |
| **X2 · Legenda que aparece** (feita) | `polish/ux-osd-subtitles` | `driveStreamRoutes.ts`, `google-drive.ts`, `subtitles.ts`, `AnimeCinemaPlayer.tsx`, `CinemaSettingsMenu.tsx` | U3 a U6. Teste com MKV de duas faixas, faixa forçada, leitura que falha uma vez e SRT em três codificações. Depois de X1 |
| **X3 · Cadastro e exclusão** | `polish/ux-form` | `GameFormDialog.tsx`, `App.tsx` | U10, U11 e U12 |

### Onda 1 · Base e correções visíveis

| Tarefa | Branch | Arquivos | Pronto quando |
|---|---|---|---|
| **P0 · Tokens** | `polish/tokens` | `src/index.css`, `src/lib/motion.ts`, `src/components/ui/*` | As escalas existem como tokens e os componentes de `ui` as usam. Nenhuma outra tela muda |
| **P1 · Barra lateral e topo** | `polish/sidebar` | `Sidebar.tsx`, `Toolbar.tsx` | B1, B3 e B8. Nenhuma letra cortada em português, inglês e japonês. Menu da conta em grupos, com tema e idioma dentro de Ajustes |
| **P2 · Grade e cartões** | `polish/library` | `GameCard.tsx`, `GameListRow.tsx`, `ContinueShelf.tsx`, `ContinueWatchingCard.tsx`, `LibraryContinueShelves.tsx`, `LibraryEmptyState.tsx` | B2 e B9. A faixa de continuar segue as colunas da grade. O coração é discreto e fica forte com ponteiro ou foco. Título longo, sem capa e coleção vazia conferidos |

P0 entra primeiro. P1 e P2 podem andar juntas.

### Onda 2 · Cinema

Só começa quando os PRs que mexem em `AnimeCinemaPlayer.tsx` entrarem ou forem fechados. Uma tarefa por vez, nesta ordem.

| Tarefa | Branch | Arquivos | Pronto quando |
|---|---|---|---|
| **P3 · Legibilidade** | `polish/cinema-contrast` | `AnimeCinemaPlayer.tsx`, bloco do Cinema em `index.css` | C1, C2, C3, C8 e C9. Contraste medido em cena branca, preta e colorida, com e sem transparência reduzida |
| **P4 · Composição do OSD** | `polish/cinema-layout` | `AnimeCinemaPlayer.tsx`, `CinemaTopBar.tsx`, `CinemaVolumeCapsule.tsx` | C4, C5, C7 e C10, conforme o OSD alvo. Todo atalho de teclado continua funcionando |
| **P5 · Retorno e convites** | `polish/cinema-feedback` | `AnimeCinemaPlayer.tsx`, `CinemaStageOverlays.tsx`, `CinemaSubtitleStage.tsx` | C6. Um aviso por ação. Toques seguidos somam ("+30 s") sem piscar. Dois convites nunca aparecem juntos |
| **P6 · Menus e linha do tempo** | `polish/cinema-menus` | `CinemaSettingsMenu.tsx`, `CinemaChaptersMenu.tsx`, `CinemaEpisodesDrawer.tsx`, `CinemaScrubberPreview.tsx`, `CinemaShortcutsSheet.tsx` | Os quatro menus têm a mesma largura, cabeçalho, linha e seleção. A área clicável da linha do tempo tem 24 px ou mais. A miniatura nunca sai da tela |

De `CinemaStageOverlays.tsx`, o player só usa `CinemaUpNextCard`. As telas de erro e de pular existem duas vezes, e a versão em uso é a que está dentro de `AnimeCinemaPlayer.tsx`. Deixe uma só.

### Onda 3 · Telas

| Tarefa | Branch | Arquivos | Pronto quando |
|---|---|---|---|
| **P7 · Detalhe** | `polish/detail` | `GameDetailView.tsx`, `GameAchievementsSection.tsx`, `AnimeDetailInsights.tsx`, `AnimeCommunityReviewsSection.tsx` | B5 e B6. Uma ação principal. O texto fica legível com capa clara e com capa escura |
| **P8 · Ajustes** | `polish/settings` | `SystemSettingsDialog.tsx`, `ProfilePreferencesHub.tsx`, `PreferencesControls.tsx` | B7. As duas telas de preferências usam as mesmas linhas. Cada opção existe em um lugar só. Espere os PRs que mexem no primeiro arquivo |
| **P9 · Perfil e Recap** | `polish/profile` | `ProfileView.tsx`, `ActivityHeatmapSection.tsx`, `GenreHoursChart.tsx`, `ReplayRecapDialog.tsx` | Números, gráficos e vazios com a mesma escala. Os controles do Recap cabem em uma linha em 1440 px e não competem com a prévia |
| **P10 · Busca e adicionar** | `polish/search` | `SpotlightPalette.tsx`, `GameFormDialog.tsx`, `QuickLookDialog.tsx`, `ImportExportDialog.tsx` | Carregando, vazio, erro e resultado desenhados. O conteúdo não pula quando o resultado chega |
| **P11 · Primeira abertura e Drive** | `polish/first-run` | `OnboardingWizard.tsx`, `AnimeWatchDriveModal.tsx`, dados de demonstração | B4. Um passo por tela e uma ação principal. Espere os PRs que mexem no segundo arquivo |
| **P12 · Telefone e TV** | `polish/small-and-tv` | `MobileTabBar.tsx` e regras de `index.css` para toque e TV | 390 × 844 e 1920 × 1080 com `?tv=1`. Alvos de 44 px no toque. Foco da TV visível sobre qualquer capa |

### Onda 4 · Fechamento

**P13 · Varredura** (`polish/sweep`). Trocar os valores que restaram pelos tokens, sem mudar o desenho. Incluir um teste que falha quando um valor fora da escala aparece. Mover as traduções que ainda estão nos componentes. Entregar as quatro capturas de referência para o dono aprovar, como diz [CANDIDATE-BROWSER.md](CANDIDATE-BROWSER.md).

## 5. Ordem e conflitos

1. Siga [AUTONOMOUS-AGENT-PROMPT.md](AUTONOMOUS-AGENT-PROMPT.md): abra o PR em rascunho com a linha `<!-- paths: ... -->` antes de editar.
2. Uma tarefa está ocupada se a branch ou um PR com ela existir.
3. Confira os arquivos dos PRs abertos. Se um deles mexe no mesmo arquivo, escolha outra tarefa. Não crie uma versão concorrente.
4. `src/index.css` é de P0. Depois dela, cada tarefa muda só o próprio bloco.
5. Não junte aparência com mudança de comportamento. Se achar um defeito maior, descreva no PR e siga.
6. Antes de mudar uma tela, **use-a como uma pessoa usaria**: abra, não toque em nada, clique fora, aperte Esc e Espaço, erre de propósito e volte. Anote no PR o que travou. Captura de tela não mostra esse tipo de defeito.

## 6. Mockups com IA de imagem

Agentes GPT no Codex devem gerar mockups com o **GPT Image 2.5 Sunburst** antes de programar, usando `$imagegen`. Vale para P2, P4, P6, P7, P8, P9, P11 e para qualquer tarefa que mude a composição. As demais não precisam.

1. Rode o app e capture a tela atual em 1440 × 900, clara e escura. Use só capas e nomes sintéticos.
2. Envie a captura como imagem 1. Diga qual é o papel dela: "imagem 1 é a tela atual e define layout e escala".
3. Como imagem 2, envie a [referência da Apple](#referências-visuais-da-apple) da mesma região. Diga: "imagem 2 só mostra hierarquia e densidade, não copie marca, ícones nem conteúdo".
4. Peça **três direções** que mudem a hierarquia, não só a cor. Descreva como um produto que já existe, com textos exatos entre aspas [10].
5. Escolha uma e escreva no PR, em duas linhas, por que ela vence e o que foi descartado.
6. Refine a escolhida no outro tema e no estado mais difícil: cena branca, título longo ou lista vazia.
7. Programe com os componentes e tokens do projeto. Capture de novo e compare lado a lado com o mockup.
8. Salve só o mockup escolhido em `design/mockups/<tarefa>.jpg`, com até 300 kB.

```text
$imagegen
Image 1 is the current screen of REPLAY, a shipped desktop library for games and anime. It defines layout, scale and content.
Image 2 is an official Apple screen. Use it only for hierarchy and density. Do not copy its brand, icons or content.
Redesign only: [region]. Goal: [what gets easier for the person].
Keep unchanged: window size, sidebar, cover art, text content, system font, neutral grays, one blue for primary action, selection and focus.
Exact text: "[...]".
Real product screenshot, straight-on, 1440x900, [light|dark]. Crisp hairlines, calm spacing.
Do not add: new features, extra text, gradients, neon, glow, glass on content, device frames, logos of other products.
```

**O mockup é referência, não especificação.** Ele erra texto pequeno, espaçamento e contraste. Se discordar do AGENTS.md, das escalas ou do app real, o mockup perde. Não copie elementos que ele inventou. Não use imagem gerada como ícone, capa ou fundo do produto. Sem acesso ao modelo, faça três versões em HTML estático e diga isso no PR.

## 7. Como provar que ficou pronto

- Capturas antes e depois na mesma tela, em 1440 × 900 e 1024 × 768, clara e escura.
- Estados: normal, ponteiro, pressionado, selecionado, foco, desligado, vazio, carregando e erro.
- Só com o teclado: entrar, usar e sair. O foco volta para onde estava.
- axe sem violação nova. O axe não mede texto sobre vídeo: meça na captura em cena branca.
- Movimento reduzido e transparência reduzida.
- Português, inglês e japonês, com o título mais longo.
- `npm run lint`, testes unitários, `npm run build` e o orçamento de JavaScript.
- Nas tarefas do Cinema, um vídeo curto com abrir, avançar três vezes, mudar o volume, abrir cada menu e deixar o OSD sumir.

**Fim do plano:** U1 a U13, C1 a C10 e B1 a B9 resolvidos ou recusados com motivo, escalas da seção 2 no alvo e capturas aprovadas pelo dono.

**Fora do plano:** funções novas, troca de biblioteca de componentes, mudança de marca, fonte própria e efeitos sonoros.

## 8. Fontes

1. Apple, [Materials](https://developer.apple.com/design/human-interface-guidelines/materials)
2. Nielsen Norman Group, [Liquid Glass Is Cracked](https://www.nngroup.com/articles/liquid-glass/)
3. W3C, [Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html), [Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) e [Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
4. Nielsen Norman Group, [Response Times](https://www.nngroup.com/articles/response-times-3-important-limits/)
5. Nielsen Norman Group, [Animation Duration](https://www.nngroup.com/articles/animation-duration/)
6. Apple, [Motion](https://developer.apple.com/design/human-interface-guidelines/motion)
7. Apple, [Typography](https://developer.apple.com/design/human-interface-guidelines/typography)
8. Netflix, [Timed Text Style Guide](https://partnerhelp.netflixstudios.com/hc/en-us/articles/215758617-Timed-Text-Style-Guide-General-Requirements)
9. Video.js, [Show and hide controls](https://videojs.org/docs/framework/html/how-to/show-and-hide-controls)
10. OpenAI, [Image prompting](https://developers.openai.com/api/docs/guides/image-prompting)

Também serviu de base: Apple, [Playing video](https://developer.apple.com/design/human-interface-guidelines/playing-video). As escalas de texto, raio, ícone e opacidade, a espera de 400 ms e os itens de cada menu são escolhas deste plano, não regras dessas fontes.
