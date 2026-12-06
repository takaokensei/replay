<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/banner-dark.svg">
    <img alt="REPLAY — Sua biblioteca pessoal de jogos e animes, no seu ritmo." src="./docs/images/banner-light.svg" width="100%">
  </picture>

  <br /><br />

  <a href="https://github.com/takaokensei/replay/releases/latest">
    <img alt="Baixar a versão mais recente" src="./docs/images/btn-download.svg" width="300">
  </a>

  <br /><br />

  <p>
    <a href="https://takaokensei.github.io/replay/"><strong>Site oficial e Demo interativa</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/releases/latest">Releases</a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/issues">Reportar um problema</a>
  </p>

  <p>
    <img alt="Última versão" src="https://img.shields.io/github/v/release/takaokensei/replay?label=vers%C3%A3o&color=0071E3">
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

**REPLAY** é uma biblioteca pessoal para reunir seus **jogos e animes** em um só lugar. Encontre um título rapidamente, acompanhe seu progresso por horas ou episódios, importe coleções de contas externas e mantenha suas notas, conquistas e sessões sempre por perto — com uma interface limpa feita para deixar as obras em primeiro plano.

> Experimente a interface diretamente no navegador na [**Demo interativa do GitHub Pages**](https://takaokensei.github.io/replay/), com troca entre Jogos e Animes, visualização detalhada e painel lateral de perfil.

## Recursos

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/features-dark.svg">
    <img alt="Recursos do REPLAY: Jogos e Animes em abas; catálogo Steam e Tenrai/MAL; importação de contas externas; perfil lateral com glass blur; gráficos de horas, diário e conquistas; app nativo Desktop, Android e Web." src="./docs/images/features-light.svg" width="100%">
  </picture>
</div>

### Integrações de catálogo e listas

- **Jogos (Steam & Playnite)**: busca de capas em alta resolução, screenshots oficiais, metadados, conquistas/troféus importados e gráfico comparativo de tempo jogado por plataforma.
- **Animes (Tenrai API / MyAnimeList & AniList)**: aba dedicada para animes com busca de capas, sinopses, estúdios e episódios via [Tenrai API](https://api.tenrai.org/documentation), além de importação direta de listas públicas do **MyAnimeList** e **AniList**.
- **Perfil lateral**: drawer retrátil à direita com desfoque suave no restante da janela, exibindo resumo de horas, episódios assistidos, troféus e favoritos em destaque.
- **Idiomas e acessibilidade**: suporte a **English** (padrão), **日本語** e **Português (Brasil)**, modo claro/escuro e opção de **Reduzir transparência**.

## Baixar

Os instaladores oficiais ficam disponíveis na página da [versão mais recente](https://github.com/takaokensei/replay/releases/latest).

| Plataforma | Arquivo | Observação |
| :--- | :--- | :--- |
| **Linux x86_64** | `.deb` | Pacote Debian para sistemas `amd64` (com verificador nativo de atualizações). |
| **Android ARM64** | `.apk` | Build debug para testes e instalação manual (sideload). |
| **Windows / macOS** | *Em breve* | Pipeline nativo em validação; não incluso nos downloads desta versão. |

> **Android**: o APK atual é assinado com chave de debug e destina-se a testes. Não é um pacote de publicação na Google Play.
> **Atualizações automáticas**: o recurso *Buscar atualizações…* é exclusivo da versão desktop Tauri e não é exibido na versão web.

### Instalar no Linux

Baixe o arquivo `.deb` da Release e instale com:

```bash
sudo apt install ./REPLAY_1.0.0_amd64.deb
```

### Instalar o APK no Android

Baixe `app-universal-debug.apk` da Release e abra-o em um dispositivo Android ARM64. Talvez seja necessário permitir a instalação de aplicativos dessa fonte nas configurações do dispositivo.

## Desenvolvimento

### Requisitos

- **Node.js 24+**
- **Bun 1.4.5+**
- **Rust e Cargo** (necessários para compilar o app Tauri)

Para compilar o app desktop no Linux, instale também as dependências nativas do Tauri/WebKitGTK. Para Android, configure o Android SDK, JDK 17 e NDK (consulte o [guia de build mobile](./docs/MOBILE_BUILD.md)).

### Preparar o projeto

```bash
git clone https://github.com/takaokensei/replay.git
cd replay
bun install --frozen-lockfile
```

### Rodar

```bash
npm run tauri:dev   # app desktop em modo de desenvolvimento
npm run dev         # apenas a interface web + API local, sem o shell desktop
```

### Verificar e compilar

```bash
npm run build
npm run lint
```

Para criar o pacote desktop Linux `.deb`:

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

Este repositório não declara uma licença de código aberto. Todos os direitos reservados; consulte o proprietário antes de reutilizar ou redistribuir o código.
