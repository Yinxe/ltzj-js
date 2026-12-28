// The standalone 兑换码 page: pure static files (`vite build` → dist/), no server of its own.
// `base: './'` keeps the asset URLs relative so the dist folder can be dropped on any host or
// subpath (GitHub Pages, object storage, a CDN).

import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // 127.0.0.1 rather than `localhost`: on a dual-stack machine the latter can bind ::1 only
    host: '127.0.0.1',
  },
  build: {
    outDir: 'dist',
  },
});
