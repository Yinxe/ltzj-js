// 独立的兑换码页面：纯静态文件（`vite build` → dist/），没有自己的服务器。
// `base: './'` 使资源 URL 保持相对，因此可将 dist 目录部署到任意主机或
// 子路径（GitHub Pages、对象存储、CDN）。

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
    // 使用 127.0.0.1 而非 `localhost`：在双栈机器上后者可能只绑定 ::1
    host: '127.0.0.1',
  },
  build: {
    outDir: 'dist',
  },
});
