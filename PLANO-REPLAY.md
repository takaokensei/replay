# REPLAY · Plano de correção e validação

[PR #1](https://github.com/takaokensei/replay/pull/1) · [Auditoria em ca8e135](https://github.com/takaokensei/replay/tree/ca8e135) · [Implementação em f715951](https://github.com/takaokensei/replay/commit/f715951)

O objetivo principal é abrir um episódio rapidamente, buscar qualquer trecho e retomar a reprodução sem perder a posição. Quando o navegador consegue reproduzir o arquivo do Drive, o caminho preferencial transmite os bytes originais. A conversão de vídeo é o último recurso.

Este documento reconstrói o plano a partir da auditoria, do código e das medições por etapa. Os critérios de aceite e testes pendentes orientam a continuidade. “Verificado localmente” vale apenas para o cenário descrito. “Produção local” significa build com NODE_ENV=production. A validação com conta Google real e no Cloud Run permanece aberta.

## 1. Ordem de execução e regras para avançar

| Etapa | Entrega independente | Situação em f715951 | Próxima decisão |
|---|---|---|---|
| 1 · P0.1 | Inicialização da distribuição web | Verificada localmente | Repetir na revisão candidata |
| 2 · P0.2 | Ambiente de mídia, privacidade e medição | Parcial, com testes de falha | Reconstruir a imagem final e revisar logs |
| 3 · P0.3 | Sessões entre réplicas e concorrência | Parcial, duas instâncias locais | Medir saturação e reinício em homologação |
| 4 · P0.4 | Direto, remux, HLS, buscas e legendas | Parcial, origem simulada | Validar Drive real, Safari e banda variável |
| 5 · P1.1 | Recuperação e navegação | Parcial, fluxos em Chromium | Completar cenários de erro e teclado |
| 6 · P1.2 e P2.1 | Layout, materiais, acessibilidade e movimento | Parcial, medições e capturas | Revisar estados, repetir axe e aprovar referências |
| 7 · P2.2 | CI e critérios de publicação | Aberta, scripts iniciais disponíveis | Automatizar e testar bloqueio de regressões |

**Como retomar.** Começar pelo roteiro da seção 6 no mesmo SHA em desenvolvimento e produção local. Registrar o resultado de cada etapa antes de avançar. Reabrir a primeira etapa que falhar. Para cada alteração futura, reproduzir a falha, adicionar teste de regressão, aplicar a menor mudança possível e repetir nos dois modos. Manter a validação externa separada e bloquear a publicação se restar um P0 sem comprovação. Não é necessário reimplementar o que já passou.

**Escopo da auditoria.** Chromium 156 em Linux via Playwright, após indisponibilidade do navegador integrado. Biblioteca e Cinema local foram exercitados na interface. Para mídia remota, os testes redirecionaram a origem do Drive para arquivos sintéticos com Range e usaram também um player isolado. A referência foi um MP4 H.264/AAC de 126 s e um MKV com SubRip e intervalo de 5 s entre quadros-chave. Nenhuma conclusão sobre velocidade da rede do Google pode ser extraída desses tempos. Restrições do proxy afetaram capas externas.

## 2. Referências e decisões de arquitetura

| Prática de referência | Situação encontrada e decisão para REPLAY |
|---|---|
| [Drive files.get](https://developers.google.com/workspace/drive/api/guides/manage-downloads) e [HTTP RFC 9110 §14](https://www.rfc-editor.org/rfc/rfc9110.html#section-14), que atualiza o RFC 7233 | O proxy Range já existia. Preservar alt=media, autorização no servidor e acesso parcial. Evitar baixar o arquivo completo para iniciar ou saltar. |
| [Jellyfin](https://jellyfin.org/docs/general/post-install/transcoding/) e [Plex](https://support.plex.tv/articles/200250387-streaming-media-direct-play-and-direct-stream/) | Separar suporte ao contêiner, vídeo, áudio e legendas. Tentar reprodução direta, remultiplexar quando possível, converter só a faixa incompatível e recodificar vídeo por último. |
| [Media Capabilities](https://developer.mozilla.org/en-US/docs/Web/API/Media_Capabilities_API) e [MSE](https://www.w3.org/TR/media-source-2/) | Diferenciar suporte declarado e reprodução real. Confirmar avanço do relógio, primeiro quadro e disponibilidade de dados. Carregar o mecanismo de segmentos apenas quando necessário. |
| [RFC 8216](https://www.rfc-editor.org/rfc/rfc8216.html) e [guia HLS da Apple](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices) | Conferir duração, início independente, alinhamento de variantes e largura de banda medida. Uma playlist com dois níveis, por si só, não comprova adaptação sob oscilação. |
| [FFmpeg](https://ffmpeg.org/ffmpeg.html) e [WebVTT](https://www.w3.org/TR/webvtt1/) | Uma busca com cópia de vídeo pode começar no quadro-chave anterior. Reconciliar tempo real e solicitado. Usar faixas de texto independentes para evitar recodificar o vídeo por uma legenda. |
| [Contrato do Cloud Run](https://cloud.google.com/run/docs/container-contract) e [limites](https://cloud.google.com/run/quotas) | O sistema de arquivos gravável consome memória. O limite de 32 MiB para resposta HTTP/1 se aplica quando não se usa transferência em blocos ou streaming compatível. Medir o caminho real incluindo intermediários. Instâncias podem desaparecer ou alternar entre requisições. |

## 3. P0 · Confiabilidade e desempenho

### P0.1 · Carregar a biblioteca em produção

- **Problema observado.** Em quatro aberturas de produção, a biblioteca não montou. O console apontou `Cannot read properties of undefined (reading 'displayName')` em `dialog-CsSAw4Xx.js:41:3664`. O navegador já havia recebido 19 recursos JS, 377.785 bytes transferidos e 1.278.733 decodificados.
- **Causa e intervenção.** A divisão manual em [vite.config.ts](vite.config.ts) introduzia uma dependência circular na inicialização dos módulos de diálogo. A alteração removeu essa divisão. Também corrigiu a importação de autenticação em [ProfileDrawer](src/components/ProfileDrawer.tsx) e a configuração de tipos em [drizzle.config.ts](src/db/drizzle.config.ts).
- **Evidência.** Depois da mudança, 4/4 aberturas em desenvolvimento e 20/20 em produção local montaram as abas de jogos e anime.
- [ ] **Aceite final.** Rodar cinco aberturas frias por combinação de tema e tamanho em cada modo. Exigir 20/20 por modo, sem pageerror nem tela de recuperação. Exercitar também abertura e fechamento de diálogos, troca de perfil e atualização direta da página.

### P0.2a · Disponibilidade dos binários e degradação parcial

- **Problema observado.** Sem os binários, o probe devolvia 200 com duração nula, indicação de compatibilidade e cache de 300 s. HLS retornava 503 e fMP4 retornava 502. O usuário recebia uma decisão de reprodução incorreta por vários minutos.
- **Causa e intervenção.** O servidor tratava falha de execução como metadados válidos. [Dockerfile](Dockerfile), [mediaRuntime](server/mediaRuntime.ts), [server.ts](server.ts) e [rotas](server/driveStreamRoutes.ts) passam a verificar FFmpeg, encoders, FFprobe e escrita temporária. Usar `GET /api/media/ready` para diagnóstico. Falhas transitórias de probe devem retornar 503 sem cache. Manter a reprodução direta independente da conversão.
- **Evidência.** Nos dois modos, sem binários, readiness, probe, HLS e fMP4 responderam 503 e a leitura direta entregou 128 bytes com 206. Com binários, as operações dependentes responderam 200. Uma imagem intermediária executada como usuário node retornou todos os campos de readiness verdadeiros.
- [ ] **Aceite final.** Recriar a imagem do SHA candidato. Testar binários ausentes individualmente, encoder ausente, diretório sem escrita e recuperação. Conferir o corpo e Cache-Control. Não usar a indisponibilidade parcial de transcodificação para derrubar o serviço de reprodução direta.

### P0.2b · Privacidade e diagnóstico de travamento

- **Problema observado.** A simulação de erro de criação de processo incluiu um bearer sintético nos argumentos registrados. Um spinner sozinho não distingue falta de rede, espera na fila e erro de decodificação.
- **Causa e intervenção.** Substituir a serialização de erros de processo por campos permitidos. As métricas opcionais incluem identificador da requisição, operação, status, término e duração. [Cinema](src/components/AnimeCinemaPlayer.tsx) registra marcas locais de solicitação, primeiro quadro, reprodução, busca e erro.
- **Evidência.** A sequência de recuperação registrou media-error, nova solicitação, first-frame, playing e seeked. A correlação ponta a ponta com a infraestrutura ainda precisa ser medida.
- [ ] **Aceite final.** Injetar credencial sintética identificável e falhas de spawn, timeout, 401 e cancelamento. Buscar o marcador nos logs da aplicação, proxy, plataforma e artefatos. Exigir zero ocorrências. Remover URLs contendo tickets dos relatórios. Correlacionar espera, tempo de origem e primeiro quadro com ID opaco sem expor dados da biblioteca.

### P0.3a · Continuar a sessão ao trocar de instância

- **Problema observado.** O processo B respondeu 401 ao ticket válido emitido pelo processo A. O efeito no navegador pode ser uma interrupção no próximo Range ou segmento.
- **Causa e intervenção.** O mapa de tickets vivia no processo. [mediaTickets](server/mediaTickets.ts) adiciona armazenamento compartilhado em PostgreSQL, credencial criptografada com AES-GCM e validade renovável de 20 minutos. Para desenvolvimento com uma instância, continua disponível o mapa local. Compartilhar tickets não compartilha processos FFmpeg, buffers ou arquivos temporários.
- **Evidência.** Em duas instâncias locais, probe, Range e segmento funcionaram com o mesmo ticket em desenvolvimento e produção local.
- [ ] **Aceite final.** Alternar A/B sem afinidade, encerrar A, continuar em B e testar nova instância C. Verificar expiração, revogação, chave incorreta, indisponibilidade SQL e limpeza. Ticket inválido não pode acessar mídia. Recuperar uma credencial expirada uma única vez e solicitar reconexão se necessário. Medir duplicação de trabalho entre réplicas.

### P0.3b · Garantir capacidade sem interromper outro episódio

- **Problema observado.** Em duas rodadas de quatro solicitações frias simultâneas de seg_15.ts com tickets distintos, uma em quatro recebeu 502 a cada rodada.
- **Causa e intervenção.** A substituição de processos podia interromper uma requisição ativa. [AdmissionQueue](server/admission.ts), [gerenciador HLS](server/hlsSessionManager.ts) e rotas passam a limitar trabalho, respeitar espera e cancelar pedidos abandonados. A fila admite até 24 aguardando por até 18 s por padrão. O prazo de inatividade HLS é 90 s. Operações auxiliares saturadas devem responder com erro recuperável e Retry-After.
- **Evidência.** Lotes locais de 4, 8 e 16 solicitações retornaram 200 em ambos os modos. São requisições de segmentos, não sessões longas com 16 espectadores.
- [ ] **Aceite final.** Exceder capacidade e fila, cancelar durante espera, trocar faixa e qualidade durante busca, encerrar a aba e enviar SIGTERM. Conferir ordem, liberação das vagas, ausência de 502 por expulsão, 503 controlado, limpeza de temporários e retorno de RAM/processos ao patamar ocioso. Repetir com múltiplas réplicas.

### P0.3c · Limites do ambiente de produção

- **Risco a validar.** O ambiente local não reproduz intermediários HTTP, orçamento de memória, CPU compartilhada ou tempo máximo de requisição do Cloud Run. Um arquivo grande ou vários segmentos em /tmp podem exceder o orçamento da instância. A causa de erros no serviço real continua em aberto.
- **Plano.** Medir RAM de base, pico por processo, volume temporário e tempo em fila por perfil. Ajustar limites de concorrência e retenção com margem. Confirmar streaming progressivo no caminho completo. Se necessário, limitar o volume em memória e externalizar apenas segmentos reutilizáveis com isolamento e expiração.
- [ ] **Aceite.** Testar arquivo acima de 32 MiB, Range inicial, aberto, final e busca longa pela URL de homologação. Confirmar chegada do primeiro bloco antes do fim da origem, corpo íntegro, ausência de truncamento, OOM, reinício ou timeout. Documentar memória, CPU, concorrência, protocolo e duração usados.

### P0.4a · Reproduzir os bytes originais do Drive

- **Problema observado.** O proxy já entregava 206 em leituras normais, abertas e por sufixo. O 416 observado perdia Content-Range. A seleção antecipada por extensão podia desviar o arquivo para conversão antes de verificar a capacidade real do navegador.
- **Causa e intervenção.** [google-drive](src/lib/google-drive.ts), [player-utils](src/lib/player-utils.ts), Cinema e rotas usam o ticket para abrir o stream original imediatamente. Para MP4/WebM o probe pode aguardar 750 ms. Evitar conversão especulativa. O servidor busca `files.get?alt=media` com OAuth e encaminha bytes. O navegador recebe uma URL do REPLAY. Há custo de tráfego no servidor mesmo sem recodificar.
- **Evidência.** Três intervalos comparados byte a byte passaram em ambos os modos. Na referência de 18.648.889 bytes, bytes=0-99 deve retornar 100 bytes, bytes=500000- deve retornar 18.148.889 e bytes=-128 deve retornar 128.
- [ ] **Aceite final.** Com Drive autenticado, gravar waterfall sanitizado. Exigir 206 e Content-Range exatos, HEAD sem corpo e 416 com `bytes */N` para início além de N. Testar origem sem Range, redirecionamento, interrupção e 403/429. Para mídia compatível, comprovar primeiro quadro sem esperar o probe e zero processos de conversão de vídeo. Distinguir FFprobe de FFmpeg.

### P0.4b · Remux e áudio sem perda desnecessária

- **Problema.** Um MKV pode conter vídeo H.264 perfeitamente reproduzível em MP4. Reprocessar todos os pixels aumenta espera, CPU e perda de qualidade. O custo real em contas Google ainda precisa ser quantificado.
- **Causa e intervenção.** A decisão anterior agrupava incompatibilidade do contêiner e do codec. O plano atual tenta o original, copia H.264 yuv420p/yuvj420p compatível em MP4 fragmentado, preserva AAC quando possível e converte apenas áudio incompatível. Em outra réplica, obter metadados antes da decisão. Considerar a capacidade HEVC do cliente.
- **Evidência.** A comparação de hash da faixa H.264 extraída antes e depois do remux coincidiu nos dois modos. O arquivo inteiro muda de contêiner e por isso pode ter hash diferente.
- [ ] **Aceite final.** Exercitar MKV H.264/AAC, H.264/AC-3, HEVC, AV1, VP9, 10 bits e áudio múltiplo. Confirmar a rota escolhida, hash da faixa copiada, áudio audível, sincronia, seleção de idioma e retorno à posição anterior após troca. Não apresentar erro de autorização como codec incompatível.

### P0.4c · HLS adaptativo e fMP4

- **Problema.** Um perfil fixo não acompanha quedas de banda. Uma lista com duração incorreta no fim do episódio prejudica a última busca. Transferir o motor HLS para usuários de reprodução direta aumenta o custo de abertura.
- **Intervenção.** Playlist mestre com duas variantes, segmentos TS de 3 s e duração residual no último segmento. O perfil de compatibilidade reduz resolução e bitrate. Usar HLS nativo quando disponível e carregar hls.js sob demanda para MSE. O fluxo fMP4 de remux é separado das playlists TS.
- **Evidência.** A origem simulada serviu master, playlists dos dois níveis e segmentos com 200. A busca chegou ao segmento 36. A troca automática sob limitação de banda segue aberta.
- [ ] **Aceite final.** Reproduzir com banda alta, reduzir abaixo do perfil alto, recuperar e repetir em Chromium e Safari. Inspecionar qualidade carregada e tempo de buffer. Exigir troca sem reinício, alinhamento de timestamps e quadros-chave, duração total correta, fim do episódio sem loop e ausência de processo interrompido por troca de variante. Validar anúncios BANDWIDTH frente aos picos reais.

### P0.4d · Busca fria, buffer e retomada

- **Problema observado.** No player isolado inicial, a busca HLS de 108 s fora do buffer demorou 2.423 ms. A seguinte, para 109 s, levou 244 ms. No fMP4 iniciado em 63 s, pedir mais 3 s no elemento retornou perto de zero. Isso mostra uma limitação do elemento isolado. A precisão da retomada no Cinema precisa de teste próprio.
- **Causa e plano.** A busca fria inicia trabalho no servidor. Um stream fragmentado iniciado no meio do arquivo tem tempo local próprio. Usar o início efetivo do servidor, inclusive desvio de quadro-chave, para calcular o relógio absoluto. Reutilizar intervalos disponíveis, abortar trabalhos obsoletos, agrupar arrastos rápidos e aplicar apenas a última intenção. Não gravar zero na biblioteca enquanto a mídia estiver recarregando.
- **Evidência posterior.** Amostra isolada com os mesmos destinos, em milissegundos. O evento playing serve como referência de início, separado da medição do primeiro quadro renderizado.

| Modo | Caminho | Até playing | Busca fria 108 s | Busca seguinte 109 s |
|---|---|---:|---:|---:|
| Desenvolvimento | Direto | 856 | 245 | 164 |
| Desenvolvimento | HLS | 2.091 | 1.101 | 57 |
| Produção local | Direto | 575 | 409 | 165 |
| Produção local | HLS | 1.558 | 1.111 | 58 |

Sob carga compartilhada, a busca HLS fria também chegou a 3.337 ms em desenvolvimento e 1.934 ms em produção local. Uma amostra por cenário não estabelece melhoria percentual ou p95.

- [ ] **Aceite.** Registrar buffered, seekable, seeking, seeked, playing, primeiro quadro e tempo absoluto. Repetir em 0, 63, 108, 109 s e perto do fim, com pausa, arrasto contínuo, volta rápida, troca de qualidade, fechamento e reabertura. Meta proposta de erro absoluto até 1 s na retomada. Para remux com GOP longo, decodificar do ponto anterior até o alvo quando necessário. Nenhum retorno involuntário a zero, áudio duplicado ou espera sem saída.

### P0.4e · Legendas externas e embutidas

- **Problema e evidência.** Uma legenda externa SRT apareceu no Cinema e a faixa SubRip do MKV produziu WebVTT de 80 bytes com 200. Esses casos não cobrem legendas gráficas, estilos ASS ou troca de idioma durante busca.
- **Causa e plano.** A extração de texto pode depender de outro processo, sofrer fila e concluir depois de uma troca de episódio. Manter extração independente do vídeo, priorizar o trecho atual, cancelar a faixa antiga, respeitar Retry-After e evitar duplicação de cues. Distinguir texto, ASS com perda potencial de estilos e imagem PGS/VobSub. Oferecer alternativa explícita quando for necessário renderizar ou gravar legendas no vídeo.
- [ ] **Aceite.** Testar SRT, VTT, ASS, caracteres acentuados e japoneses, arquivo inválido, faixa externa ausente, duas faixas embutidas, desligar e religar, deslocamento manual e busca. Conferir a fala de referência antes e depois do salto. Nenhuma legenda do episódio anterior, interrupção do áudio ou conversão de vídeo provocada por texto compatível.

### P0.4f · Tentativas automáticas e recuperação remota

- **Problema.** Uma falha recuperável pode aparecer como erro definitivo ou reiniciar o mesmo caminho indefinidamente. O 401 entre réplicas e os 502 concorrentes eram gatilhos reproduzíveis. A frequência dos demais erros no Drive real é desconhecida.
- **Causa e intervenção.** O orçamento de tentativas precisa sobreviver a uma nova montagem da fonte. O Cinema restringe a reinicialização do contador ao novo episódio ou à tentativa manual. Separar indisponibilidade da rede, autenticação, mídia incompatível e recurso ausente. Aplicar recuo limitado com cancelamento e preservar posição, volume e legenda.
- [ ] **Aceite.** Simular desconexão, conexão sem progresso, 401, 403, 404, 429, 503 e falha de decodificação. Verificar sequência de tentativas na rede, respeito ao Retry-After, uma única ação principal contextual e zero novos pedidos após fechar. Falha de rede não deve, sozinha, disparar transcodificação. Confirmar que pausar voluntariamente não aciona recuperação.

## 4. P1 · Experiência e ergonomia

### P1.1a · Recuperar um arquivo local inválido

- **Problema e causa.** Repetir a leitura de um arquivo corrompido mantém a mesma falha. O Cinema precisava devolver o controle ao seletor de arquivos do modal.
- **Intervenção e evidência.** [AnimeWatchDriveModal](src/components/AnimeWatchDriveModal.tsx) e Cinema oferecem escolha de outro arquivo. Nos dois modos, em 1024 × 768 escuro, abrir MP4 inválido, substituir por um válido e carregar legenda levou a primeiro quadro e reprodução.
- [ ] **Aceite.** Repetir em ambos os temas, cancelar o seletor e tentar novamente pelo teclado. Confirmar foco, mensagem localizada e duração correta. Liberar URLs temporárias e listeners ao trocar ou fechar. O arquivo defeituoso não pode sobrescrever o progresso salvo.

### P1.1b · Busca local, bibliotecas e foco

- **Problema e causa.** Uma falha de provedor podia parecer ausência de resultados. Trocas de tela perdiam contexto de teclado. O fluxo precisava distinguir falha remota, consulta sem correspondência e biblioteca vazia.
- **Intervenção e evidência.** [SpotlightPalette](src/components/SpotlightPalette.tsx) sinaliza busca local quando a consulta remota falha. [App](src/App.tsx) e [GameDetailView](src/components/GameDetailView.tsx) coordenam o foco. Com 503 simulado, o fluxo local foi exercitado. Os registros mostram H1 na entrada e game-card-1 na volta em ambos os modos.
- [ ] **Aceite.** Em jogos e anime, testar Ctrl/Cmd+K, digitação, setas, Enter, Escape e Tab nos dois sentidos. Manter consulta, filtros, posição de rolagem e foco ao voltar. Se o item sumiu, focar um destino lógico. Garantir que respostas antigas não substituam a busca atual. Diferenciar modo offline, erro e ausência de resultados com uma ação útil para cada situação.
- [ ] **Estados da biblioteca.** Testar primeira abertura, coleção vazia, lista populada, favoritos, ordenação, filtros sem resultados, detalhe, seletor de episódio e continuar assistindo. Verificar ação de limpar filtros, feedback de salvamento e persistência após atualizar.

### P1.1c · Importação, exportação e mensagens

- **Problema observado.** O diálogo em inglês exibia “Nenhum registro encontrado no arquivo” em português. O arquivo válido chegava à prévia de um jogo.
- **Causa e intervenção.** [import-export](src/lib/import-export.ts) produzia texto sem considerar o idioma da interface. A alteração usa código de erro estável e idioma fornecido pelo [diálogo](src/components/ImportExportDialog.tsx). Oito testes focados passaram.
- [ ] **Aceite.** Cobrir arquivo e editor, JSON e CSV, cabeçalho ausente, linhas inválidas, duplicatas e mistura de jogos/anime. Conferir os idiomas disponíveis, linha ou campo com problema, prévia e total. Cancelar sem gravar. Com perfil descartável, importar, exportar, reimportar e conferir contagem, progresso e ausência de duplicação.

### P1.1d · Controles de Cinema e abertura estimada

- **Problema e causa.** Um salto relativo fixo podia avançar além da abertura ou do fim. A exibição simultânea de vários avisos sobre o vídeo competia pela atenção.
- **Intervenção.** [useCinemaChapters](src/hooks/useCinemaChapters.ts) e Cinema priorizam capítulos reais. Sem capítulo, identificar a estimativa, restringir a oferta ao início de vídeos longos e usar destino absoluto de 85 s. Reduzir sobreposição de mensagens.
- [ ] **Aceite.** Testar vídeos de 30, 126, 299, 300 e 1.440 s, com e sem capítulos. Sem estimativa para vídeos abaixo de 300 s. Conferir o limite inicial de 45 s e o alvo aos 85 s. Um capítulo explícito prevalece. Testar espaço, setas, volume, tela cheia, Escape e menus. Atalhos globais devem respeitar campos de texto. Controles não podem desaparecer enquanto houver foco ou menu aberto.

### P1.2a · Estabilidade de layout e capas

- **Problema e causa.** A estrutura de carregamento e a capa final usavam medidas distintas. A estante estreita competia por largura com a navegação. Capas remotas ausentes expunham o fallback com frequência no ambiente de teste.
- **Intervenção.** [CSS](src/index.css), App e GameDetailView compartilham a grade e proporção 2:3. [ContinueShelf](src/components/ContinueShelf.tsx) ajusta a largura disponível e [GameCover](src/components/GameCover.tsx) usa título e metadados neutros.
- **Evidência.** Com carregamento atrasado, posição e tamanho coincidiram nas oito combinações de ambiente, tema e largura. Em 1440 × 900, x=329, y=156 e 246 × 369. Em 1024 × 768, x=290, y=116 e 196 × 294.
- [ ] **Aceite.** Repetir com imagem válida, lenta, ausente e título longo. Conferir alinhamento de barra lateral, barra superior, cabeçalho, grade e estante. Verificar redimensionamento contínuo e zoom. Exigir mesma geometria entre skeleton e capa, nenhuma rolagem horizontal involuntária e ações acessíveis em 1024 px. Medir CLS da página separadamente.

### P1.2b · Transparência e legibilidade

- **Problema e causa.** Com Reduzir Transparência ativo, 23 elementos ainda aplicavam backdrop-filter. Regras locais de botões e camadas de borda escapavam do tratamento global.
- **Intervenção e evidência.** O CSS adicionou superfícies opacas e desativou os filtros remanescentes no fluxo medido. A contagem caiu para zero em ambos os modos no cenário de 1024 px escuro.
- [ ] **Aceite.** Inspecionar estilos computados também em menus, popovers, configurações, importação e Cinema, nos dois temas. Em modo reduzido, exigir zero blur de fundo e legibilidade independente da capa. Em modo normal, reservar vidro funcional à navegação e controles. Manter cards, notas e conteúdo sem vidro decorativo, conforme [AGENTS.md](AGENTS.md).

### P1.2c · Acessibilidade e preferências

- **Problema e causa.** A varredura preliminar encontrou divergência entre texto visível e nome acessível em Spotlight, perfil e capas. Iniciais, atalhos e metadados decorativos competiam com o rótulo principal.
- **Intervenção.** [Toolbar](src/components/Toolbar.tsx) e GameCover ajustaram nomes e elementos decorativos. A varredura automatizada posterior continua pendente.
- [ ] **Aceite.** Repetir axe em bibliotecas, detalhes, diálogos e player. Verificar manualmente VoiceOver/Safari, ordem e anel de foco, leitura dos botões, anúncio de erros, Escape e retorno ao disparador. Sem foco em fundo de modal. Exigir conformidade [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/), incluindo contraste de texto comum de 4,5:1 e de texto grande de 3:1.
- [ ] **Configurações.** Em [SystemSettingsDialog](src/components/SystemSettingsDialog.tsx), trocar aparência clara, escura e do sistema, idioma, movimento e transparência aplicáveis. Verificar efeito imediato, persistência, reabertura e isolamento entre perfis conforme o escopo de cada preferência.

## 5. P2 · Acabamento e proteção contra regressões

### P2.1 · Revisão visual, movimento e estados

- **Risco.** Uma captura estática não comprova continuidade de movimento, contraste em todas as capas ou resposta ao teclado. Não havia referências visuais aprovadas para concluir a comparação.
- **Plano.** Manter tipografia do sistema, cinzas neutros, azul para seleção, foco e ação primária. Reusar tokens de espaço, raio, sombra e materiais. Revisar entrada e saída de detalhe, troca entre bibliotecas, menus, Spotlight, diálogos, carregamento e controles do player. Evitar salto de escala e troca brusca de conteúdo. Reduzir movimento sem atrasar a ação.
- [ ] **Aceite.** Gravar transições normais e com prefers-reduced-motion. Conferir que interação rápida interrompe animações antigas, não duplica ações nem deixa camadas invisíveis bloqueando cliques. Inspecionar hover, pressionado, selecionado, foco, desabilitado, vazio, carregando, erro e sucesso. Usar capas locais determinísticas, dados sintéticos e fontes estáveis. Aprovar capturas de referência antes de ativar comparação automática.

### P2.2a · Custo de carregamento

- **Problema e causa.** O módulo do Cinema incluía hls.js mesmo na reprodução direta. A correção de inicialização também concentrou código no pacote principal.
- **Evidência.** O arquivo do Cinema passou de 755,79 kB para 178,28 kB, ou de 231,52 para 52,52 kB com gzip. O arquivo principal da última build medida tinha 1.271,84 kB, 377,60 kB com gzip. Comparar o total da rota com o total anterior. A redução de um arquivo não equivale à economia total do aplicativo.
- [ ] **Plano e aceite.** Registrar waterfall de cache frio e quente, JS transferido e executado, tarefas longas, LCP, INP e CLS. Confirmar ausência de download de hls.js antes de precisar dele. Investigar importações estáticas e dinâmicas duplicadas, incluindo ProfileSwitcherModal. Separar recursos por fluxo apenas quando houver ganho medido. Repetir P0.1 após qualquer mudança. Definir orçamento versionado por rota após medir uma base estável.

### P2.2b · CI, evidências e decisão de publicação

- **Lacuna.** Os scripts iniciais cobrem montagem e parte da mídia. Ainda falta uma execução única e reproduzível do candidato e uma barreira de publicação.
- [ ] Criar workflow de PR e execução manual com Node 24, Bun e lockfile congelado, FFmpeg/FFprobe, PostgreSQL descartável, Python, Playwright e Chromium. Fixar versões relevantes e registrar o SHA.
- [ ] Executar tipos, testes unitários, build, inicialização nos dois modos, scripts de navegador e mídia, imagem Docker, verificações de acessibilidade e comparação visual após aprovação das referências.
- [ ] Em falha, publicar somente dados sintéticos e sanitizados, captura, erro, etapa e tempos. Excluir credenciais, cookies, tickets, URLs privadas e conteúdo da biblioteca. Demonstrar que uma falha deliberada em teste isolado bloqueia a verificação.
- [ ] Separar testes de homologação com credenciais de workflows de PRs externos. Exigir aprovação explícita para publicação. Liberar gradualmente, acompanhar erros e voltar à última imagem saudável se aparecer regressão. Preservar compatibilidade de dados no retorno.

## 6. Roteiro reproduzível para a próxima sessão

### Preparação

Ler AGENTS.md e as habilidades relevantes de .agents/skills antes de alterar código. Usar o navegador integrado se disponível. Registrar qualquer fallback. Usar perfis descartáveis. Conferir versões e segredos por presença, sem imprimir valores. Executar da raiz do repositório em Bash.

```bash
git rev-parse HEAD
node --version
bun --version
ffmpeg -version
ffprobe -version
bun install --frozen-lockfile
npm run lint
node_modules/.bin/tsx --test --test-concurrency=3 $(find src server -name '*.test.ts' | sort)
npm run build
```

Usar Python com Playwright e Chromium instalados. Em terminais separados, iniciar os dois servidores depois do build. Reiniciar ambos após mudanças no servidor. Recriar a distribuição antes de validar produção.

```bash
PORT=3100 npm run dev
```

```bash
PORT=3101 NODE_ENV=production npm start
```

Em outro terminal, conferir as duas respostas e executar [browser-smoke.py](scripts/browser-smoke.py).

```bash
curl -fsS http://localhost:3100/api/media/ready
curl -fsS http://localhost:3101/api/media/ready
python3 scripts/browser-smoke.py http://localhost:3100 http://localhost:3101 --rounds 5
```

### Banco e testes de mídia

Para réplicas reais, configurar SQL_HOST, SQL_USER, SQL_PASSWORD e SQL_DB_NAME, além da mesma REPLAY_MEDIA_KEY de 64 dígitos hexadecimais em todas as instâncias. Gerar 32 bytes aleatórios e guardar em gerenciador de segredos. A inicialização usa a tabela replay_media_tickets. Verificar permissões de criação e acesso. Planejar rotação da chave e reemissão de tickets. REPLAY_MEDIA_METRICS=1 habilita diagnóstico opcional. Consultar [.env.example](.env.example).

Executar [check-media.py](scripts/check-media.py) apenas com variáveis SQL apontando para banco descartável. O script gera a própria chave temporária, cria mídia sintética de 12 s, usa [media-origin.mjs](scripts/media-origin.mjs) e inicia processos próprios nas portas 3141 e 3142. Verifica Range, probe após reinício e solicitações frias em lotes. Não substitui a matriz de codecs, testes manuais ou homologação real.

```bash
python3 scripts/check-media.py
docker build -t replay-verificacao .
docker run --rm -p 3102:3000 -e PORT=3000 replay-verificacao
```

Em outro terminal, conferir o serviço empacotado e repetir a montagem.

```bash
curl -fsS http://localhost:3102/api/media/ready
python3 scripts/browser-smoke.py http://localhost:3102 --rounds 5
```

### Matriz de validação e registro

| Dimensão | Cobertura exigida |
|---|---|
| Ambiente | Desenvolvimento, build local, imagem final e homologação Cloud Run com duas ou mais instâncias |
| Interface | 1440 × 900 e 1024 × 768, claro e escuro, teclado e ponteiro, transparência e movimento reduzidos |
| Fluxos | Jogos, anime, detalhes, busca, importação/exportação, configurações, arquivo local, Drive e Cinema |
| Mídia | MP4 direto, MKV remux, áudio convertido, vídeo convertido, HLS nativo e MSE, faixas externas e embutidas |
| Rede e carga | Cache frio e quente, banda variável, offline, retomada, erros de autorização, 4/8/16 simultâneas, saturação e reinício |
| Instrumentação | Console, waterfall, bytes, status, motivo de fallback, tempos, memória, processos, fila, capturas e foco |

Para cada execução, registrar SHA, ambiente, navegador e versão, arquivo sintético, caminho escolhido, condição de rede, resultado esperado e obtido. Marcar passou, falhou ou bloqueado com motivo. Os testes focados anteriores registraram 39 aprovações na etapa de mídia e 8 na de importação. A suíte completa no SHA final segue pendente.

Medir primeiro quadro desde a intenção de reproduzir, tempo de busca até quadro no alvo, erro absoluto da retomada, tempo em espera dividido pelo tempo assistido, taxa de erro por início e conversões por tipo de mídia. Separar pausas voluntárias e espera de busca do buffering involuntário. Registrar tamanho da amostra, mediana e p95 por cenário com repetições suficientes e carga comparável. Definir limites de publicação com a equipe após a primeira série controlada.

**Condição para encerrar o plano.** Vincular cada caixa a uma execução do SHA candidato, guardar evidências sanitizadas no PR ou no CI e registrar qualquer risco aceito, responsável e decisão. Não declarar paridade de produção com base apenas na origem simulada. Manter o PR em rascunho até concluir a revisão dos P0.

## 7. Plano aprovado para o aplicativo nativo

Esta fila tem numeração própria. Use o prefixo **Nativo** ao atribuir missões para evitar confusão com os itens web das seções 1–6. A referência inicial é a main bafe20c. A release pública v1.4.0 (210441e) e builds posteriores exibiam o mesmo número. A captura da mensagem de configuração corresponde ao texto da release. Registrar o SHA do pacote antes de concluir que o usuário está executando uma determinada revisão.

### Objetivo e arquitetura

Hoje o Tauri exibe o Cinema em WebView. Para arquivos do Drive, o elemento de vídeo usa o serviço do REPLAY com tickets, Range e, quando necessário, remux ou transcodificação. O sucesso da compilação não comprova login, acesso ao Drive ou reprodução. O objetivo é reduzir o caminho entre a origem e o primeiro quadro, mantendo a interface React e o player web disponível.

O caminho proposto para desktop é Drive → leitor local em Rust com acesso parcial autenticado → cache em SSD → libmpv com aceleração de hardware quando disponível → superfície de vídeo integrada ao Cinema. Avaliar libmpv em uma prova de conceito antes de assumir dependência, distribuição ou desempenho. Manter o caminho atual como alternativa recuperável. O backend permanece disponível para sincronização e funções online. Android e iOS exigem autenticação e integração específicas.

### Nativo P0.1 · Login Google no aplicativo instalado

**Falha e causa.** O pacote público tentava autenticar dentro da WebView e indicava um guia de desenvolvimento ao usuário. O desktop atual já tem um comando Rust que abre o navegador do sistema e recebe credenciais por loopback. A página dependia de módulos remotos do Firebase inclusive para habilitar o cancelamento. Verificar cada fronteira separadamente.

- [ ] Instalar a release e o candidato em perfis limpos. Registrar sistema, arquitetura, versão, SHA, origem do pacote e idioma. Reproduzir primeiro em Linux e validar também o Mac da captura e Windows.
- [ ] Usar o navegador padrão e o SDK empacotado, validar origem e estado de uma única tentativa e concluir a sessão no Firebase dentro do aplicativo. Separar o login da concessão de leitura do Drive. Nunca armazenar o token do Drive em logs, URLs ou arquivos de evidência.
- [ ] Confirmar domínio autorizado, provedor Google habilitado, conectividade e configuração do backend do pacote. Tratar navegador indisponível, popup bloqueado, rede ausente, recusa, cancelamento, repetição e expiração. Oferecer nova tentativa, mensagem localizada e biblioteca local.
- [ ] Com consentimento do titular, entrar com conta real no navegador, retornar ao aplicativo, conferir perfil, conectar o Drive, listar uma pasta de teste e reproduzir um episódio. Reabrir, verificar sessão e renovação de autorização quando necessária, sair e confirmar isolamento ao trocar de conta. Testar callback inválido e ausência de vazamento em logs.

**Aceite.** Anexar evidência sanitizada do percurso completo com o executável instalado. Testes simulados, abertura do navegador ou build verde cobrem apenas etapas. Registrar bloqueios externos explicitamente. Este item tem prioridade sobre mudanças de versão e reprodução.

### Nativo P0.2 · Versão, instaladores e atualização

- [ ] Unificar versão em package.json, Cargo, Tauri, instalador e metadados. Mostrar versão e revisão na tela Sobre e identificar builds de teste separadamente. Impedir publicação de conteúdo diferente com o mesmo número.
- [ ] Produzir pacotes para macOS, Windows e Linux com arquitetura, SHA e digest rastreáveis. Separar artefatos de CI das releases assinadas. Verificar assinatura, atualização e retorno à versão anterior, preservando perfis, biblioteca e progresso.
- [ ] Instalar do zero e atualizar a partir da release pública. Repetir P0.1 nos pacotes distribuíveis e comprovar que todos exibem a revisão correta. Publicação depende de aprovação própria.

### Nativo P0.2a · Atualização automática pelo aplicativo

**Objetivo.** Depois de uma instalação inicial, receber atualizações confiáveis sem visitar o GitHub. Priorizar Windows, incluindo a cópia instalada pelo instalador personalizado. Executar depois do login e do teste de atualização do #44 e antes de retomar P0.3. Trabalho independente pode prosseguir se o login estiver bloqueado.

**Diagnóstico inicial.** Em 7a7fb73, src/hooks/useAppUpdater.ts já consultava o updater do Tauri ao abrir o app e oferecia download e instalação. src-tauri/tauri.conf.json ainda tinha uma chave pública provisória e apontava para latest.json, ausente na release v1.4.0. Conferir novamente a configuração efetiva, os pacotes e o workflow .github/workflows/release-updater.yml antes de implementar.

- [ ] **Distribuição.** Oferecer Estável por padrão e Testes por adesão explícita em Ajustes. Para cada canal, servir via HTTPS um manifesto compatível com Tauri e pacotes assinados por sistema e arquitetura. Promover apenas candidatos aprovados. Não consumir artefatos temporários de PRs nem embutir tokens do GitHub. Garantir versões SemVer crescentes e imutáveis, sem downgrade automático ao sair do canal de testes.
- [ ] **Confiança e migração.** Incorporar a chave pública real, proteger a chave privada no ambiente de release e bloquear publicação com chave provisória, versão divergente ou assinatura inválida. Documentar rotação, assinatura de código das plataformas e uma instalação manual inicial para quem não possui a chave confiável. Publicar o manifesto só depois de validar todos os arquivos referenciados. Exigir aprovação antes de publicar.
- [ ] **Experiência.** Consultar na abertura e periodicamente, sem bloquear a biblioteca. Oferecer verificação manual, controle de download automático, notas, versão, canal e progresso. Separar download de instalação se necessário. Instalar ao sair ou com a ação “Reiniciar e atualizar”. Permitir adiar. Nunca fechar o Cinema, interromper sincronização ou perder alterações. Localizar em português, inglês e japonês.
- [ ] **Recuperação.** Tratar rede ausente, download interrompido, espaço insuficiente, assinatura incorreta e falha de instalação. Evitar tentativas em sequência. Manter a versão funcional ou oferecer recuperação assinada. Preservar login, biblioteca, perfis, progresso e mídia offline. Garantir uma única instalação, com atalhos e desinstalador apontando para o executável atualizado.
- [ ] **Verificação.** Em CI isolada, instalar A pelo instalador personalizado e repetir por NSIS. Servir B assinada com chave exclusiva de teste. Verificar detecção, download, adiamento durante um episódio, reinício e revisão B em Ajustes sem recarga manual. Repetir sem atualização e com pacote adulterado, canal errado, versão anterior, falta de rede e interrupção. Comprovar que A continua utilizável em caso de rejeição. Validar macOS e Linux nos formatos suportados, registrando limitações de distribuição e permissões.

**Aceite.** Anexar ao PR evidências da atualização completa sem navegador ou download manual, versão e revisão antes e depois, hash, canal, sistema e resultado dos testes de falha. Distinguir validação local com chaves de teste da ativação em produção. Não marcar concluído com base apenas em compilação ou consulta ao manifesto.

### Nativo P0.3 · Prova de reprodução direta

- [ ] Após P0.1, comparar a mesma mídia pelo caminho web e por um protótipo Rust/libmpv isolado. Avaliar licença das compilações e codecs, empacotamento, APIs de renderização e aceleração por sistema. Documentar decisão e custo de manutenção antes da adoção.
- [ ] Ler o Drive com autorização mínima, Range, cancelamento e renovação limitada. Validar 206, 416, expiração, 429/503 e Retry-After. Evitar credenciais em argumentos de processo. Impedir que comandos do frontend leiam URLs ou arquivos arbitrários.
- [ ] Cobrir MP4, MKV, H.264, HEVC, 10 bits, áudio múltiplo, ASS/SSA e SRT. Registrar decodificador real, CPU, GPU, RAM, bytes do servidor, falhas e consumo de rede. Confirmar ausência de transcodificação no servidor nos casos compatíveis.
- [ ] Comparar partidas e buscas frias e quentes com condições repetíveis, incluindo banda variável. Registrar amostra, mediana e p95 até o quadro exibido e proporção de buffering. Adotar o motor apenas com ganho demonstrável, compatibilidade e sincronia preservadas. Caso contrário, manter o caminho anterior e registrar a decisão.

### Nativo P0.4 · Cache local e buffering

- [ ] Implementar leitura por intervalos, priorizar o ponto solicitado, consolidar pedidos iguais e cancelar leituras obsoletas. Ajustar leitura adiantada à banda, RAM e espaço em disco. Evitar baixar o episódio inteiro para iniciar.
- [ ] Separar conta, arquivo e revisão. Validar integridade e escritas atômicas. Definir limite ajustável, descarte LRU, limpeza manual e tratamento de revogação, logout, disco cheio e interrupção do processo.
- [ ] Verificar com rede limitada, busca repetida e pouca memória. Exigir reutilização dos bytes válidos, zero exposição entre contas, respeito ao limite e retomada sem perda de progresso. Comparar com a medição de P0.3.

### Nativo P0.5 · Integração com Cinema

- [ ] Usar uma interface comum de reprodução com eventos de duração, posição, buffer, erro e fim. Integrar vídeo, escala, tela cheia, áudio, velocidade, legendas, capítulos, atalhos, próximo episódio, acessibilidade e retomada. Preservar o player web.
- [ ] Ao falhar a inicialização do motor, oferecer recuperação no caminho existente mantendo a posição e sem áudio duplicado. Liberar decodificador, arquivos, rede e bloqueio de tela ao fechar.
- [ ] Executar a matriz da seção 6 em desktop e web. Verificar foco, redimensionamento, monitores com escalas diferentes, movimento reduzido e erro absoluto de retomada de até 1 s. Anexar comparação de desempenho e capturas reais.

### Nativo P1.1 · Offline e preparação do episódio seguinte

- [ ] Após P0.4 e P0.5, oferecer download explícito com progresso, pausa, cancelamento, retomada e remoção. Mostrar uso de disco e respeitar permissões do Drive e preferências de rede.
- [ ] Preparar o próximo episódio apenas com folga de banda e espaço, sem disputar recursos com a reprodução atual. Cancelar ao trocar de série, perfil ou rede.
- [ ] Validar reprodução em modo avião após reinício, arquivo parcial, espaço insuficiente, alteração de origem e acesso por outro perfil. Medir tempo entre episódios e impacto no buffer atual.

### Nativo P1.2 · Automação do aplicativo instalado

- [ ] Começar com o roteiro manual de P0.1. Criar jobs por plataforma que instalem os pacotes gerados em perfil limpo, abram o aplicativo e exercitem login, cancelamento, troca de perfil, reprodução, busca e saída. Validar também atualização sobre a versão pública.
- [ ] Usar origem e identidade sintéticas em PRs. Manter verificação com provedor real em ambiente protegido e consentimento interativo do titular. Não contornar MFA ou publicar credenciais, dados de conta e mídia privada.
- [ ] Associar resultados a sistema, pacote, digest e SHA. Demonstrar que uma regressão no retorno do navegador bloqueia a verificação. Separar build, execução instalada, login real e publicação no relatório.

**Regra de avanço.** Cada etapa tem PR próprio, evidências reproduzíveis e critérios acima. Registrar o que passou e o que falta antes de iniciar a próxima dependência. Não contabilizar autenticação real ou plataforma ausente como aprovada.

### Registro de execução da fila nativa · candidato 1.4.1

Ordem de revisão **#36 → #37 → #38 → #39 → #40 → #41 → #42**. As PRs dependem da anterior. Os critérios acima permanecem abertos até a validação completa. Não publicar este candidato. O leitor e o offline são experimentais, habilitados no frontend com `VITE_NATIVE_MEDIA=1` antes do build.

| PR | Evidência obtida | Validação restante |
|---|---|---|
| [#36](https://github.com/takaokensei/replay/pull/36) | Linux instalado, navegador externo, callback inválido, cancelamento e repetição | HTTP 403 do ambiente no domínio Google. Falta conta real, Firebase, Drive, reabertura, logout e troca de conta nas três plataformas. |
| [#37](https://github.com/takaokensei/replay/pull/37) | Atualização local Linux 1.4.0 → 1.4.1 f562fbe9 com dependências em prefixo isolado. Revisão visível em Ajustes. Tag divergente rejeitada. | Assinatura, atualização distribuída e rollback. A troca de tema encerrou o processo no WebKitGTK realocado em Xvfb. Repetir em Linux padrão. |
| [#38](https://github.com/takaokensei/replay/pull/38) | Leitor Rust e [ensaio do decodificador](docs/native-media.md) com MP4 e MKV sintéticos. | Medições de apresentação e rede reais. Sem aprovação para distribuir libmpv. |
| [#39](https://github.com/takaokensei/replay/pull/39) | Blocos de 1 MiB, limite de 512 MiB, descarte, isolamento e recuperação de corrupção testados. | Ajuste pelo usuário, limpeza no logout, invalidação durante reprodução, pressão de disco e leitura antecipada adaptativa. |
| [#40](https://github.com/takaokensei/replay/pull/40) | HTTP local com HEAD, 206 entre blocos, 416 e caminho inválido. Cinema e teclado com vídeo local em dev e produção. | MP4 ainda pede ticket para metadados e recuperação. Validar Drive, posição no fallback, busca e codecs em cada WebView. |
| [#41](https://github.com/takaokensei/replay/pull/41) | Um MP4 por série, perfil e conta em OPFS. Chromium retomou 4.194.314 bytes sintéticos após interrupção sem repetir o primeiro bloco em dev e produção. | Modo avião após reinício, cotas e revogação reais. Preparação do próximo episódio limitada ao ticket. |
| [#42](https://github.com/takaokensei/replay/pull/42) | Teste de origem do callback com TCP local e automação de instalação por plataforma. | Confirmar jobs e automatizar interação instalada, atualização e perfil. Login real requer consentimento interativo. |

Repetir com `node scripts/check-version.mjs v1.4.1`, `npm run lint`, `npm run build`, `node scripts/build-desktop-auth.mjs`, `cargo test --locked --release --manifest-path src-tauri/Cargo.toml --lib --features tauri/custom-protocol` e `python3 scripts/check-cinema-space.py http://localhost:3101 http://localhost:3102` com os dois servidores em execução. A matriz visual web de Ajustes cobre claro e escuro em 1440×900 e 1024×768. Não há baseline aprovada.

### Continuação da fila nativa · verificação de 2 de janeiro de 2027

A #43 corrigiu a troca de tema no WebKitGTK. A #44 continua a pilha no Windows. As PRs #45–48 e #50 são paralelas sobre a #44. A #52 depende da #47. Cada link de CI abaixo identifica a execução conferida, sem presumir que as demais branches já incorporam a correção. Os critérios de aceite de conta real e distribuição permanecem abertos.

| PR e CI | Resultado observado | Próxima verificação |
|---|---|---|
| [#44](https://github.com/takaokensei/replay/pull/44) | [CI](https://github.com/takaokensei/replay/actions/runs/53280760623) e [Windows](https://github.com/takaokensei/replay/actions/runs/53280755580) passaram. A rota excluída do fallback Workbox da 1.4.0 mostrou 1.4.1 · 5ca411f9 na primeira abertura. Atalho, preferência inicial e cancelamento conferidos. Cookies e biblioteca sintéticos preservados em Chromium. | Instalação gráfica, sessão autorizada, biblioteca e progresso após reabrir. |
| [#45](https://github.com/takaokensei/replay/pull/45) · [CI](https://github.com/takaokensei/replay/actions/runs/53277279479) | Cache e retomada. A PR registra 11 testes Rust isolados sem os comandos Tauri. Três leituras concorrentes e uma reabertura usaram uma leitura da origem sintética. | Testar no instalado limites de disco, revogação com cache quente, limpeza ao sair e leitura antecipada. |
| [#46](https://github.com/takaokensei/replay/pull/46) · [CI](https://github.com/takaokensei/replay/actions/runs/53277360843) | O dono autorizou localhost. SDK empacotado chegou à tela Google sem credenciais. Erros localizados e consentimento separado para Drive. | Com o titular, concluir login, testar persistência, troca de conta e autorização de leitura do Drive. |
| [#47](https://github.com/takaokensei/replay/pull/47) · [CI](https://github.com/takaokensei/replay/actions/runs/53277404409) | Arquivos por episódio, retomada, isolamento e recusa persistida em Chromium com dados sintéticos. | Reiniciar instalado em modo avião e verificar cotas, desempenho e revogação ao reconectar. |
| [#48](https://github.com/takaokensei/replay/pull/48) | [CI](https://github.com/takaokensei/replay/actions/runs/53284744473) e [laboratório Windows x64](https://github.com/takaokensei/replay/actions/runs/53284741810) passaram. Canal estável, chave descartável, instalação personalizada e NSIS de 1.4.1 para 1.4.2. Conferidos hashes, espera pela confirmação, reinício, revisão e preferência inicial. | Chave pública de produção ausente. Manter publicação bloqueada. Testar falhas no instalado, Cinema ativo, macOS e Linux. |
| [#50](https://github.com/takaokensei/replay/pull/50) · [CI](https://github.com/takaokensei/replay/actions/runs/53277594533) | A variável VITE_API_BASE_URL vazia levava à leitura de HTML local. A PR usa o serviço oficial em builds nativos elegíveis e valida JSON. A consulta anterior ao serviço localizou 699 animes. | Conferir no pacote instalado o endpoint, a biblioteca autenticada e sua persistência. |
| [#52](https://github.com/takaokensei/replay/pull/52) · [CI](https://github.com/takaokensei/replay/actions/runs/53278561098) | MP4 local e testes sintéticos de início direto sem esperar metadados. O ticket continua disponível para recuperação. | Medir primeiro quadro, codecs, aceleração e recuperação em até 1 s com Drive real e aplicativo instalado. |

Cloud Run informou FFmpeg e FFprobe indisponíveis. Revalidar a infraestrutura antes dos testes de remux ou transcodificação. Os detalhes de reprodução e os comandos de CI estão em [HANDOFF-REPLAY.md](HANDOFF-REPLAY.md).
