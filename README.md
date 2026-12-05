<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/images/banner-dark.svg">
  <img alt="REPLAY — Sua biblioteca de jogos, no seu ritmo." src="./docs/images/banner-light.svg" width="100%">
</picture>

<br />

<a href="https://github.com/takaokensei/replay/releases/latest">
  <img alt="Baixar a versão mais recente" src="./docs/images/btn-download.svg" width="300">
</a>

<br /><br />

[![Versão](https://img.shields.io/github/v/release/takaokensei/replay?label=vers%C3%A3o&color=0B6BCB)](https://github.com/takaokensei/replay/releases/latest)
[![Licença](https://img.shields.io/badge/licen%C3%A7a-propriet%C3%A1ria-lightgrey)](#licença)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)

<br />

<a href="https://github.com/takaokensei/replay/issues">Reportar um problema</a>

</div>

<br />

<div align="center">
  <img alt="Biblioteca pessoal do REPLAY com jogos organizados por status" src="./docs/images/replay-library.png" width="100%">
</div>

<br />

REPLAY é uma biblioteca pessoal para reunir seus jogos em um só lugar. Encontre
um título rapidamente, acompanhe seu progresso e mantenha suas notas e sessões
por perto, com uma interface feita para deixar os jogos em primeiro plano.

## Recursos

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/features-dark.svg">
    <img alt="Recursos: organizar por plataforma, gênero e status; encontrar com busca e filtros; acompanhar favoritos, avaliações e horas jogadas; registrar sessões e notas; importar e exportar; aparência clara ou escura no desktop e no celular." src="./docs/images/features-light.svg" width="100%">
  </picture>
</div>

## Baixar

Os instaladores ficam na [página da versão mais recente](https://github.com/takaokensei/replay/releases/latest).

| Plataforma | Arquivo | Observação |
| --- | --- | --- |
| Linux x86_64 | `.deb` | Pacote Debian para sistemas `amd64`. |
| Android ARM64 | `.apk` | Build **debug** para testes e instalação manual (sideload). |

> **Android:** o APK atual é assinado com chave de debug e destina-se a testes.
> Não é um pacote de publicação na Google Play. Windows ainda não faz parte dos
> downloads desta versão.

### Instalar no Linux

Baixe o arquivo `.deb` da Release e instale com:

```bash
sudo apt install ./REPLAY_1.0.0_amd64.deb
```

### Instalar o APK

Baixe `app-universal-debug.apk` da Release e abra-o em um dispositivo Android
ARM64. Talvez seja necessário permitir a instalação de aplicativos dessa fonte
nas configurações do dispositivo.

## Desenvolvimento

### Requisitos

- Node.js 24+
- [Bun](https://bun.sh/) 1.4.5+
- Rust e Cargo (necessários para compilar o app Tauri)

Para compilar o app desktop no Linux, instale também as dependências nativas do
Tauri/WebKitGTK. Para Android, configure o Android SDK, JDK 17 e NDK. O
[guia de build mobile](./TAURI_MOBILE_GUIDE.md) traz instruções adicionais.

### Preparar o projeto

```bash
git clone https://github.com/takaokensei/replay.git
cd replay
bun install --frozen-lockfile
```

### Rodar

```bash
npm run tauri:dev   # app desktop em modo de desenvolvimento
npm run dev         # apenas a interface web, sem o shell desktop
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

<details>
<summary>Gerar o APK Android ARM64 de debug</summary>

```bash
npm run tauri:android:init -- --ci
npm run tauri:android:build -- --debug --target aarch64 --apk --ci
```

O build Android deve ser executado pelo comando Tauri, que prepara e chama o
Gradle com as opções corretas.

</details>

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

Este repositório não declara uma licença de código aberto. Todos os direitos
reservados; consulte o proprietário antes de reutilizar ou redistribuir o
código.
