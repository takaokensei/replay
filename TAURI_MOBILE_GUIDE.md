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
