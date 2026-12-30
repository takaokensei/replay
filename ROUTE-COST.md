# Orçamento de carregamento

Use o build de produção local com dados descartáveis, Chromium no PATH, Playwright 1.62.0 e web-vitals 5.1.0.

```bash
python3 scripts/route-cost.py http://localhost:3101 /tmp/tools/node_modules/web-vitals/dist/web-vitals.iife.js --output /tmp/routes.json
```

Cada rodada cria um contexto novo, mede a primeira navegação e abre outra página no mesmo contexto para reutilizar o cache HTTP. O teste desativa o service worker para isolar o cache HTTP e não usa interceptação do Playwright, que desliga esse cache. O monitor observa requisições dos espelhos de hls.js mesmo em caso de falha. O perfil abre o seletor, a biblioteca troca para Anime e a prévia do Cinema alterna o som. Não há conta Google ou mídia privada.

O JSON contém início e fim em ms, bytes de rede e decodificados por recurso, tarefas acima de 50 ms, LCP e INP em ms e CLS sem unidade. Somente nomes de assets são retidos. Os totais de JS somam os arquivos .js da rota. A cobertura de blocos do V8 estima bytes UTF-8 usados, descontando trechos não percorridos. Não é tempo de CPU. A instrumentação afeta os tempos. INP corresponde às interações deste ensaio, não ao percentil da população real.

## Base de produção local

Chromium 156 em Linux, 1440 × 900, três pares por rota, fontes de f3dc047 com a correção do lockfile de 3d9a1fe. O total transferido e o tamanho decodificado se repetiram nas três rodadas.

| Fluxo | JS frio (B) | JS quente (B) | Decodificado (B) |
|---|---:|---:|---:|
| Biblioteca | 377292 | 0 | 1287759 |
| Seletor de perfil | 383564 | 0 | 1316431 |
| Cinema | 437868 | 0 | 1494518 |

Os limites iniciais em `scripts/route-budgets.json` permitem cerca de 5% sobre a transferência fria e o código decodificado, 10% sobre a cobertura e 16 kB de revalidações a quente. São propostas versionadas. O teste falha por amostra fora do orçamento, carregamento prematuro de HLS ou medição incompleta. Para recalibrar, use `--measure-only`, preserve o relatório e justifique novos limites no PR. Métricas de tempo permanecem observacionais até estabilizar a máquina de referência.

O plano cita 377785 B de JS numa inicialização que falhou. Não é uma referência comparável a uma rota completa. No build atual o seletor já é dinâmico em App e não integra a entrada da biblioteca. O aviso restante é workspace-cloud-sync, carregado dinamicamente em useCloudWorkspaceSync e estaticamente em community-firestore e workspace-sync-state. A importação dinâmica não cria um segundo pacote. Nenhuma divisão adicional foi aplicada sem ganho demonstrado. A verificação cobre as rotas de demonstração, não a transcodificação de uma conta Drive real.
