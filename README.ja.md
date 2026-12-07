<p align="right"><a href="./README.md">English</a> · <strong>日本語</strong> · <a href="./README.pt-BR.md">Português (Brasil)</a></p>

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/banner-dark.ja.svg">
    <img alt="REPLAY — ゲームとアニメを、自分らしく楽しむためのライブラリ。" src="./docs/images/banner-light.ja.svg" width="100%">
  </picture>

  <br /><br />

  <a href="https://github.com/takaokensei/replay/releases/latest">
    <img alt="最新バージョンをダウンロード" src="./docs/images/btn-download.ja.svg" width="300">
  </a>

  <br /><br />

  <p>
    <a href="https://takaokensei.github.io/replay/"><strong>公式サイト・インタラクティブデモ</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/releases/latest">リリース</a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/issues">問題を報告</a>
  </p>

  <p>
    <img alt="最新バージョン" src="https://img.shields.io/github/v/release/takaokensei/replay?label=%E3%83%90%E3%83%BC%E3%82%B8%E3%83%A7%E3%83%B3&color=0071E3">
    <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white">
    <img alt="対応言語" src="https://img.shields.io/badge/%E8%A8%80%E8%AA%9E-EN%20%7C%20JA%20%7C%20PT--BR-1D1D1F">
    <img alt="プロプライエタリライセンス" src="https://img.shields.io/badge/%E3%83%A9%E3%82%A4%E3%82%BB%E3%83%B3%E3%82%B9-%E3%83%97%E3%83%AD%E3%83%97%E3%83%A9%E3%82%A4%E3%82%A8%E3%82%BF%E3%83%AA-lightgrey">
  </p>
</div>

<br />

<div align="center">
  <img alt="ステータス別に整理されたREPLAYのゲーム・アニメライブラリ" src="./docs/images/replay-library.png" width="100%">
</div>

<br />

**REPLAY**は、ゲームとアニメをまとめて管理できる個人用ライブラリです。Appleのデザイン思想に着想を得た、すっきりとしたインターフェースで、作品を主役にします。タイトルの検索、プレイ時間や視聴話数の記録、外部アカウントからのコレクション取り込み、メモ・実績・プレイ記録の管理ができます。

> [**GitHub Pagesのインタラクティブデモ**](https://takaokensei.github.io/replay/)で、ブラウザーから実際の画面をお試しいただけます。ゲームとアニメの切り替え、作品の詳細表示、プロフィールサイドバーを利用できます。

## 主な機能

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/features-dark.ja.svg">
    <img alt="REPLAYの機能：ゲームとアニメのタブ、SteamとTenrai/MALのカタログ、外部コレクションのインポート、プロフィールサイドバー、プレイ時間グラフ、日記、実績、デスクトップ・Android・Webアプリ。" src="./docs/images/features-light.ja.svg" width="100%">
  </picture>
</div>

### カタログとリスト連携

- **ゲーム（Steam・Playnite）**：高解像度のカバー画像、公式スクリーンショット、メタデータ、インポートした実績・トロフィーを確認し、プラットフォームごとのプレイ時間を比較できます。
- **アニメ（Tenrai API・MyAnimeList・AniList）**：[Tenrai API](https://api.tenrai.org/documentation)からカバー画像、あらすじ、スタジオ、エピソード情報を検索でき、**MyAnimeList**と**AniList**の公開リストをインポートできます。
- **プロフィールサイドバー**：プレイ時間、視聴済みエピソード、トロフィー、ピン留めしたお気に入りを表示する、背景を控えめにぼかしたサイドパネルです。
- **言語とアクセシビリティ**：**English**（デフォルト）、**日本語**、**Português (Brasil)**に対応。ライト／ダークテーマと**透明度を下げる**設定も利用できます。

## ダウンロード

公式インストーラーは[最新リリース](https://github.com/takaokensei/replay/releases/latest)からダウンロードできます。

| プラットフォーム | ファイル | 備考 |
| :--- | :--- | :--- |
| **Linux x86_64** | `.deb` | `amd64`向けDebianパッケージ。 |
| **macOS Apple Silicon** | `.dmg` | ARM64ディスクイメージ。Appleの署名・公証はありません。 |
| **Windows x64** | `.msi` / `.exe` | MSIおよびNSISインストーラー。 |
| **Android / Android TV** | — | v1.2.0には含まれません。Androidビルドの検証が完了していません。 |

> **macOS**：v1.2.0はAppleの署名・公証を受けていないため、Gatekeeperが警告を表示する場合があります。信頼できる配布元から入手した場合に限り、警告を解除してください。
> **Android**：過去のAPKはテスト・サイドロード用のdebugビルドで、Google Play向けの署名はありません。v1.2.0にはAPKは含まれません。
> **自動アップデート**：*アップデートを確認…*機能はTauriデスクトップアプリ専用で、Webデモでは利用できません。

### Linuxへのインストール

Releaseから`.deb`ファイルをダウンロードし、次のコマンドでインストールします。

```bash
sudo apt install ./REPLAY_1.2.0_amd64.deb
```

## 開発

### 必要な環境

- **Node.js 24以上**
- **Bun 1.4.5以上**
- **RustとCargo**（Tauriアプリのビルドに必要）

Linuxデスクトップアプリをビルドするには、Tauri/WebKitGTKのネイティブ依存関係もインストールしてください。AndroidビルドではAndroid SDK、JDK 17、NDKを設定し、[ネイティブビルドworkflow](./.github/workflows/native-builds.yml)を参照してください。

### プロジェクトのセットアップ

```bash
git clone https://github.com/takaokensei/replay.git
cd replay
bun install --frozen-lockfile
```

### アプリの起動

```bash
npm run tauri:dev   # デスクトップアプリを開発モードで起動
npm run dev         # デスクトップシェルなしでWeb UIとローカルAPIを起動
```

### 検証とビルド

```bash
npm run build
npm run lint
```

Linuxデスクトップ用の`.deb`パッケージを作成するには、次を実行します。

```bash
CARGO_BUILD_JOBS=3 npm run tauri:build -- --bundles deb
```

## 使用技術

<p>
  <img alt="React" src="https://img.shields.io/badge/React-20232A?style=flat&logo=react&logoColor=61DAFB">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=flat&logo=vite&logoColor=white">
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat&logo=tailwindcss&logoColor=white">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri_2-24C8DB?style=flat&logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-000000?style=flat&logo=rust&logoColor=white">
</p>

## ライセンス

このリポジトリにはオープンソースライセンスがありません。すべての権利は留保されています。コードの再利用・再配布については、事前に所有者へお問い合わせください。
