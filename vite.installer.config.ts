import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

/**
 * Standalone Vite build for the REPLAY Native Windows Installer (`src-installer/`).
 * Produces a lightweight, offline-ready bundle in `dist-installer/` with relative
 * asset paths (`base: './'`) so Tauri embeds it directly inside `REPLAY-Setup.exe`.
 */
export default defineConfig({
  base: './',
  publicDir: false,
  clearScreen: false,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  build: {
    outDir: 'dist-installer',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: path.resolve(import.meta.dirname, 'installer.html'),
      },
    },
  },
});
