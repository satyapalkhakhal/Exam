// vite.config.ts
// Dev proxies /api to the exam API (4100) so cookies stay same-origin.
// Camera proctoring: the MediaPipe WASM runtime is served from our own site at
// /proctor/wasm/ (dev: straight from node_modules; build: copied into dist), so the
// face detector never needs a CDN. The model file lives in public/proctor/models.

import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

const WASM_DIR = path.resolve(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
// Only the classic (non-module) vision runtime is loaded: FilesetResolver.forVisionTasks(base).
const WASM_FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];

function proctorWasm(): Plugin {
  return {
    name: 'proctor-wasm',
    configureServer(server) {
      server.middlewares.use('/proctor/wasm', (req, res, next) => {
        const name = (req.url ?? '').split('?')[0]!.replace(/^\//, '');
        if (!WASM_FILES.includes(name)) return next();
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        fs.createReadStream(path.join(WASM_DIR, name)).pipe(res);
      });
    },
    generateBundle() {
      for (const name of WASM_FILES) {
        this.emitFile({ type: 'asset', fileName: `proctor/wasm/${name}`, source: fs.readFileSync(path.join(WASM_DIR, name)) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), proctorWasm()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: {
    port: 5174,
    proxy: { '/api': { target: 'http://localhost:4100', changeOrigin: true } },
  },
});
