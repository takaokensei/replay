# Homologação e publicação protegidas

## Configuração do administrador

Aplique o workflow candidate.yml antes de ativar a publicação. Exija a verificação candidate na proteção de main. Restrinja mudanças nos workflows e nas tags v*. Configure três ambientes do GitHub com restrições de branches e revisores obrigatórios, sem autoaprovação nem bypass. Permita main em staging e production. Em desktop, permita apenas main e tags v* protegidas. Uma criação automática do ambiente não configura os revisores. O script rejeita publicação sem registro de aprovação de outra pessoa.

- staging guarda STAGING_URL e STAGING_TOKEN apenas no ambiente. Use uma URL HTTPS de homologação e um token de teste de curta duração, sem conta pessoal. A origem deve responder diretamente às duas rotas de saúde.
- production define WIF_PROVIDER, ROLLOUT_ACCOUNT, PROJECT_ID, REGION via CLOUD_RUN_REGION e CLOUD_RUN_SERVICE. Restrinja a federação à identidade desse repositório, ambiente e workflow em main. Conceda somente leitura das revisões e dos códigos de resposta e permissão para ajustar o tráfego desse serviço. Nunca use chaves JSON. Os endpoints de saúde do serviço e da revisão marcada devem ser públicos por HTTPS.
- desktop guarda as chaves do atualizador no ambiente protegido. Retire cópias de segredos de publicação dos escopos de repositório e organização. As duas rotas de publicação desktop exigem o mesmo SHA aprovado para o candidato e uma revisão independente no ambiente desktop. A criação de binários sem publicação continua disponível.

## Operação

1. Execute REPLAY candidate manualmente na main. Confira o SHA exato e a última conclusão. A verificação de PR não substitui essa execução. Confirme a revisão dos P0, as comparações visuais aprovadas, os testes com Drive real e os indicadores de reprodução antes de aprovar. O script não decide esses critérios de produto.
2. Disponibilize a imagem imutável desse SHA em homologação pelo processo de infraestrutura existente. Execute Protected staging and traffic na main com revision vazia para consultar health e media/ready. Confira a imagem e os cenários de reprodução e retomada em mais de uma instância. O workflow não cria imagens em nuvem nem verifica uma conta Google automaticamente.
3. Para uma promoção web, confira a proveniência da imagem, a revisão do Cloud Run sem tráfego com tag candidate e label replay-sha igual ao SHA completo e uma única revisão saudável com 100%. Guarde os nomes e digests das duas revisões. Garanta exclusividade sobre o tráfego durante a operação.
4. Só marque compatible após validar escrita e leitura nos dois sentidos, migrações aditivas, tickets e posições salvas nas duas versões e restauração do backup. Adie remoção de colunas e formatos até o fim da janela de rollback. Se houver mudança destrutiva, bloqueie a promoção.
5. Informe a revisão, confirme a compatibilidade e submeta à aprovação de outra pessoa. A execução repete a sondagem de homologação. O revisor deve verificar o SHA, revisão, digest, esquema e condições de retorno antes de liberar o job production.

## Monitoramento e retorno

A política inicial propõe 5%, 25%, 50% e 100%. Cada etapa consulta duas rotas a cada 15 segundos por 90 segundos e lê até mil códigos HTTP da revisão no Cloud Logging. Falha da sondagem, qualquer 5xx na amostra, telemetria indisponível ou menos de cinco registros disparam tentativa de retorno à revisão saudável. O filtro inclui as sondagens, portanto o mínimo não comprova tráfego real. Monitore também erros de reprodução, primeiro quadro, buffering e retomada por revisão. Amplie as janelas se a ingestão local tiver atraso.

Em cancelamento forçado, perda do executor, falha de permissão ou regressão tardia, confirme o tráfego real no Cloud Run e faça o retorno manual para a revisão previamente registrada. Não reverta dados nem apague revisões.

```bash
gcloud run services update-traffic "$SERVICE" --region "$REGION" --to-revisions "$HEALTHY_REVISION=100"
gcloud run services describe "$SERVICE" --region "$REGION" --format='table(status.traffic)'
```

Verifique health, media/ready, retomada, erros e integridade de dados. A retomada da promoção exige nova aprovação. Os testes locais via `python3 -B scripts/test-release-guard.py` usam dublês e não alteram tráfego.
