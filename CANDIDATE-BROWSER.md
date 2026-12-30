# Revisão do navegador

Com Chromium no PATH, Playwright 1.62.0, Pillow 13.0.0 e axe-core 4.11.1, rode na raiz do projeto contra um servidor de teste local.

```bash
python3 scripts/candidate-browser.py http://localhost:3101 /tmp/tools/node_modules/axe-core/axe.min.js --capture /tmp/replay-review
```

O teste usa um contexto descartável por tamanho e tema, capas SVG sintéticas, requisições externas bloqueadas e movimento reduzido. Ele verifica a grade, roda axe na biblioteca, abre e fecha o Spotlight, cria um perfil local, retorna ao primeiro e recarrega a página. Falhas graves ou críticas do axe bloqueiam o candidato. A saída inclui identificadores de regras e contagens, sem HTML.

As quatro capturas são locais e nunca entram automaticamente nos artefatos. Revise o conteúdo, fontes, foco, espaçamento e alinhamento em Chromium no mesmo ambiente da CI. Só depois da aprovação humana, inclua os quatro PNGs aprovados em `scripts/visual-baselines/` em PR próprio e habilite a variável de repositório `REPLAY_VISUAL_APPROVED=true`. O modo `--approved` exige todas as referências e dimensões iguais. A repetição no tema escuro variou em até 112 pixels de 786432, com desvio máximo de 15 níveis por canal. A tolerância proposta é 0,02% de pixels com desvio de até 16 níveis. Qualquer pixel acima disso bloqueia o teste. Uma referência ausente ou diferente deve bloquear a execução. Não regenere imagens no caminho de comparação. Use a mesma versão do navegador, sistema e fontes ao rever mudanças visuais.
