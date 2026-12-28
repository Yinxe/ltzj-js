// Web 控制台的 React 应用。`vite build` 将其输出到 dist/client，服务器
// （server/main.ts）在 API 旁一并提供这些静态文件，从而由单个进程提供全部内容。

import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 开发服务器转发 /api 的目标地址：由 `dev:server` 启动的 API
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
    // 使用 127.0.0.1 而非 `localhost`：在双栈机器上后者可能只绑定 ::1
    host: '127.0.0.1',
    proxy: { '/api': { target: apiTarget } },
  },
  build: {
    outDir: 'dist/client',
  },
});
