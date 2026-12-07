<p align="right"><strong>English</strong> · <a href="./README.ja.md">日本語</a> · <a href="./README.pt-BR.md">Brazilian Portuguese</a></p>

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
    <a href="https://takaokensei.github.io/replay/"><strong>Official site and interactive demo</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/releases/latest">Releases</a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/issues">Report an issue</a>
  </p>

  <p>
    <img alt="Latest version" src="https://img.shields.io/github/v/release/takaokensei/replay?label=version&color=0071E3">
    <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white">
    <img alt="Languages" src="https://img.shields.io/badge/languages-EN%20%7C%20JA%20%7C%20PT--BR-1D1D1F">
    <img alt="Proprietary license" src="https://img.shields.io/badge/license-proprietary-lightgrey">
  </p>
</div>

<br />

<div align="center">
  <img alt="REPLAY personal library with games and anime organized by status" src="./docs/images/replay-library.png" width="100%">
</div>

<br />

**REPLAY** is a personal library for games and anime, designed with Apple-inspired clarity. Find titles quickly, track progress by playtime or episodes, import collections from external accounts, and keep your notes, achievements, and sessions close at hand — all in a clean interface that puts your collection first.

> Explore the interface in your browser with the [**interactive GitHub Pages demo**](https://takaokensei.github.io/replay/). Switch between Games and Anime, browse title details, and open the profile sidebar.

## Features

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/features-dark.svg">
    <img alt="REPLAY features: separate Games and Anime tabs; Steam and Tenrai/MAL catalogs; external collection imports; blurred profile sidebar; playtime charts, journal, and achievements; native desktop, Android, and web apps." src="./docs/images/features-light.svg" width="100%">
  </picture>
</div>

### Catalog and list integrations

- **Games (Steam & Playnite)**: Find high-resolution cover art, official screenshots, metadata, imported achievements and trophies, and compare playtime across platforms.
- **Anime (Tenrai API / MyAnimeList & AniList)**: Search cover art, synopses, studios, and episode information through the [Tenrai API](https://api.tenrai.org/documentation), and import public lists from **MyAnimeList** and **AniList**.
- **Profile sidebar**: A retractable side panel with a subtle background blur, showing playtime, watched episodes, trophies, and pinned favorites.
- **Languages and accessibility**: **English** (default), **Japanese**, and **Brazilian Portuguese**, plus light and dark themes and a **Reduce Transparency** option.

## Downloads

Official installers are available on the [latest release](https://github.com/takaokensei/replay/releases/latest) page.

| Platform | File | Notes |
| :--- | :--- | :--- |
| **Linux x86_64** | `.deb` | Debian package for `amd64` systems. |
| **macOS Apple Silicon** | `.dmg` | ARM64 disk image. Unsigned and not notarized. |
| **Windows x64** | `.msi` and `.exe` | MSI and NSIS installers. |
| **Android / Android TV** | — | Not included in v1.2.0; the Android build did not pass validation. |

> **macOS**: The v1.2.0 app is not signed or notarized by Apple, so Gatekeeper may show a security warning. Only bypass it if you trust the source.
> **Android**: Previous APKs are debug builds for testing and sideloading; they are not signed for Google Play. No APK is included in v1.2.0.
> **Automatic updates**: The *Check for Updates…* feature is available only in the Tauri desktop app, not in the web demo.

### Install on Linux

Download the `.deb` file from the Release and install it with:

```bash
sudo apt install ./REPLAY_1.2.0_amd64.deb
```

## Development

### Requirements

- **Node.js 24+**
- **Bun 1.4.5+**
- **Rust and Cargo** (required to build the Tauri app)

To build the Linux desktop app, also install Tauri/WebKitGTK native dependencies. For Android builds, set up the Android SDK, JDK 17, and NDK, then follow the [native builds workflow](./.github/workflows/native-builds.yml).

### Set up the project

```bash
git clone https://github.com/takaokensei/replay.git
cd replay
bun install --frozen-lockfile
```

### Run the app

```bash
npm run tauri:dev   # Desktop app in development mode
npm run dev         # Web UI and local API only, without the desktop shell
```

### Check and build

```bash
npm run build
npm run lint
```

To create a Linux desktop `.deb` package:

```bash
CARGO_BUILD_JOBS=3 npm run tauri:build -- --bundles deb
```

## Technologies

<p>
  <img alt="React" src="https://img.shields.io/badge/React-20232A?style=flat&logo=react&logoColor=61DAFB">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=flat&logo=vite&logoColor=white">
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat&logo=tailwindcss&logoColor=white">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri_2-24C8DB?style=flat&logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-000000?style=flat&logo=rust&logoColor=white">
</p>

## License

This repository does not provide an open-source license. All rights reserved; contact the owner before reusing or redistributing the code.
