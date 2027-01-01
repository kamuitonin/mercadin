import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pkg = require('./package.json') as { version?: string };

function computeSqlWasmSha256(): string {
  try {
    const wasmSrc = require.resolve('sql.js/dist/sql-wasm.wasm');
    const wasmBytes = fs.readFileSync(wasmSrc);
    return crypto.createHash('sha256').update(wasmBytes).digest('hex');
  } catch (err) {
    console.warn('[mercadin/pos] Could not compute sql-wasm.wasm SHA-256:', err);
    return '';
  }
}

function copySqlWasmPlugin(): Plugin {
  const copyWasm = () => {
    try {
      const wasmSrc = require.resolve('sql.js/dist/sql-wasm.wasm');
      const publicDir = path.resolve(__dirname, 'public');
      const wasmDest = path.join(publicDir, 'sql-wasm.wasm');
      fs.mkdirSync(publicDir, { recursive: true });
      fs.copyFileSync(wasmSrc, wasmDest);
    } catch (err) {
      console.warn('[mercadin/pos] Could not copy sql-wasm.wasm automatically:', err);
    }
  };

  return {
    name: 'copy-sql-wasm',
    buildStart() {
      copyWasm();
    },
    configureServer() {
      copyWasm();
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version ?? '0.1.0'),
    __SQL_WASM_SHA256__: JSON.stringify(computeSqlWasmSha256()),
  },
  plugins: [vue(), copySqlWasmPlugin()],
  optimizeDeps: {
    include: ['sql.js'],
  },
  server: {
    port: 5173,
    host: true,
  },
  preview: {
    port: 4173,
    host: true,
  },
});
