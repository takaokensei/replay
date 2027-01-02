# REPLAY · Prompt de continuidade para o próximo agente

Continue o trabalho no repositório takaokensei/replay. Responda em português brasileiro. Priorize o login Google no app Windows instalado e preserve a biblioteca do usuário. A cota é limitada. Não refaça a auditoria inteira.

## Onde retomar

1. Leia AGENTS.md, PLANO-REPLAY.md seção 7, as skills de depuração e verificação em .agents/skills e os corpos dos PRs. Inspecione git status e preserve alterações locais. O checkout anterior era /workspace/finalmain. Use git fetch origin e verifique a branch remota fix/windows-installer-verification, PR [#44](https://github.com/takaokensei/replay/pull/44). O código da CI antes deste handoff está em 58e604f. A main sozinha não contém os candidatos.
2. Há nove drafts encadeados. Ordem de dependência #36 login → #37 versões → #38 leitor Rust e prova libmpv → #39 cache → #40 Cinema → #41 offline → #42 pacotes e testes → #43 correção de tema no Linux → #44 atualização Windows. Preserve esses PRs, nomes em inglês e convenção de commits. Para trabalho independente reserve caminhos conforme AGENTS.md. Sem force-push, merge ou publicação sem aprovação. Não commite segredos, credenciais, dados do perfil, dumps privados ou binários.
3. O último pedido foi salvar o trabalho no GitHub e preparar a continuidade. O usuário já forneceu captura e hash. Não peça para reinstalar ou apagar o perfil para rediagnosticar.

## Primeiro bloqueio atual · Firebase

Na captura mais recente o navegador externo já mostra “Connect Google Account to REPLAY”. O console Firebase informa “The current domain is not authorized for OAuth operations” e identifica localhost. A página exibe uma mensagem genérica de conexão. O erro anterior com TAURI_MOBILE_GUIDE.md pertence à interface antiga. O proxy do Cloud também recusou CONNECT para accounts.google.com com 403, uma limitação distinta.

- Confirme em src/hooks/useAuth.tsx e firebase-applet-config.json qual projeto o binário usa. O valor no checkout é asymmetric-rookery-p7jcg. Confira no [Firebase Authentication](https://console.firebase.google.com/project/asymmetric-rookery-p7jcg/authentication/settings) em Settings → Authorized domains se falta localhost. Verifique o provedor Google. Com autorização do dono e acesso administrativo, adicione apenas localhost, sem protocolo, porta ou caminho, preservando todos os domínios existentes. Se faltar acesso, sinalize esse passo específico. Não altere o domínio do app, não use curingas, não desabilite validações. Avalie a política para clientes distribuídos antes de publicar. A alteração de configuração ainda não foi feita.
- Trate auth/unauthorized-domain explicitamente no catch de src/lib/desktop-auth-browser.ts em inglês, pt-BR e japonês. Teste separadamente rede, popup bloqueado, recusa, cancelamento, repetição e timeout. O SDK é empacotado por scripts/build-desktop-auth.mjs. O loopback em src-tauri/src/lib.rs usa http://localhost com porta dinâmica, estado de uso único e verificação de origem. Preserve esses controles. Não grave tokens, state, códigos de autorização ou cookies nos logs.
- Com o titular presente, faça o login real pelo app instalado, retorno ao Firebase, conexão separada ao Drive com drive.readonly, listagem de pasta e reprodução. Reabra, saia e troque de conta. O titular realiza consentimento e MFA no navegador. Abertura, callback sintético ou CI verde não certificam login real.

## Segundo bloqueio · WebView2 antiga após upgrade

- [Build reportado](https://github.com/takaokensei/replay/actions/runs/53273455139) no commit 0cdc38ec. O usuário usou o instalador personalizado de src-installer. O SHA-256 do REPLAY.exe em execução é 8CD32A676243A86E73D2052A75CF7A79740C77CB5313667F537794E6F11C926C. É exatamente o hash obtido na CI. Atalho correto. A CI original exercitava apenas NSIS no Windows.
- [Reprodução Windows comprovada](https://github.com/takaokensei/replay/actions/runs/53275795157) com instalação silenciosa do instalador público 1.4.0 e upgrade pelo customizado 1.4.1. Ajustes não mostrava revisão. Ctrl+Shift+R na biblioteca e Ctrl+, recuperaram 1.4.1 · test · 0cdc38ec. O teste clicou em Sign in with Google, verificou ausência do erro legado, rejeição de state inválido e cancelamento aceito. Este é o contorno imediato. A camada exata de cache não foi isolada. A release antiga não registrava o service worker atual.
- No #44, o commit a6f8d693 muda a URL inicial do Windows por revisão sem mudar a origem, evita registrar o service worker web no Tauri, verifica SHA-256 do executável extraído antes de substituir a instalação, atualiza o atalho e propaga falhas de instalação silenciosa e abertura. A CI verifica o executável e o atalho. Os commits seguintes ajustam apenas a automação.
- Consulte o [build candidato](https://github.com/takaokensei/replay/actions/runs/53275336353) e as execuções posteriores na branch. Ao salvar o handoff o Windows ainda compilava. Um processo local tentará disparar automaticamente o modo regression se o build passar. Confirme o resultado com gh run list --workflow native-builds.yml --branch fix/windows-installer-verification antes de iniciar outro. Se o artefato já estiver disponível e o teste ainda não tiver sido iniciado, execute o comando abaixo.

```sh
gh workflow run native-builds.yml --ref fix/windows-installer-verification -f windows_check=regression
```

- regression baixa o candidato a6f8d693. reported usa o artefato antigo e permite recarga manual só nele. candidate recompila o Windows da branch e testa o upgrade. all compila as plataformas. Deixe release_version vazio. Os artefatos históricos expiram. O teste scripts/check-windows-install.py roda exclusivamente em runner Windows descartável. Usa pywinauto por acessibilidade, pois CDP não conectou. Se gh run view --log retornar 403, use o conector GitHub fetch_workflow_job_logs com o job_id.
- Aceite do candidato exige revisão nova logo na primeira abertura, sem recarga, perfil preservado, botão Google, listener, callback inválido e cancelamento. Conferir também o instalador gráfico no Windows do usuário. Caso falhe, investigar o cache de documento WebView2 mantendo origem e armazenamento. Nunca apagar dados de usuário. Anexe resultados sanitizados ao PR.

## Próxima tarefa solicitada pelo dono · Atualização automática

Implemente o Nativo P0.2a da seção 7 de [PLANO-REPLAY.md](PLANO-REPLAY.md) após validar o login e a correção da WebView2, antes de retomar o streaming. Se o login depender de acesso externo, avance na parte independente do atualizador. Abra um draft próprio sobre a ponta atual da pilha.

O dono quer receber versões estáveis e, se optar pelo canal de testes, candidatos aprovados sem baixar ZIPs do GitHub. Reaproveite o updater do Tauri. Comece pelo Windows instalado pelo src-installer e valide também NSIS. Verifique assinatura, versão, canal e compatibilidade do diretório de instalação. Baixe em segundo plano e permita adiar o reinício sem interromper o Cinema. Comprove a passagem entre duas versões assinadas de teste, inclusive a revisão na primeira abertura e a preservação do perfil. Documente a instalação inicial necessária para migrar cópias com a chave provisória. Não publique releases nem distribua chaves privadas. A autorização atual cobre registrar a tarefa no plano e no prompt.

## Estado dos demais testes

545 testes TS passaram localmente e o build Vite e typecheck passaram. Quatro testes Rust e os jobs instalados Linux/macOS e NSIS passaram no lote anterior. O #43 evitou falha em troca de tema no WebKitGTK e foi testado em Linux instalado nos dois temas e tamanhos. Não há baseline visual aprovada. Veja os PRs para os limites de cada etapa.

```sh
node scripts/check-version.mjs v1.4.1
npm run lint
npm run build
node_modules/.bin/tsx --test --test-concurrency=3 $(find src server -name '*.test.ts' | sort)
node scripts/build-desktop-auth.mjs
cargo test --locked --release --manifest-path src-tauri/Cargo.toml --lib --features tauri/custom-protocol
```

Mantenha VITE_NATIVE_MEDIA=1 restrito a builds de teste. libmpv permanece uma prova sem renderização integrada. MP4 via servidor local ainda depende de ticket para metadados e recuperação. Cache e offline foram avaliados com dados sintéticos. Falta Drive real, renovação, busca e fallback, sincronismo, limites de disco e inicialização em modo avião. Não declare resolvido o travamento de streaming. Não avance sobre isso antes do login. Não publique uma release reutilizando a versão candidata sem revisar a identificação dos pacotes.
