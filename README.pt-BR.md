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
    <a href="https://takaokensei.github.io/replay/?lang=pt-BR"><strong>Site oficial, demo interativa e guia de instalação</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/releases/latest">Lançamentos</a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/issues">Reportar um problema</a>
  </p>

  <p>
    <img alt="Versão mais recente" src="https://img.shields.io/github/v/release/takaokensei/replay?label=vers%C3%A3o&color=0071E3">
    <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-1D1D1F?logo=tauri&logoColor=white">
    <img alt="Idiomas" src="https://img.shields.io/badge/idiomas-EN%20%7C%20JA%20%7C%20PT--BR-1D1D1F">
    <img alt="Licença proprietária" src="https://img.shields.io/badge/licen%C3%A7a-propriet%C3%A1ria-86868B">
  </p>
</div>

<br />

<div align="center">
  <img alt="Biblioteca pessoal do REPLAY com jogos e animes organizados por status" src="./docs/images/replay-library.png" width="100%">
</div>

<br />

**REPLAY** é uma biblioteca pessoal para jogos e animes criada com a clareza e a serenidade do ecossistema Apple. Organize sua coleção no desktop, celular e TV, acompanhe horas jogadas ou episódios, importe listas de contas externas, descubra obras na Curadoria IA e assista episódios no Modo Cinema — sempre em uma interface limpa que coloca suas obras em primeiro plano.

> Explore a experiência ao vivo no navegador pelo [**site oficial com demo interativa e guia de instalação**](https://takaokensei.github.io/replay/?lang=pt-BR). Alterne entre Jogos e Animes, experimente a Curadoria IA, teste o indicador da fila offline PostgreSQL e abra o painel lateral de Perfil.

## Recursos

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/features-dark.pt-BR.svg">
    <img alt="Recursos do REPLAY: abas separadas para jogos e animes; catálogos Steam e Tenrai/MAL; importação de coleções externas; perfil lateral; gráficos de horas, diário e conquistas; aplicativos nativos para desktop, Android e web." src="./docs/images/features-light.pt-BR.svg" width="100%">
  </picture>
</div>

### O que o REPLAY oferece

- **Design inspirado no macOS Tahoe e iOS 26**: superfícies neutras, Liquid Glass aplicado apenas na navegação flutuante em cápsula e controles, micro-interações com física de mola, busca rápida estilo Spotlight (`⌘K` / `Ctrl+K`), temas claro e escuro e modo **Reduzir transparência**.
- **Jogos (Steam e Playnite)**: encontre capas em alta resolução, capturas oficiais, metadados, conquistas e troféus importados (Steam, PSN, Xbox) e compare tempo jogado por plataforma.
- **Animes (Tenrai API, MyAnimeList e AniList)**: pesquise capas, sinopses, estúdios e episódios pela [Tenrai API](https://api.tenrai.org/documentation), sincronize via OAuth do MyAnimeList ou importe listas públicas do **MyAnimeList** e do **AniList**.
- **Curadoria IA com ficha completa no app**: recomendações personalizadas com base na sua biblioteca, abrindo sinopse, galeria e metadados do MyAnimeList e AniList diretamente dentro do aplicativo.
- **Perfil, horas por gênero e fila offline**: painel lateral com vidro fosco trazendo gráfico interativo de **horas por gênero**, resumo de conquistas, favoritos fixados e sincronização **Cloud SQL PostgreSQL** com indicador animado de fila offline na barra superior.
- **Modo Cinema e Android TV**: player de vídeos do Google Drive em tela cheia com suporte a legendas, além de modo Leanback com navegação por controle remoto e gamepad na Android TV.
- **Três idiomas**: **English** (padrão), **日本語** e **Português (Brasil)**.

## Downloads e Instalação

Os instaladores oficiais estão disponíveis na página da [versão mais recente](https://github.com/takaokensei/replay/releases/latest). Consulte também o [guia interativo de instalação](https://takaokensei.github.io/replay/?lang=pt-BR#instalar) por sistema operacional.

| Plataforma | Arquivo | Observações |
| :--- | :--- | :--- |
| **Windows x64** | `REPLAY_1.2.0_x64-installer.exe` | **Instalador nativo próprio do REPLAY** em Tauri + Rust (sem assistentes MSI genéricos), acompanhado do atualizador NSIS `.exe`. |
| **macOS Apple Silicon** | `.dmg` | Imagem de disco ARM64. Sem assinatura ou notarização da Apple. |
| **Linux x86_64** | `.deb` e `install-linux.sh` | Pacote Debian para `amd64` e script de instalação local sem `sudo` (`~/.local`). |
| **Android e Android TV (ARM64)** | `.apk` | APKs ARM64 dedicados para celular e Android TV (Leanback), em build debug para sideload. |

> **macOS**: os builds atuais não possuem assinatura nem notarização da Apple; o Gatekeeper pode exibir um aviso na primeira abertura. Só prossiga se confiar na release oficial.
> **Android / Android TV**: os APKs distribuídos são builds debug voltados a testes e instalação manual (sideload), sem assinatura para a Google Play.
> **Atualizações automáticas**: o recurso *Buscar atualizações…* está disponível apenas no app desktop Tauri, não na demonstração web.

### Comandos rápidos de instalação

**Linux (Debian / Ubuntu):**

```bash
sudo apt install ./REPLAY_1.2.0_amd64.deb
```

**Linux (instalação local sem sudo para AppImage / binário):**

```bash
./scripts/install-linux.sh /caminho/para/REPLAY.AppImage
```

**Windows (PowerShell):**

```powershell
Start-Process .\REPLAY_1.2.0_x64-installer.exe
```

## Desenvolvimento

### Requisitos

- **Node.js 24+**
- **Bun 1.4.5+**
- **Rust e Cargo** (necessários para compilar o app desktop Tauri e o instalador nativo do Windows)

Para compilar o app desktop no Linux, instale também as dependências nativas do Tauri/WebKitGTK. Para builds Android, configure Android SDK, JDK 17 e NDK seguindo o [workflow de builds nativos](./.github/workflows/native-builds.yml).

### Preparar o projeto

```bash
git clone https://github.com/takaokensei/replay.git
cd replay
bun install --frozen-lockfile
```

### Executar localmente

```bash
npm run tauri:dev       # App desktop em modo de desenvolvimento
npm run dev             # Interface web + servidor Express (também serve /docs localmente)
```

### Verificar e compilar

```bash
npm run build           # Bundle web de produção
npm run build:installer # Interface do instalador nativo próprio do REPLAY
npm run lint            # Verificação de tipos TypeScript
npx tsx --test src/lib/*.test.ts
```

Para gerar o pacote `.deb` no Linux:

```bash
CARGO_BUILD_JOBS=3 npm run tauri:build -- --bundles deb
```

## Tecnologias

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React_19-20232A?style=flat&logo=react&logoColor=61DAFB">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=flat&logo=vite&logoColor=white">
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat&logo=tailwindcss&logoColor=white">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri_2-24C8DB?style=flat&logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-1D1D1F?style=flat&logo=rust&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat&logo=postgresql&logoColor=white">
</p>

## Licença

Este repositório não possui uma licença de código aberto. Todos os direitos reservados; consulte o proprietário antes de reutilizar ou redistribuir o código.
