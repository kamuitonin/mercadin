import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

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
  plugins: [react(), copySqlWasmPlugin()],
  optimizeDeps: {
    exclude: ['sql.js'],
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
