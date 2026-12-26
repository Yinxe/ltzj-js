// The React app of the web console. `vite build` writes it to dist/client, which the server
// (server/main.ts) hands out next to the API, so that one process serves everything.

import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// where the dev server forwards /api: the API started by `dev:server`
const apiTarget = process.env.LTZJ_WEB_API ?? 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  server: {
    // 127.0.0.1 rather than `localhost`: on a dual-stack machine the latter can bind ::1 only
    host: '127.0.0.1',
    proxy: { '/api': { target: apiTarget } },
  },
  build: {
    outDir: 'dist/client',
  },
});
