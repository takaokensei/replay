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
    <a href="https://takaokensei.github.io/replay/?lang=ja"><strong>公式サイト・インタラクティブデモ・導入ガイド</strong></a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/releases/latest">リリース</a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/takaokensei/replay/issues">問題を報告</a>
  </p>

  <p>
    <img alt="最新バージョン" src="https://img.shields.io/github/v/release/takaokensei/replay?label=%E3%83%90%E3%83%BC%E3%82%B8%E3%83%A7%E3%83%B3&color=0071E3">
    <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-1D1D1F?logo=tauri&logoColor=white">
    <img alt="対応言語" src="https://img.shields.io/badge/%E8%A8%80%E8%AA%9E-EN%20%7C%20JA%20%7C%20PT--BR-1D1D1F">
    <img alt="プロプライエタリライセンス" src="https://img.shields.io/badge/%E3%83%A9%E3%82%A4%E3%82%BB%E3%83%B3%E3%82%B9-%E3%83%97%E3%83%AD%E3%83%97%E3%83%A9%E3%82%A4%E3%82%A8%E3%82%BF%E3%83%AA-86868B">
  </p>
</div>

<br />

<div align="center">
  <img alt="ステータス別に整理されたREPLAYのゲーム・アニメライブラリ" src="./docs/images/replay-library.png" width="100%">
</div>

<br />

**REPLAY**は、ゲームとアニメをまとめて管理できる個人用ライブラリです。Appleのデザイン思想に着想を得た静かで端正なインターフェースで、デスクトップ・モバイル・TVを問わず作品を主役にします。プレイ時間や視聴話数の記録、外部アカウントからのコレクション取り込み、AIキュレーションによる作品発見、シネマモードでの再生までひとつに統合しています。

> [**公式サイトのインタラクティブデモ＆インストールガイド**](https://takaokensei.github.io/replay/?lang=ja)で、ブラウザーから実際の操作感を体験できます。ゲームとアニメの切り替え、AIキュレーション、PostgreSQLオフライン同期バッジ、プロフィールパネルをお試しください。

## 主な機能

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/features-dark.ja.svg">
    <img alt="REPLAYの機能：ゲームとアニメのタブ、SteamとTenrai/MALのカタログ、外部コレクションのインポート、プロフィールサイドバー、プレイ時間グラフ、日記、実績、デスクトップ・Android・Webアプリ。" src="./docs/images/features-light.ja.svg" width="100%">
  </picture>
</div>

### ハイライト

- **macOS Tahoe &amp; iOS 26 に着想を得た洗練されたUI**：ニュートラルな色彩設計、フローティングカプセル型の Liquid Glass ナビゲーション、スプリング物理のマイクロインタラクション、Spotlight風のクイック検索（`⌘K` / `Ctrl+K`）、ライト／ダークテーマ、**透明度を下げる**モードに対応。
- **ゲーム（Steam・Playnite）**：高解像度のカバー画像、公式スクリーンショット、メタデータ、Steam／PSN／Xboxの実績・トロフィーを確認し、プラットフォーム別のプレイ時間を比較できます。
- **アニメ（Tenrai API・MyAnimeList・AniList）**：[Tenrai API](https://api.tenrai.org/documentation)からカバー画像・あらすじ・制作会社・話数を取得でき、MyAnimeList OAuth同期や **MyAnimeList**・**AniList** 公開リストのインポートに対応します。
- **アプリ内詳細付き AIキュレーション**：あなたのライブラリ傾向をもとにアニメを提案。作品カードをクリックすると、MyAnimeList・AniList カタログに基づくあらすじやギャラリーをアプリ内でそのまま閲覧できます。
- **プロフィール・ジャンル別分析・オフライン同期**：ガラス調サイドバーで**ジャンル別プレイ時間グラフ**、実績集計、ピン留めお気に入りを表示。トップバーの同期バッジとともに **Cloud SQL PostgreSQL** のオフラインキュー同期をサポートします。
- **シネマモード &amp; Android TV**：字幕対応のGoogle Driveフルスクリーン再生と、Android TV（Leanback）向けのリモコン・ゲームパッド操作に対応。
- **3言語対応**：**English**（デフォルト）、**日本語**、**Português (Brasil)**。

## ダウンロードとインストール

公式パッケージは[最新リリース](https://github.com/takaokensei/replay/releases/latest)から入手できます。OSごとの詳しい手順は[インストールガイド](https://takaokensei.github.io/replay/?lang=ja#instalar)もご覧ください。

| プラットフォーム | ファイル | 備考 |
| :--- | :--- | :--- |
| **Windows x64** | `REPLAY_1.2.0_x64-installer.exe` | Tauri + Rust 製の **REPLAY 専用ネイティブインストーラー**（汎用MSIウィザードを刷新）。自動更新用の NSIS `.exe` も同梱。 |
| **macOS Apple Silicon** | `.dmg` | ARM64ディスクイメージ。Appleの署名・公証はありません。 |
| **Linux x86_64** | `.deb` / `install-linux.sh` | `amd64` 向け Debian パッケージ、および `sudo` 不要のローカル導入スクリプト（`~/.local`）。 |
| **Android / Android TV (ARM64)** | `.apk` | スマホ版・Android TV（Leanback）版のARM64 debug APK（サイドロード用）。 |

> **macOS**：現在のビルドはAppleの署名・公証を受けていないため、初回起動時にGatekeeperの警告が表示される場合があります。公式リリースを信頼できる場合のみ解除してください。
> **Android / Android TV**：配布APKはテスト・サイドロード用のdebugビルドであり、Google Play向けの署名はありません。
> **自動アップデート**：*アップデートを確認…*機能はTauriデスクトップアプリ専用で、Webデモでは利用できません。

### クイックインストールコマンド

**Linux（Debian / Ubuntu）：**

```bash
sudo apt install ./REPLAY_1.2.0_amd64.deb
```

**Linux（sudo不要のローカル導入：AppImage / バイナリ）：**

```bash
./scripts/install-linux.sh /path/to/REPLAY.AppImage
```

**Windows（PowerShell）：**

```powershell
Start-Process .\REPLAY_1.2.0_x64-installer.exe
```

## 開発

### 必要な環境

- **Node.js 24以上**
- **Bun 1.4.5以上**
- **RustとCargo**（TauriデスクトップアプリおよびWindows専用インストーラーのビルドに必要）

Linuxデスクトップアプリをビルドするには、Tauri/WebKitGTKのネイティブ依存関係もインストールしてください。AndroidビルドではAndroid SDK、JDK 17、NDKを設定し、[ネイティブビルドworkflow](./.github/workflows/native-builds.yml)を参照してください。

### プロジェクトのセットアップ

```bash
git clone https://github.com/takaokensei/replay.git
cd replay
bun install --frozen-lockfile
```

### ローカルで起動

```bash
npm run tauri:dev       # デスクトップアプリを開発モードで起動
npm run dev             # Web UI + Express APIサーバー（/docs もローカル配信）
```

### 検証とビルド

```bash
npm run build           # 本番用Webバンドル
npm run build:installer # REPLAY専用インストーラーUIのビルド
npm run lint            # TypeScript型チェック
npx tsx --test src/lib/*.test.ts
```

Linuxデスクトップ用の`.deb`パッケージを作成するには、次を実行します。

```bash
CARGO_BUILD_JOBS=3 npm run tauri:build -- --bundles deb
```

## 使用技術

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React_19-20232A?style=flat&logo=react&logoColor=61DAFB">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=flat&logo=vite&logoColor=white">
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat&logo=tailwindcss&logoColor=white">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri_2-24C8DB?style=flat&logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-1D1D1F?style=flat&logo=rust&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat&logo=postgresql&logoColor=white">
</p>

## ライセンス

このリポジトリにはオープンソースライセンスがありません。すべての権利は留保されています。コードの再利用・再配布については、事前に所有者へお問い合わせください。
