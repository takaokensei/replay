# REPLAY · Continuidade do desktop

Trabalhe em português brasileiro. Leia AGENTS.md, a seção 7 de [PLANO-REPLAY.md](PLANO-REPLAY.md) e as reservas nos drafts antes de editar. Confira o estado local e as pontas remotas. A main sozinha não contém os candidatos. Preserve as PRs e os arquivos locais. Não faça force-push, merge, tag ou release.

## Dependências e limites

A pilha #36 → #37 → #38 → #39 → #40 → #41 → #42 → #43 → [#44](https://github.com/takaokensei/replay/pull/44) chega ao upgrade Windows. #45, #46, #47, #48 e #50 partem da #44. #52 parte da #47. Cada branch tem seu próprio conjunto de mudanças. Verifique as revisões do pacote antes de combinar resultados de branches irmãs.

O job `candidate` cobre TypeScript, testes, build, mídia sintética, Chromium, acessibilidade, rotas e imagem de servidor. A validação de WebView2, instaladores e atualização assinada usa workflows separados. Não há referência visual aprovada.

## Windows · primeira abertura

- O [caso original](https://github.com/takaokensei/replay/actions/runs/53275795157) usou o instalador personalizado público 1.4.0 e o candidato 0cdc38ec. Atalho e SHA-256 do executável estavam corretos. Ctrl+Shift+R recuperava a revisão e o fluxo de cancelamento. Não pedir nova instalação nem exclusão do perfil para rediagnosticar.
- A [regressão](https://github.com/takaokensei/replay/actions/runs/53278448781) persistiu com f4d3adb0. [Isolar Cache e Code Cache](https://github.com/takaokensei/replay/actions/runs/53280328909) no runner descartável não resolveu. [A URL já tinha a revisão](https://github.com/takaokensei/replay/actions/runs/53280521377), mas o texto de Ajustes ainda era antigo.
- Em 210441e, `vite.config.ts` gerava o worker via VitePWA. O Workbox usava `/index.html` para navegações, exceto `/api/` e `/installer.html*`. A ausência de um sw.js versionado no Git ocultou essa causa. Em 5ca411f9, o Windows abre `/api/replay-<revisão>.html`. Esse caminho local cai no index embarcado do Tauri, fora do fallback antigo. A origem continua `http://tauri.localhost`. O novo frontend nativo cancela o registro do worker.
- Em Chromium com Workbox 7.4.1 e a regra da 1.4.0, a rota anterior reproduziu o documento antigo. A nova exibiu Ajustes com a revisão correta na primeira navegação. Cookies, localStorage, IndexedDB e Cache Storage sintéticos foram preservados. Foram inspecionados os temas claro e escuro em 1440×900 e 1024×768.
- O [Windows instalado](https://github.com/takaokensei/replay/actions/runs/53280755580) passou em 5ca411f9. Abertura NSIS e upgrade silencioso personalizado 1.4.0 → 1.4.1, atalho, preferência de boas-vindas e revisão na primeira abertura sem recarga. SHA-256 instalado 9f716f191dac536e92cfb83be8eb697c86a822826acc571cc801bedbad75ba38. O listener recusou estado inválido (403) e aceitou cancelamento (200), sem autenticar uma conta.

Para repetir, use `gh workflow run native-builds.yml --ref fix/windows-installer-verification -f windows_check=candidate`. Deixe `release_version` vazio. O modo `reported` admite recarga apenas no artefato histórico. O modo [regression](https://github.com/takaokensei/replay/actions/runs/53282074753) repetiu o teste com o artefato de 5ca411f9 e verificou também a URL. O artefato está sujeito a expiração. Teste também a instalação gráfica e a persistência de uma biblioteca e sessão autorizadas antes de distribuir.

## Atualizador · #48

Use `gh workflow run release-updater.yml --ref feat/desktop-update-channels` exclusivamente na branch. Confira que só `windows-lab` está ativo. A chave privada temporária, a confiança TLS local e os pacotes de teste ficam no runner descartável. Nunca copie material do laboratório para a configuração de produção.

O [laboratório Windows x64](https://github.com/takaokensei/replay/actions/runs/53284741810) passou nos dois formatos no canal estável. A versão A (1.4.1, revisão sintética aaaaaaaa) baixou B (1.4.2, e19154e0) por HTTPS local com assinatura Tauri vinculada à versão. A continuou instalada até a confirmação em Ajustes. A primeira abertura após o reinício mostrou B sem recarga e manteve a preferência de boas-vindas. O certificado TLS é confiável apenas para o cliente de teste. Os jobs de versão, empacotamento de distribuição e staging foram ignorados.

| SHA-256 do executável instalado | A | B |
|---|---|---|
| Personalizado | `b00706ab93434c484f086f2653e4ecd2f259b15ffeb7156bde9232e7e011eace` | `c99fbc1def7ec9bad68c21b8064d4d9ea951c711422c68e604f3cfe4626788a4` |
| NSIS | `2f35b6b3981121dcf2382ff1bad608e8c0dd7c7ff9cdd7d4622f18b34703afd2` | `a7c4b7b7a5a399194abbd1443ea0db7a95408bba435c8f83d5563498d08f28bf` |

O Tauri substitui o marcador de formato ao gerar NSIS e restaura o executável usado no personalizado. Por isso os hashes diferem. A rejeição de dados adulterados foi testada localmente com a CLI. Interrupção, repetição e ausência de atualização foram simuladas em Chromium. Ainda falta exercitar essas falhas no aplicativo instalado.

A configuração da #48 mantém a chave pública vazia. A migração de versões sem chave confiável exigirá uma instalação manual inicial de um pacote aprovado que incorpore a chave definitiva. Antes de publicar, verificar assinatura de código das plataformas, rotação, recuperação de falhas, adiamento durante o Cinema, atualização no macOS e Linux e aprovação explícita. Não usar chaves de teste para distribuir pacotes.

## Login e biblioteca

O proprietário já autorizou `localhost` no Firebase. O SDK empacotado chegou à tela Google sem credenciais. A #46 separa login e autorização do Drive, com mensagens de recuperação em três idiomas. Preserve origem, porta dinâmica e estado de uso único. Não registrar tokens, cookies, códigos, estado ou dados privados.

A captura de biblioteca vazia veio do build com `VITE_API_BASE_URL` vazio. A #50 seleciona a API HTTPS oficial em builds nativos elegíveis e valida JSON antes de substituir a biblioteca em cache. A consulta anterior encontrou 699 animes no perfil informado pelo titular. Conferir o I maiúsculo final no identificador. Não apagar dados nem presumir que a correção já está no pacote da #44.

Com o titular presente e consentimento explícito, validar no aplicativo instalado o retorno ao Firebase, a biblioteca, a reabertura e a troca de conta. Solicitar separadamente leitura do Drive, listar uma pasta de teste e reproduzir um episódio. O titular realiza login e MFA no navegador.

## Cinema, cache e offline

Mantenha `VITE_NATIVE_MEDIA=1` restrito a testes. As PRs #45, #47 e #52 têm evidência sintética. Cloud Run informou FFmpeg e FFprobe indisponíveis. Conferir novamente a prontidão antes de avaliar remux e transcodificação. Ainda faltam Drive real, revogação, pressão de disco, inicialização instalada em modo avião, codecs, tempo até o primeiro quadro e posição após recuperação. libmpv segue experimental. Consulte a tabela da seção 7 para os limites por PR.
