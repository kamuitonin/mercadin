import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const posRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(posRoot, '..', '..');
const require = createRequire(import.meta.url);

function escapeInlineScript(js) {
  return js.replace(/<\/script/gi, '<\\/script');
}

function escapeInlineStyle(css) {
  return css.replace(/<\/style/gi, '<\\/style');
}

async function main() {
  console.log('[standalone] Building IIFE bundle with Vite...');
  await build({
    configFile: path.join(posRoot, 'vite.standalone.config.ts'),
    root: posRoot,
  });

  const outDir = path.join(posRoot, 'dist-standalone');
  const jsPath = path.join(outDir, 'bundle.js');
  const cssPath = path.join(outDir, 'bundle.css');
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
  const faviconPath = path.join(posRoot, 'public', 'favicon.svg');

  if (!fs.existsSync(jsPath)) {
    throw new Error(`Missing built JS bundle at ${jsPath}`);
  }

  const jsCode = fs.readFileSync(jsPath, 'utf8');
  const cssCode = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf8') : '';
  const wasmBase64 = fs.readFileSync(wasmPath).toString('base64');
  const faviconBase64 = fs.existsSync(faviconPath)
    ? fs.readFileSync(faviconPath).toString('base64')
    : '';
  const faviconTag = faviconBase64
    ? `\n    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${faviconBase64}" />`
    : '';

  const html = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#161614" />${faviconTag}
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=JetBrains+Mono:wght@500;600;700&display=swap"
      rel="stylesheet"
    />
    <title>Mercadin — Frente de Caixa Local-First</title>
    <style>${escapeInlineStyle(cssCode)}</style>
  </head>
  <body class="bg-[#F6F5F1] text-[#181816] antialiased selection:bg-brand-100 selection:text-brand-900">
    <div id="root"></div>
    <script>window.__MERCADIN_SQL_WASM_BASE64__ = "${wasmBase64}";</script>
    <script>${escapeInlineScript(jsCode)}</script>
  </body>
</html>
`;

  const distHtmlPath = path.join(outDir, 'mercadin.html');
  const rootHtmlPath = path.join(repoRoot, 'mercadin.html');

  fs.writeFileSync(distHtmlPath, html, 'utf8');
  fs.writeFileSync(rootHtmlPath, html, 'utf8');

  const stats = fs.statSync(rootHtmlPath);
  console.log(`[standalone] Wrote ${distHtmlPath} (${stats.size} bytes)`);
  console.log(`[standalone] Wrote ${rootHtmlPath} (${stats.size} bytes)`);
}

main().catch((err) => {
  console.error('[standalone] Build failed:', err);
  process.exit(1);
});
