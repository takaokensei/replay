<div align="center">

# REPLAY

### Sua biblioteca de jogos, no seu ritmo.

Organize o que você está jogando, guarde o que já zerou e escolha o próximo
capítulo da sua coleção.

[![Última versão](https://img.shields.io/github/v/release/takaokensei/replay?label=vers%C3%A3o&color=1687f8)](https://github.com/takaokensei/replay/releases/latest)
[![Licença](https://img.shields.io/badge/licen%C3%A7a-propriet%C3%A1ria-lightgrey)](#licen%C3%A7a)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)

<br />

![REPLAY — biblioteca pessoal de jogos](./docs/images/replay-library.png)

<br />

[Baixar a versão mais recente](https://github.com/takaokensei/replay/releases/latest)
· [Reportar um problema](https://github.com/takaokensei/replay/issues)

</div>

---

## Uma coleção que é sua

REPLAY é uma biblioteca pessoal para reunir seus jogos em um só lugar. Encontre
um título rapidamente, acompanhe seu progresso e mantenha suas notas e sessões
por perto — com uma interface feita para deixar os jogos em primeiro plano.

### O que você pode fazer

- **Organizar sua coleção** por plataforma, gênero e status: jogando, zerado,
  quero jogar, pausado ou abandonado.
- **Encontrar qualquer jogo** com busca, filtros combináveis e ordenação.
- **Marcar favoritos** e acompanhar avaliações e horas jogadas.
- **Registrar sessões** com duração e anotações, além de guardar notas pessoais
  para cada jogo.
- **Importar e exportar** sua biblioteca para levar seus dados com você.
- **Escolher a aparência** clara ou escura.
- **Usar no desktop ou no celular**, com a interface adaptada ao tamanho da tela.

## Baixar

Os instaladores disponíveis estão na página da
[versão mais recente](https://github.com/takaokensei/replay/releases/latest).

| Plataforma | Arquivo | Observação |
| --- | --- | --- |
| Linux x86_64 | `.deb` | Pacote Debian para sistemas `amd64`. |
| macOS ARM64 | `.dmg` | Imagem de disco para Macs Apple Silicon; sem assinatura/notarização Apple. |
| Windows x64 | `.msi` ou `.exe` | Instalador MSI ou NSIS, sem assinatura de código. |
| Android ARM64 | `.apk` | Build **debug** para testes e instalação manual (sideload). |

> **Android:** o APK atual é assinado com chave de debug e destina-se a testes.
> Não é um pacote de publicação na Google Play.

### Instalar no Linux

Baixe o arquivo `.deb` da Release e instale-o com:

```bash
sudo apt install ./REPLAY_1.1.0_amd64.deb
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

Para compilar a aplicação desktop no Linux, instale também as dependências
nativas do Tauri/WebKitGTK. Para Android, configure o Android SDK, JDK 17 e NDK.
O [guia de build mobile](./TAURI_MOBILE_GUIDE.md) contém instruções adicionais.

### Preparar o projeto

```bash
git clone https://github.com/takaokensei/replay.git
cd replay
bun install --frozen-lockfile
```

Inicie o app desktop em modo de desenvolvimento:

```bash
npm run tauri:dev
```

Para desenvolver a interface web sem o shell desktop:

```bash
npm run dev
```

### Verificar e compilar

```bash
npm run build
npm run lint
```

Para criar um pacote desktop Linux `.deb`:

```bash
CARGO_BUILD_JOBS=3 npm run tauri:build -- --bundles deb
```

Para gerar o APK Android ARM64 de debug:

```bash
npm run tauri:android:init -- --ci
npm run tauri:android:build -- --debug --target aarch64 --apk --ci
```

O build Android deve ser executado pelo comando Tauri, que prepara e chama
Gradle com as opções corretas.

## Tecnologias

**React · TypeScript · Vite · Tailwind CSS · Tauri 2 · Rust**

## Licença

Este repositório não declara uma licença de código aberto. Todos os direitos
reservados; consulte o proprietário antes de reutilizar ou redistribuir o
código.
