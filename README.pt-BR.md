<p align="right"><a href="./README.md">English</a> · <a href="./README.ja.md">日本語</a> · <strong>Português (Brasil)</strong></p>

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/banner-dark.pt-BR.svg">
    <img alt="REPLAY — Sua biblioteca pessoal de jogos e animes, no seu ritmo." src="./docs/images/banner-light.pt-BR.svg" width="100%">
  </picture>

  <br /><br />

  <a href="https://github.com/takaokensei/replay/releases/latest">
    <img alt="Baixar a versão mais recente" src="./docs/images/btn-download.pt-BR.svg" width="300">
  </a>

  <br /><br />

  <p>
    <a href="https://takaokensei.github.io/replay/"><strong>Site oficial e demonstração interativa</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/releases/latest">Lançamentos</a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/issues">Reportar um problema</a>
  </p>

  <p>
    <img alt="Versão mais recente" src="https://img.shields.io/github/v/release/takaokensei/replay?label=vers%C3%A3o&color=0071E3">
    <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white">
    <img alt="Idiomas" src="https://img.shields.io/badge/idiomas-EN%20%7C%20JA%20%7C%20PT--BR-1D1D1F">
    <img alt="Licença proprietária" src="https://img.shields.io/badge/licen%C3%A7a-propriet%C3%A1ria-lightgrey">
  </p>
</div>

<br />

<div align="center">
  <img alt="Biblioteca pessoal do REPLAY com jogos e animes organizados por status" src="./docs/images/replay-library.png" width="100%">
</div>

<br />

**REPLAY** é uma biblioteca pessoal para jogos e animes, com um design inspirado na clareza da Apple. Encontre títulos rapidamente, acompanhe seu progresso por horas jogadas ou episódios, importe coleções de contas externas e mantenha suas notas, conquistas e sessões sempre por perto — em uma interface limpa que coloca sua coleção em primeiro plano.

> Explore a interface no navegador com a [**demonstração interativa do GitHub Pages**](https://takaokensei.github.io/replay/). Alterne entre Jogos e Animes, veja detalhes dos títulos e abra o painel lateral do perfil.

## Recursos

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/features-dark.pt-BR.svg">
    <img alt="Recursos do REPLAY: abas separadas para jogos e animes; catálogos Steam e Tenrai/MAL; importação de coleções externas; perfil lateral; gráficos de horas, diário e conquistas; aplicativos nativos para desktop, Android e web." src="./docs/images/features-light.pt-BR.svg" width="100%">
  </picture>
</div>

### Integrações de catálogos e listas

- **Jogos (Steam e Playnite)**: encontre capas em alta resolução, capturas de tela oficiais, metadados, conquistas e troféus importados e compare o tempo jogado entre plataformas.
- **Animes (Tenrai API / MyAnimeList e AniList)**: pesquise capas, sinopses, estúdios e informações de episódios pela [Tenrai API](https://api.tenrai.org/documentation), além de importar listas públicas do **MyAnimeList** e do **AniList**.
- **Perfil lateral**: painel retrátil com desfoque sutil no fundo, exibindo tempo jogado, episódios assistidos, troféus e favoritos fixados.
- **Idiomas e acessibilidade**: **English** (padrão), **日本語** e **Português (Brasil)**, além de temas claro e escuro e da opção **Reduzir transparência**.

## Downloads

Os instaladores oficiais estão disponíveis na página da [versão mais recente](https://github.com/takaokensei/replay/releases/latest).

| Plataforma | Arquivo | Observações |
| :--- | :--- | :--- |
| **Linux x86_64** | `.deb` | Pacote Debian para sistemas `amd64`. |
| **macOS Apple Silicon** | `.dmg` | Imagem ARM64, sem assinatura ou notarização da Apple. |
| **Windows x64** | `.msi` e `.exe` | Instaladores MSI e NSIS. |
| **Android / Android TV** | — | Não incluídos na v1.2.0; o build Android não passou pela validação. |

> **macOS**: o aplicativo da v1.2.0 não tem assinatura nem notarização da Apple; o Gatekeeper pode exibir um aviso de segurança. Só ignore o aviso se confiar na origem do arquivo.
> **Android**: APKs anteriores são builds debug para testes e instalação manual (sideload); não têm assinatura para a Google Play. A v1.2.0 não inclui APK.
> **Atualizações automáticas**: o recurso *Buscar atualizações…* está disponível apenas no app desktop Tauri, não na demonstração web.

### Instalar no Linux

Baixe o `.deb` da Release e instale com:

```bash
sudo apt install ./REPLAY_1.2.0_amd64.deb
```

## Desenvolvimento

### Requisitos

- **Node.js 24+**
- **Bun 1.4.5+**
- **Rust e Cargo** (necessários para compilar o app Tauri)

Para compilar o app desktop no Linux, instale também as dependências nativas do Tauri/WebKitGTK. Para builds Android, configure o Android SDK, JDK 17 e NDK e consulte o [workflow de builds nativos](./.github/workflows/native-builds.yml).

### Preparar o projeto

```bash
git clone https://github.com/takaokensei/replay.git
cd replay
bun install --frozen-lockfile
```

### Executar o app

```bash
npm run tauri:dev   # App desktop em modo de desenvolvimento
npm run dev         # Interface web e API local, sem o shell desktop
```

### Verificar e compilar

```bash
npm run build
npm run lint
```

Para criar um pacote `.deb` para Linux:

```bash
CARGO_BUILD_JOBS=3 npm run tauri:build -- --bundles deb
```

## Tecnologias

<p>
  <img alt="React" src="https://img.shields.io/badge/React-20232A?style=flat&logo=react&logoColor=61DAFB">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=flat&logo=vite&logoColor=white">
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat&logo=tailwindcss&logoColor=white">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri_2-24C8DB?style=flat&logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-000000?style=flat&logo=rust&logoColor=white">
</p>

## Licença

Este repositório não possui uma licença de código aberto. Todos os direitos reservados; consulte o proprietário antes de reutilizar ou redistribuir o código.
