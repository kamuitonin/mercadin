import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const posRoot = path.resolve(__dirname, '..');
const distDir = path.join(posRoot, 'dist');
const workerSrc = path.join(posRoot, 'worker', 'index.mjs');
const outputRoot = path.join(posRoot, '.cloudflare', 'output', 'v1');
const workerDir = path.join(outputRoot, 'workers', 'default');
const bundleDir = path.join(workerDir, 'bundle');
const assetsDir = path.join(workerDir, 'assets');

if (!fs.existsSync(distDir)) {
  throw new Error(`Missing built frontend assets at ${distDir}. Run vite build first.`);
}
if (!fs.existsSync(workerSrc)) {
  throw new Error(`Missing Worker entrypoint at ${workerSrc}.`);
}

fs.rmSync(outputRoot, { recursive: true, force: true });
fs.mkdirSync(bundleDir, { recursive: true });
fs.mkdirSync(assetsDir, { recursive: true });

const rootConfig = {
  producer: { name: 'mercadin', version: '0.1.0' },
  buildContext: { isPreview: false },
};

const workerConfig = {
  name: 'mercadin',
  compatibilityDate: '2026-12-30',
  observability: {
    enabled: true,
    traces: {
      enabled: true,
    },
  },
  assets: {
    notFoundHandling: 'single-page-application',
    runWorkerFirst: true,
  },
  env: {
    ASSETS: { type: 'assets' },
  },
  manifest: {
    type: 'complete',
    mainModule: 'index.mjs',
    modules: {
      'index.mjs': { type: 'esm' },
    },
  },
};

fs.writeFileSync(path.join(outputRoot, 'config.json'), JSON.stringify(rootConfig, null, 2));
fs.writeFileSync(path.join(workerDir, 'worker.config.json'), JSON.stringify(workerConfig, null, 2));
fs.copyFileSync(workerSrc, path.join(bundleDir, 'index.mjs'));
fs.cpSync(distDir, assetsDir, { recursive: true });

console.log(`[cf-output] Assembled Cloudflare Build Output v1 at ${outputRoot}`);
