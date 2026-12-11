#!/usr/bin/env node
/**
 * Generates deterministic, Apple Tahoe-styled native installer assets:
 *   - src-tauri/icons/dmg-background.png (1320x800 @2x Retina macOS DMG canvas)
 *   - src-tauri/icons/nsis-sidebar.bmp   (164x314 24-bit BMP3 for Windows NSIS fallback)
 *   - src-tauri/icons/nsis-header.bmp    (150x57  24-bit BMP3 for Windows NSIS fallback)
 */
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const iconsDir = path.join(process.cwd(), 'src-tauri', 'icons');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-installer-assets-'));

function replayLogoGroup(x, y, size) {
  const scale = size / 64;
  return `
  <g transform="translate(${x} ${y}) scale(${scale})">
    <defs>
      <linearGradient id="rpBg" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#42A5FF" />
        <stop offset="48%" stop-color="#0071E3" />
        <stop offset="100%" stop-color="#003EB8" />
      </linearGradient>
      <linearGradient id="rpRim" x1="32" y1="1" x2="32" y2="63" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.62" />
        <stop offset="45%" stop-color="#FFFFFF" stop-opacity="0.16" />
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.05" />
      </linearGradient>
      <linearGradient id="rpArc" x1="16" y1="14" x2="48" y2="50" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.96" />
        <stop offset="65%" stop-color="#CFE7FF" stop-opacity="0.68" />
        <stop offset="100%" stop-color="#A6D4FF" stop-opacity="0.28" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="60" height="60" rx="14.5" fill="url(#rpBg)" />
    <circle cx="32" cy="32" r="20.5" fill="#FFFFFF" fill-opacity="0.11" />
    <path
      d="M46.8 21.8C43.5 16.9 38.1 13.8 31.8 13.8C21.8 13.8 13.8 21.9 13.8 32C13.8 42.1 21.8 50.2 31.8 50.2C41.1 50.2 48.7 43.2 49.7 34.1"
      fill="none"
      stroke="url(#rpArc)"
      stroke-width="3.6"
      stroke-linecap="round"
    />
    <path
      d="M48.4 15.8L48.7 23.1L41.4 22.8"
      fill="none"
      stroke="#FFFFFF"
      stroke-opacity="0.94"
      stroke-width="3.3"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path
      d="M27.6 23.8C27.6 22.1 29.4 21.05 30.88 21.9L42.85 28.88C44.32 29.74 44.32 31.86 42.85 32.72L30.88 39.7C29.4 40.55 27.6 39.5 27.6 37.8V23.8Z"
      fill="#FFFFFF"
      fill-opacity="0.96"
    />
    <rect x="2.5" y="2.5" width="59" height="59" rx="14" fill="none" stroke="url(#rpRim)" stroke-width="1" />
  </g>`;
}

// 1. macOS Retina DMG Background (1320x800 for 660x400 Finder window)
// Finder mounts REPLAY.app at (180, 215) -> 2x (360, 430)
// and Applications symlink at (480, 215) -> 2x (960, 430).
// No fake icons are drawn — only clean recessed drop targets and directional guide.
const dmgSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1320" height="800" viewBox="0 0 1320 800">
  <defs>
    <linearGradient id="dmgCanvas" x1="0" y1="0" x2="0" y2="800" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1E1E22" />
      <stop offset="100%" stop-color="#18181B" />
    </linearGradient>
    <radialGradient id="topGlow" cx="660" cy="110" r="520" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.045" />
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="arrowGrad" x1="560" y1="430" x2="760" y2="430" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#8E8E96" stop-opacity="0.35" />
      <stop offset="100%" stop-color="#0A84FF" stop-opacity="0.95" />
    </linearGradient>
  </defs>

  <rect width="1320" height="800" fill="url(#dmgCanvas)" />
  <rect width="1320" height="800" fill="url(#topGlow)" />

  <!-- Subtle Hairline Framing -->
  <line x1="120" y1="210" x2="1200" y2="210" stroke="#FFFFFF" stroke-opacity="0.06" stroke-width="1" />

  <!-- Wordmark Header -->
  <text
    x="660"
    y="112"
    text-anchor="middle"
    fill="#F5F5F7"
    font-family="DejaVu Sans, Liberation Sans, sans-serif"
    font-size="44"
    font-weight="700"
    letter-spacing="10"
  >REPLAY</text>
  <text
    x="660"
    y="162"
    text-anchor="middle"
    fill="#A1A1AA"
    font-family="DejaVu Sans, Liberation Sans, sans-serif"
    font-size="22"
    font-weight="400"
  >Arraste o REPLAY para Aplicativos  ·  Drag to Applications</text>

  <!-- Left Drop Zone (REPLAY.app sits at 360, 430) -->
  <rect
    x="220"
    y="290"
    width="280"
    height="280"
    rx="56"
    fill="#FFFFFF"
    fill-opacity="0.03"
    stroke="#FFFFFF"
    stroke-opacity="0.09"
    stroke-width="2"
  />

  <!-- Right Drop Zone (Applications sits at 960, 430) -->
  <rect
    x="820"
    y="290"
    width="280"
    height="280"
    rx="56"
    fill="#FFFFFF"
    fill-opacity="0.025"
    stroke="#FFFFFF"
    stroke-opacity="0.11"
    stroke-width="2"
    stroke-dasharray="10 10"
  />

  <!-- Minimalist Directional Arrow -->
  <g>
    <line
      x1="566"
      y1="430"
      x2="744"
      y2="430"
      stroke="url(#arrowGrad)"
      stroke-width="5"
      stroke-linecap="round"
    />
    <path
      d="M722 406 L748 430 L722 454"
      fill="none"
      stroke="#0A84FF"
      stroke-width="5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </g>

  <!-- Quiet Bottom Caption -->
  <text
    x="660"
    y="724"
    text-anchor="middle"
    fill="#71717A"
    font-family="DejaVu Sans, Liberation Sans, sans-serif"
    font-size="18"
    letter-spacing="1.2"
  >Personal Game &amp; Anime Library  ·  macOS</text>
</svg>`;

// 2. Windows NSIS Sidebar BMP (164x314, 24-bit BMP3)
const nsisSidebarSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314" viewBox="0 0 164 314">
  <defs>
    <linearGradient id="sideBg" x1="0" y1="0" x2="0" y2="314" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1E1E22" />
      <stop offset="100%" stop-color="#151518" />
    </linearGradient>
    <radialGradient id="sideGlow" cx="82" cy="96" r="105" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0A84FF" stop-opacity="0.22" />
      <stop offset="100%" stop-color="#0A84FF" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="164" height="314" fill="url(#sideBg)" />
  <rect width="164" height="314" fill="url(#sideGlow)" />
  <line x1="163" y1="0" x2="163" y2="314" stroke="#FFFFFF" stroke-opacity="0.09" stroke-width="1" />
  ${replayLogoGroup(44, 62, 76)}
  <text
    x="82"
    y="168"
    text-anchor="middle"
    fill="#F5F5F7"
    font-family="DejaVu Sans, Liberation Sans, sans-serif"
    font-size="16"
    font-weight="700"
    letter-spacing="3.5"
  >REPLAY</text>
  <text
    x="82"
    y="190"
    text-anchor="middle"
    fill="#9A9AA2"
    font-family="DejaVu Sans, Liberation Sans, sans-serif"
    font-size="10"
  >Jogos &amp; Animes</text>
  <line x1="36" y1="264" x2="128" y2="264" stroke="#FFFFFF" stroke-opacity="0.08" stroke-width="1" />
  <text
    x="82"
    y="286"
    text-anchor="middle"
    fill="#71717A"
    font-family="DejaVu Sans, Liberation Sans, sans-serif"
    font-size="9.5"
  >Windows 64-bit</text>
</svg>`;

// 3. Windows NSIS Header BMP (150x57, 24-bit BMP3)
const nsisHeaderSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="150" height="57" viewBox="0 0 150 57">
  <rect width="150" height="57" fill="#F5F5F7" />
  <line x1="0" y1="56.5" x2="150" y2="56.5" stroke="#E2E2E6" stroke-width="1" />
  ${replayLogoGroup(104, 10, 37)}
  <text
    x="94"
    y="33"
    text-anchor="end"
    fill="#1D1D1F"
    font-family="DejaVu Sans, Liberation Sans, sans-serif"
    font-size="13"
    font-weight="700"
    letter-spacing="2"
  >REPLAY</text>
</svg>`;

function hasCommand(cmd) {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function renderAllWithPlaywright(specs) {
  const htmlByPath = new Map();
  for (const spec of specs) {
    htmlByPath.set(
      `/${spec.baseName}`,
      `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:${spec.width}px;height:${spec.height}px;overflow:hidden;background:transparent;}</style></head><body>${spec.svg}</body></html>`
    );
  }

  const server = http.createServer((req, res) => {
    const html = htmlByPath.get(req.url || '');
    if (!html) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const session = `rp-asset-${process.pid}`;

  try {
    let opened = false;
    for (const spec of specs) {
      const url = `http://127.0.0.1:${port}/${spec.baseName}`;
      if (!opened) {
        await execFileAsync('playwright-cli', [`-s=${session}`, 'open', url]);
        opened = true;
      } else {
        await execFileAsync('playwright-cli', [`-s=${session}`, 'goto', url]);
      }
      await execFileAsync('playwright-cli', [`-s=${session}`, 'resize', String(spec.width), String(spec.height)]);
      await execFileAsync('playwright-cli', [`-s=${session}`, 'screenshot', `--filename=${spec.pngOutPath}`]);
    }
  } finally {
    try {
      await execFileAsync('playwright-cli', [`-s=${session}`, 'close']);
    } catch {
      // Ignore cleanup errors
    }
    server.close();
  }
}

async function main() {
  try {
    fs.mkdirSync(iconsDir, { recursive: true });

    const dmgPng = path.join(iconsDir, 'dmg-background.png');
    const sidebarPng = path.join(tmpDir, 'nsis-sidebar.png');
    const headerPng = path.join(tmpDir, 'nsis-header.png');

    const specs = [
      { baseName: 'dmg-background', svg: dmgSvg, width: 1320, height: 800, pngOutPath: dmgPng },
      { baseName: 'nsis-sidebar', svg: nsisSidebarSvg, width: 164, height: 314, pngOutPath: sidebarPng },
      { baseName: 'nsis-header', svg: nsisHeaderSvg, width: 150, height: 57, pngOutPath: headerPng },
    ];

    if (hasCommand('rsvg-convert')) {
      for (const spec of specs) {
        const svgPath = path.join(tmpDir, `${spec.baseName}.svg`);
        fs.writeFileSync(svgPath, spec.svg, 'utf8');
        execFileSync(
          'rsvg-convert',
          ['-w', String(spec.width), '-h', String(spec.height), '-o', spec.pngOutPath, svgPath],
          { stdio: 'inherit' }
        );
      }
    } else if (hasCommand('playwright-cli')) {
      await renderAllWithPlaywright(specs);
    } else {
      for (const spec of specs) {
        const svgPath = path.join(tmpDir, `${spec.baseName}.svg`);
        fs.writeFileSync(svgPath, spec.svg, 'utf8');
        execFileSync('convert', ['-background', 'none', `MSVG:${svgPath}`, '-strip', spec.pngOutPath], {
          stdio: 'inherit',
        });
      }
    }

    execFileSync(
      'convert',
      [
        sidebarPng,
        '-resize',
        '164x314!',
        '-type',
        'TrueColor',
        '-depth',
        '8',
        `BMP3:${path.join(iconsDir, 'nsis-sidebar.bmp')}`,
      ],
      { stdio: 'inherit' }
    );
    execFileSync(
      'convert',
      [
        headerPng,
        '-resize',
        '150x57!',
        '-type',
        'TrueColor',
        '-depth',
        '8',
        `BMP3:${path.join(iconsDir, 'nsis-header.bmp')}`,
      ],
      { stdio: 'inherit' }
    );
    execFileSync(
      'convert',
      [dmgPng, '-resize', '1320x800!', '-strip', '-define', 'png:color-type=2', dmgPng],
      { stdio: 'inherit' }
    );

    console.log('Generated native installer assets in src-tauri/icons/:');
    for (const file of ['dmg-background.png', 'nsis-sidebar.bmp', 'nsis-header.bmp']) {
      const stat = fs.statSync(path.join(iconsDir, file));
      console.log(`  - ${file} (${stat.size} bytes)`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
