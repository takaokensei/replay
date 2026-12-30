# Verificação do candidato

Aplique primeiro #8 (instalação congelada), #17 (custos), #18 (navegador) e #20 (diagnósticos). Na própria revisão #22, o workflow testa a integração dos arquivos ausentes desses PRs pelos SHAs declarados e a correção de #8 somente sobre o lockfile original. Essa execução não autoriza publicação. Retire a etapa de montagem assim que as dependências entrarem na base. Outros PRs e execuções manuais sempre verificam o checkout diretamente.

Execute **REPLAY candidate** manualmente na main após a integração. Confira SHA, estado do job e logs de etapas. O workflow não usa segredos do projeto. Exija o job candidate na proteção da branch. Defina REPLAY_VISUAL_APPROVED=true apenas após a aprovação descrita em CANDIDATE-BROWSER.md.

## Reprodução em Linux

Use as versões especificadas em candidate.yml, FFmpeg e FFprobe da imagem Ubuntu 24.04, Docker, Chromium no PATH e as portas 3100–3102, 3141–3142, 3241–3242 e 5432 livres. Use somente um banco de teste descartável. O teste de mídia grava tickets sintéticos.

```bash
set -eu
export SQL_HOST=127.0.0.1 SQL_USER=replay SQL_PASSWORD=disposable SQL_DB_NAME=replay_ci
db=$(docker run --rm -d -p 127.0.0.1:5432:5432 -e POSTGRES_USER=replay -e POSTGRES_PASSWORD=disposable -e POSTGRES_DB=replay_ci postgres:16.10-bookworm)
trap 'docker stop "$db" >/dev/null' EXIT
until docker exec "$db" pg_isready -U replay -d replay_ci; do sleep 1; done
tools=$(mktemp -d)
npm install --prefix "$tools" --ignore-scripts axe-core@4.11.1 web-vitals@5.1.0
TOOLS="$tools/node_modules" EVIDENCE="$(mktemp -d)" bash scripts/check-candidate.sh
```

Cada etapa emite SHA, duração, etapa e status. Para depurar um erro, reproduza o comando isolado no ambiente descartável. Não publique o log bruto. Em falha, o único artefato permitido contém o JSON e uma captura do diagnóstico sintético, sem tela de biblioteca. Falhas de infraestrutura anteriores à preparação do navegador podem não ter captura. O autoteste exige que a falha intencional retorne 42 e que o marcador sintético não apareça no artefato. A imagem é local e não é enviada a um registro.
