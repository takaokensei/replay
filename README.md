<p align="right"><strong>English</strong> · <a href="./README.ja.md">日本語</a> · <a href="./README.pt-BR.md">Português (Brasil)</a></p>

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/banner-dark.svg">
    <img alt="REPLAY — Your personal library for games and anime, at your pace." src="./docs/images/banner-light.svg" width="100%">
  </picture>

  <br /><br />

  <a href="https://github.com/takaokensei/replay/releases/latest">
    <img alt="Download the latest release" src="./docs/images/btn-download.svg" width="300">
  </a>

  <br /><br />

  <p>
    <a href="https://takaokensei.github.io/replay/?lang=en"><strong>Official site, interactive demo &amp; install guide</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/releases/latest">Releases</a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/issues">Report an issue</a>
  </p>

  <p>
    <img alt="Latest version" src="https://img.shields.io/github/v/release/takaokensei/replay?label=version&color=0071E3">
    <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-1D1D1F?logo=tauri&logoColor=white">
    <img alt="Languages" src="https://img.shields.io/badge/languages-EN%20%7C%20JA%20%7C%20PT--BR-1D1D1F">
    <img alt="Proprietary license" src="https://img.shields.io/badge/license-proprietary-86868B">
  </p>
</div>

<br />

<div align="center">
  <img alt="REPLAY personal library with games and anime organized by status" src="./docs/images/replay-library.png" width="100%">
</div>

<br />

**REPLAY** is a personal library for games and anime crafted with Apple-inspired calm and precision. Organize your collection across desktop, mobile, and TV, track playtime or episodes, import libraries from external accounts, explore AI-curated recommendations, and watch local or Google Drive episodes in Cinema Mode — all inside a quiet interface that keeps your artwork first.

> Try the live experience in your browser on the [**official interactive demo &amp; installation site**](https://takaokensei.github.io/replay/?lang=en). Switch between Games and Anime, preview the AI Curator, toggle the PostgreSQL offline queue indicator, and explore the glass Profile sidebar.

## Features

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/features-dark.svg">
    <img alt="REPLAY features: separate Games and Anime tabs; Steam and Tenrai/MAL catalogs; external collection imports; blurred profile sidebar; playtime charts, journal, and achievements; native desktop, Android, and web apps." src="./docs/images/features-light.svg" width="100%">
  </picture>
</div>

### What's inside

- **macOS Tahoe &amp; iOS 26 inspired craft**: Neutral surfaces, selective Liquid Glass on floating capsule navigation and controls, spring micro-interactions, Spotlight-style quick search (`⌘K` / `Ctrl+K`), light and dark appearances, and a built-in **Reduce Transparency** mode.
- **Games (Steam &amp; Playnite)**: Search high-resolution cover art, official screenshots, metadata, imported Steam/PSN/Xbox achievements, and compare playtime across platforms.
- **Anime (Tenrai API, MyAnimeList &amp; AniList)**: Browse covers, synopses, studios, and episode progress through the [Tenrai API](https://api.tenrai.org/documentation), sync via MyAnimeList OAuth, or import public lists from **MyAnimeList** and **AniList**.
- **AI Anime Curator**: Personalized recommendations grounded in your library, with an in-app detail and artwork gallery preview powered by MyAnimeList and AniList catalog data.
- **Profile, Genre Analytics &amp; Offline Sync**: Retractable glass Profile panel featuring a **Genre Playtime** chart, trophy summary, pinned favorites, and Cloud SQL **PostgreSQL sync** with a spring-animated offline queue indicator in the top bar.
- **Cinema Mode &amp; Android TV**: Full-screen Google Drive video player with subtitle support, plus dedicated Leanback D-pad and gamepad navigation for Android TV.
- **Three languages**: **English** (default), **日本語**, and **Português (Brasil)**.

## Downloads &amp; Installation

Official builds are published on the [latest release](https://github.com/takaokensei/replay/releases/latest) page. See the [interactive install guide](https://takaokensei.github.io/replay/?lang=en#instalar) for step-by-step setup per OS.

| Platform | Package | Notes |
| :--- | :--- | :--- |
| **Windows x64** | `REPLAY_1.2.0_x64-installer.exe` | **Custom REPLAY native installer** built with Tauri &amp; Rust (replaces generic MSI wizards), plus a branded NSIS updater `.exe`. |
| **macOS Apple Silicon** | `.dmg` | ARM64 disk image. Unsigned and not notarized by Apple. |
| **Linux x86_64** | `.deb` &amp; `install-linux.sh` | Debian package for `amd64`, plus a zero-sudo local install script (`~/.local`). |
| **Android &amp; Android TV (ARM64)** | `.apk` | Dedicated phone and Leanback TV ARM64 debug APKs for sideloading. |

> **macOS**: Releases are currently unsigned and not notarized by Apple, so Gatekeeper may show a warning on first launch. Only bypass it if you trust the official release.
> **Android / Android TV**: Distributed APKs are debug builds intended for testing and sideloading; they are not signed for Google Play.
> **Automatic updates**: *Check for Updates…* is available exclusively in the Tauri desktop app, not in the web demo.

### Quick install commands

**Linux (Debian / Ubuntu):**

```bash
sudo apt install ./REPLAY_1.2.0_amd64.deb
```

**Linux (zero-sudo local install for AppImage / binary):**

```bash
./scripts/install-linux.sh /path/to/REPLAY.AppImage
```

**Windows (PowerShell):**

```powershell
Start-Process .\REPLAY_1.2.0_x64-installer.exe
```

## Development

### Requirements

- **Node.js 24+**
- **Bun 1.4.5+**
- **Rust and Cargo** (required to build the Tauri desktop app and custom Windows installer)

To build the Linux desktop app, also install Tauri/WebKitGTK native dependencies. For Android builds, configure the Android SDK, JDK 17, and NDK according to the [native builds workflow](./.github/workflows/native-builds.yml).

### Set up the project

```bash
git clone https://github.com/takaokensei/replay.git
cd replay
bun install --frozen-lockfile
```

### Run locally

```bash
npm run tauri:dev       # Desktop app in development mode
npm run dev             # Web UI + Express API server (also serves /docs locally)
```

### Verify and build

```bash
npm run build           # Production web bundle
npm run build:installer # Custom REPLAY native installer UI bundle
npm run lint            # TypeScript type-check
npx tsx --test src/lib/*.test.ts
```

To package a Linux `.deb` build:

```bash
CARGO_BUILD_JOBS=3 npm run tauri:build -- --bundles deb
```

## Technologies

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React_19-20232A?style=flat&logo=react&logoColor=61DAFB">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=flat&logo=vite&logoColor=white">
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat&logo=tailwindcss&logoColor=white">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri_2-24C8DB?style=flat&logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-1D1D1F?style=flat&logo=rust&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat&logo=postgresql&logoColor=white">
</p>

## License

This repository does not provide an open-source license. All rights reserved; contact the owner before reusing or redistributing the code.
