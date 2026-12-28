# @ltzj/cdkey-web

雷霆战机：集结 兑换码的独立纯前端页面：浏览器直接通过 `@ltzj/cdkey` 拉取社区列表，不经过任何后端。

- 只显示仍然有效的兑换码，按「限时兑换码 / 永久兑换码」两个 Tab 分开。
- 每个兑换码一键复制；复制过的会标记「已复制」，记录只存在本机 `localStorage`。
- 移动端优先布局，跟随系统浅色/深色主题。
- 最近一次成功拉取的列表会缓存在本机，断网时也能查看。

## 开发与构建

```bash
pnpm --filter @ltzj/cdkey-web run dev
pnpm --filter @ltzj/cdkey-web run build   # 产物在 apps/cdkey-web/dist，纯静态文件
pnpm --filter @ltzj/cdkey-web run preview
```

构建产物使用相对路径（`base: './'`），可以把 `dist/` 直接放到任意静态托管或子路径下。

## 部署到 GitHub Pages

仓库自带 `.github/workflows/deploy-cdkey-web.yml`：push 到 `main` 且改动涉及 `apps/cdkey-web`、`packages/cdkey` 或依赖清单时，自动构建并部署。

首次启用需在 GitHub 仓库的 Settings → Pages → Build and deployment → Source 选择 **GitHub Actions**。
部署完成后页面地址为 <https://yinxe.github.io/ltzj-js/>。
