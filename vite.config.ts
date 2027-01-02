import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

import { execFileSync } from 'node:child_process';

function revision() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 8);
  try {
    return execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], { encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch {
    return 'local';
  }
}

export default defineConfig(({ command, mode }) => {
  const firebase = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
  const officialReleaseBuild = command === 'build' && mode === 'production' &&
    process.env.GITHUB_REPOSITORY === 'takaokensei/replay' &&
    ['workflow_dispatch', 'push', 'release'].includes(process.env.GITHUB_EVENT_NAME ?? '') &&
    firebase.projectId === 'asymmetric-rookery-p7jcg' && firebase.messagingSenderId === '1054476492339';
  const tauriDevHost = process.env.TAURI_DEV_HOST;
  const isTauriCli = Boolean(process.env.TAURI_ENV_PLATFORM);

  return {
    define: {
      __REPLAY_OFFICIAL_BUILD__: JSON.stringify(officialReleaseBuild),
      'import.meta.env.VITE_REPLAY_VERSION': JSON.stringify(JSON.parse(fs.readFileSync('package.json', 'utf8')).version),
      'import.meta.env.VITE_REPLAY_REVISION': JSON.stringify((process.env.GITHUB_REF_TYPE === 'tag' ? '' : 'test · ') + revision()),
    },
    clearScreen: false,
    envPrefix: ['VITE_', 'TAURI_ENV_*'],
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." still resolve in production builds,
      // and removes any chat upload artifacts from dist/.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          const distAiStudioAssets = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(distAiStudioAssets)) {
            fs.rmSync(distAiStudioAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    build: {
      sourcemap: false,
      rolldownOptions: {
        output: {
          codeSplitting: {
            includeDependenciesRecursively: false,
            groups: [
              {
                name: 'vendor-react',
                test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
                priority: 40,
              },
              {
                name: 'vendor-firebase',
                test: /[\\/]node_modules[\\/]@firebase[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-motion',
                test: /[\\/]node_modules[\\/](?:motion|framer-motion)[\\/]/,
                priority: 25,
              },
              // Note: Do NOT force `@radix-ui/*` into a non-recursive manual chunk —
              // its transitive deps (react-remove-scroll, @floating-ui/*, aria-hidden)
              // land in `dialog` / `index`, creating circular ESM chunks that crash at
              // runtime (`Cannot read properties of undefined (reading 'displayName')`).
              {
                name: 'vendor-media',
                test: /[\\/]node_modules[\\/]mp4-muxer[\\/]/,
                priority: 10,
              },
            ],
          },
        },
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'motion/react',
        'mp4-muxer',
        '@firebase/app',
        '@firebase/auth',
        '@radix-ui/react-context-menu',
        '@radix-ui/react-dialog',
        '@radix-ui/react-dropdown-menu',
        '@radix-ui/react-popover',
        '@radix-ui/react-slot',
        '@radix-ui/react-tooltip',
        '@tauri-apps/api/app',
        '@tauri-apps/api/core',
        '@tauri-apps/api/event',
        '@tauri-apps/api/window',
        '@tauri-apps/plugin-opener',
        '@tauri-apps/plugin-process',
        '@tauri-apps/plugin-updater',
        'clsx',
        'tailwind-merge',
        'class-variance-authority',
      ],
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        'lucide-react': path.resolve(__dirname, 'src/lib/icons.tsx'),
      },
    },
    server: {
      port: isTauriCli ? 3000 : undefined,
      strictPort: isTauriCli,
      host: tauriDevHost || false,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr:
        process.env.DISABLE_HMR === 'true'
          ? false
          : tauriDevHost
            ? {
                protocol: 'ws',
                host: tauriDevHost,
                port: 1421,
              }
            : true,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: ['**/src-tauri/**'],
            },
    },
  };
});
