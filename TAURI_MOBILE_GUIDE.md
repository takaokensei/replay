# REPLAY — Guia de Build Tauri 2.0 (Android, iOS, macOS, Windows e Linux)

O projeto já está estruturado para **Tauri 2.0** (`src-tauri/`), com:
- Cliente de API centralizado (`src/lib/api.ts`) usando `VITE_API_BASE_URL`
- CORS restrito por allowlist no backend (`server.ts`) já liberando origens Tauri (`tauri://localhost`, `https://tauri.localhost`, `http://tauri.localhost`)
- Permissões mínimas (ACL) separadas para desktop (`src-tauri/capabilities/default.json`) e mobile (`src-tauri/capabilities/mobile.json`)
- Ícones oficiais gerados em `src-tauri/icons/`

---

## 1. Pré-requisitos na sua máquina local

1. **Node.js 20+** e **Rust** (`curl --proto '=https' --tlsv1.2 https://sh.rustup.rs -sSf | sh`)
2. **Para Android (Google Play Store):**
   - Instale o **Android Studio** com Android SDK, SDK Platform-Tools e **NDK**
   - Configure as variáveis `ANDROID_HOME` e `NDK_HOME`
   - Adicione os alvos Rust para Android:
     ```bash
     rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
     ```
3. **Para iOS / macOS (Apple App Store):**
   - Requer **macOS com Xcode** instalado e `xcode-select --install`
   - Instale o CocoaPods (`brew install cocoapods`)
   - Adicione os alvos Rust para iOS:
     ```bash
     rustup target add aarch64-apple-ios x86_64-apple-ios aarch64-apple-ios-sim
     ```

---

## 2. Configurar URL do backend publicado

Antes de gerar o build mobile ou desktop, crie um arquivo `.env.production.local` apontando para a URL pública do seu backend REPLAY (ex.: Cloud Run):

```env
VITE_API_BASE_URL="https://seu-backend-replay.run.app"
```

Se precisar liberar algum domínio extra no servidor Express, defina `ALLOWED_CORS_ORIGINS` nas variáveis de ambiente do Cloud Run.

---

## 3. Comandos de build

### Android (APK para testes / AAB para Google Play Store)
```bash
npm install
npm run tauri:android:init   # cria src-tauri/gen/android (rodar apenas 1 vez)
npm run tauri:android:dev    # abre no emulador ou celular conectado via USB
npm run tauri:android:build  # gera APK e AAB assinado para a Play Store
```

### iOS (Simulador / IPA para Apple App Store)
```bash
npm run tauri:ios:init       # cria projeto Xcode em src-tauri/gen/apple (1 vez)
npm run tauri:ios:dev        # roda no simulador iOS ou iPhone
npm run tauri:ios:build      # gera arquivo para subir via Xcode / TestFlight
```

### Desktop (macOS `.dmg`, Windows `.msi`/`.exe`, Linux `.AppImage`/`.deb`)
```bash
npm run tauri:dev
npm run tauri:build
```

---

## 4. Login com Google nas lojas mobile

O Google bloqueia OAuth web tradicional dentro de WebViews embarcadas no Android/iOS. O modo **biblioteca local offline** funciona imediatamente sem login; para sincronizar com conta Google no app nativo das lojas:
1. Adicione o plugin nativo de Google Sign-In no projeto Android/iOS (ou `tauri-plugin-google-auth`) e configure o **SHA-1** (Android) / **URL Scheme** (iOS) no Console do Firebase.
2. Envie o `idToken` retornado pelo login nativo para `signInWithCredential(auth, GoogleAuthProvider.credential(idToken))`.

---

## 5. Atualização automática via GitHub Releases (`tauri-plugin-updater`)

O aplicativo desktop já verifica automaticamente novas versões ao iniciar usando o endpoint `releases/latest/download/latest.json` do GitHub. Para ativar as assinaturas criptográficas:

1. Gere o par de chaves de assinatura uma única vez:
   ```bash
   npx tauri signer generate -w ~/.tauri/replay.key
   ```
2. Cole o conteúdo da **chave pública** (`replay.key.pub`) no campo `plugins.updater.pubkey` em `src-tauri/tauri.conf.json` e ajuste a URL do repositório em `plugins.updater.endpoints` caso o slug do seu repositório no GitHub seja diferente.
3. No GitHub (**Settings → Secrets and variables → Actions**), adicione:
   - Secret `TAURI_SIGNING_PRIVATE_KEY` (conteúdo de `~/.tauri/replay.key`)
   - Secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (senha criada na etapa 1)
   - Variable `VITE_API_BASE_URL` (URL do backend Cloud Run)
4. Ao atualizar a versão em `src-tauri/tauri.conf.json` e subir uma tag (ex.: `git tag v1.1.0 && git push origin v1.1.0`), o workflow `.github/workflows/release-updater.yml` gera e publica os instaladores assinados + `latest.json` automaticamente.

