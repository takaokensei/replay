// The system browser must be able to render and cancel sign-in without a CDN.
import { build } from 'vite';

await build({
  configFile: false,
  publicDir: false,
  build: {
    outDir: 'src-tauri/target/desktop-auth',
    emptyOutDir: true,
    lib: { entry: 'src/lib/desktop-auth-browser.ts', formats: ['es'], fileName: () => 'auth.js' },
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
