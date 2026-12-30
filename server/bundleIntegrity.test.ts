import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Extracts all static ESM chunk imports (`from "./foo-HASH.js"`) from a built
 * JavaScript bundle file and returns unique target chunk filenames.
 */
function extractStaticRelativeChunkImports(source: string): string[] {
  const targets = new Set<string>();
  for (const match of source.matchAll(/from\s*["']\.\/([^"']+\.js)["']/g)) {
    if (match[1]) targets.add(match[1]);
  }
  return Array.from(targets);
}

/**
 * Detects unique directed cycles in a static ESM chunk import graph.
 * Circular static chunks in production Rolldown/Vite builds can evaluate
 * hoisted bindings as `undefined` before initialization (e.g. Radix `displayName`).
 */
function findStaticChunkCycles(
  edges: ReadonlyMap<string, ReadonlyArray<string>>
): string[] {
  const uniqueCycles = new Set<string>();

  function dfs(node: string, stack: string[], onStack: Set<string>): void {
    for (const next of edges.get(node) ?? []) {
      const idx = stack.indexOf(next);
      if (idx !== -1) {
        const cycle = stack.slice(idx);
        const minNode = cycle.reduce((a, b) => (a < b ? a : b));
        const minIdx = cycle.indexOf(minNode);
        const normalized = cycle.slice(minIdx).concat(cycle.slice(0, minIdx));
        uniqueCycles.add(`${normalized.join(' -> ')} -> ${normalized[0]}`);
      } else if (!onStack.has(next)) {
        onStack.add(next);
        dfs(next, stack.concat(next), onStack);
        onStack.delete(next);
      }
    }
  }

  for (const node of edges.keys()) {
    dfs(node, [node], new Set([node]));
  }
  return Array.from(uniqueCycles);
}

test('findStaticChunkCycles detects 2-node and 3-node circular ESM chunk graphs', () => {
  const circular = new Map<string, string[]>([
    ['index.js', ['vendor-radix.js', 'dialog.js']],
    ['dialog.js', ['vendor-radix.js']],
    ['vendor-radix.js', ['dialog.js', 'index.js']],
  ]);
  const cycles = findStaticChunkCycles(circular);
  assert.ok(cycles.length >= 2);
  assert.ok(
    cycles.some((c) => c === 'dialog.js -> vendor-radix.js -> dialog.js')
  );

  const acyclic = new Map<string, string[]>([
    ['index.js', ['dialog.js', 'vendor-react.js']],
    ['dialog.js', ['vendor-react.js']],
    ['vendor-react.js', ['rolldown-runtime.js']],
    ['rolldown-runtime.js', []],
  ]);
  assert.deepEqual(findStaticChunkCycles(acyclic), []);
});

test('production dist/assets bundle graph has zero static ESM chunk cycles', () => {
  const assetsDir = path.resolve(process.cwd(), 'dist', 'assets');
  if (!fs.existsSync(assetsDir)) {
    return;
  }

  const jsFiles = fs
    .readdirSync(assetsDir)
    .filter((file) => file.endsWith('.js'));
  assert.ok(jsFiles.length > 0, 'Expected built JS assets in dist/assets');

  const edges = new Map<string, string[]>();
  for (const file of jsFiles) {
    const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
    edges.set(file, extractStaticRelativeChunkImports(content));
  }

  const cycles = findStaticChunkCycles(edges);
  assert.deepEqual(
    cycles,
    [],
    `Found circular static ESM chunk imports in dist/assets:\n${cycles.join('\n')}`
  );
});
