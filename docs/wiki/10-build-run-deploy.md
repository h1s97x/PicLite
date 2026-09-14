# 10 · 运行、构建与部署

## 10.1 环境要求

| 项 | 要求 |
| --- | --- |
| Node.js | `>= 22.13.0`（CI 与 Docker 用 **24**） |
| npm | 随 Node；使用 `package-lock.json`（`npm ci`） |
| Rust | 仅桌面端需要（stable，edition 2021） |
| 系统库（Linux 桌面） | `webkit2gtk-4.1`、`libayatana-appindicator3-dev`、`librsvg2-dev`、`libssl-dev`、`libgtk-3-dev` |
| Tauri CLI | `npm run desktop:*` 通过 `@tauri-apps/cli` 调用 |

## 10.2 NPM 脚本总表

| 脚本 | 命令 | 说明 |
| --- | --- | --- |
| `dev` | `WRANGLER_LOG_PATH=.wrangler/wrangler.log vinext dev` | 本地开发（默认 `http://localhost:3000`） |
| `build` | `vinext build` | 构建 Workers/服务端产物到 `dist/` |
| `start` | `vinext start` | 运行已构建产物 |
| `test` | `web:test` + `desktop:test` | 全量测试 |
| `web:test` | `npm run build && node --test tests/rendered-html.test.mjs tests/compression-policy.test.mjs` | 先构建再测渲染产物与策略 |
| `desktop:test` | `node --experimental-strip-types --test tests/operation-feedback.test.mjs tests/watch-settings.test.mjs && npm run desktop:renderer && cargo test --manifest-path src-tauri/Cargo.toml` | 前端逻辑测试 + 渲染器构建 + Rust 单测 |
| `lint` | `eslint .`（忽略 dist/.next/desktop-dist/pages-dist/release/src-tauri/target） | 代码检查 |
| `db:generate` | `drizzle-kit generate` | 生成迁移（可选） |
| `desktop:dev` | `tauri dev` | 桌面端热重载开发 |
| `desktop:renderer:dev` | `vite --config vite.desktop.config.ts` | 只跑渲染器（端口 1420） |
| `desktop:renderer` | `vite build --config vite.desktop.config.ts` | 构建渲染器到 `desktop-dist/` |
| `pages:build` | `vite build --config vite.pages.config.ts` | 构建 Pages 静态站到 `pages-dist/` |
| `desktop:build` | `tauri build` | 当前平台打包 |
| `desktop:build:win[:arm64]` | `tauri build --target x86_64-pc-windows-msvc / aarch64-pc-windows-msvc` | Windows |
| `desktop:build:mac:arm64 / :x64` | `--target aarch64-apple-darwin / x86_64-apple-darwin` | macOS |
| `desktop:build:linux:arm64 / :x64` | `--target aarch64-unknown-linux-gnu / x86_64-unknown-linux-gnu` | Linux |

## 10.3 三种构建配置对比

| 配置 | root | base | outDir | server | 插件 |
| --- | --- | --- | --- | --- | --- |
| `vite.config.ts`（默认） | 项目根 | `/` | `dist/` | 3000（Codex seatbelt 下改用轮询 HMR） | `vinext()` + `sites()` + `cloudflare()` |
| `vite.desktop.config.ts` | `desktop` | `./` | `desktop-dist/` | 1420（`strictPort`） | `react()` |
| `vite.pages.config.ts` | `desktop` | `/PicLite/` | `pages-dist/` | — | `react()` |
| `next.config.ts` | — | — | — | — | `output: "standalone"`（供 Docker/systemd） |

`vite.config.ts` 的两个细节：
- 从 `.openai/hosting.json` 读取 `d1` / `r2` 绑定，注入本地 `cloudflare()` 配置（未配置则为空数组）。
- `CODEX_SANDBOX=seatbelt` 时关闭 FSEvents 改用轮询（macOS Seatbelt 会阻断 FSEvents）。

## 10.4 本地开发

### Web
```bash
npm ci
npm run dev          # http://localhost:3000
```

### 桌面
```bash
npm ci
npm run desktop:dev  # 自动构建 desktop-dist 并启动 Tauri
```
只想调 UI 不想编译 Rust：
```bash
npm run desktop:renderer:dev   # http://localhost:1420
```
在浏览器中打开 `localhost`（或 `127.0.0.1`）时，`tauri-bridge.ts` 会注入 **noop 桩**，`window.picLite` 存在但原生能力会报错——可用来调试悬浮窗布局。

### 常用校验
```bash
npm run lint
npm test             # 或分别执行 npm run web:test / npm run desktop:test
```

## 10.5 桌面端打包

```bash
npm run desktop:build                 # 当前平台
npm run desktop:build:win             # Windows x64 (nsis, msi)
npm run desktop:build:mac:arm64       # macOS Apple Silicon (dmg)
npm run desktop:build:linux:x64       # Linux (appimage, deb)
```

产物位于 `src-tauri/target/<target>/release/bundle/`。
`tauri.conf.json` 关键配置：
- `frontendDist: "../desktop-dist"`、`devUrl: "http://localhost:1420"`
- `beforeDevCommand` / `beforeBuildCommand` 调用 Vite
- 主窗口：`main`，1120×700，最小 820×540，居中，标题栏样式 `Overlay`
- macOS：`macOSPrivateApi: true`（透明窗口与激活策略切换）
- `signingIdentity: "-"`，Windows 走 ad-hoc 签名（需本地证书才能正式签名）
- `security.csp = null`

## 10.6 自托管（Docker）

### 构建
```bash
docker compose -f docker-compose.build.yml build   # 产出 piclite:local
```

### 运行官方镜像
```bash
export PICLITE_TAG=latest
export PICLITE_PORT=3456
docker compose up -d
```
`docker-compose.yml` 使用 `ghcr.io/amiaoapp/piclite:${PICLITE_TAG:-latest}`，健康检查每 30 s 请求 `http://127.0.0.1:3456/`。

### Dockerfile 要点
- 三阶段：`dependencies`（`npm ci`）→ `builder`（`npm run build`）→ `runner`（仅拷贝 `dist/standalone`）。
- 运行时以**非 root** 用户 `piclite` 运行，`ENV NODE_ENV=production HOST=0.0.0.0 PORT=3456`。
- `HEALTHCHECK` 用 `node -e` + `fetch` 自探测。
- `CMD ["node", "server.js"]`。

## 10.7 自托管（裸机）

### systemd
`deploy/systemd/piclite.service`：
- `WorkingDirectory=/opt/piclite/dist/standalone`
- `Environment=HOST=127.0.0.1 PORT=3000`
- `ExecStart=/usr/bin/node server.js`
- 安全加固：`NoNewPrivileges`、`PrivateTmp`、`ProtectSystem=strict`、`ProtectHome`

```bash
sudo useradd --system --home /opt/piclite piclite
sudo cp deploy/systemd/piclite.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now piclite
```

### Nginx 反代
`deploy/nginx/piclite.conf`：
- `proxy_pass http://127.0.0.1:3000`
- `client_max_body_size 100m`（图片上传）
- 透传 `Host` / `X-Real-IP` / `X-Forwarded-For` / `X-Forwarded-Proto`
- `proxy_buffering off`

> `app/layout.tsx` 的 `generateMetadata()` 会读取 `x-forwarded-host` 生成正确的 metadataBase，因此反代必须透传 Host 相关头。

## 10.8 CI/CD 工作流（`.github/workflows/`）

| 工作流 | 触发 | 关键步骤 |
| --- | --- | --- |
| `release-desktop.yml` | `workflow_dispatch` 或 tag `v*` | 矩阵：Windows x64/ARM64、macOS arm64/x64、Linux x64/arm64；`npm ci` → `tauri build --target … --bundles …` → 上传 Release 资产 |
| `release-docker.yml` | `workflow_dispatch`（可传 version）或 push `main` / tag `v*` | QEMU + Buildx → 登录 `ghcr.io` → `docker/metadata-action` 生成标签 → 构建推送多架构镜像 |
| `deploy-pages.yml` | `workflow_dispatch` 或 push `main` | Node 24 → `npm ci` → `npm run pages:build` → `upload-pages-artifact`（`pages-dist`）→ `deploy-pages` |
| `deploy-server.yml` | `workflow_dispatch` | 配置 SSH（`SERVER_SSH_KEY` / `SERVER_KNOWN_HOSTS`）→ 远程 `git pull --ff-only && docker compose up -d --build --remove-orphans` |

所需 Secrets：`SERVER_SSH_KEY`、`SERVER_KNOWN_HOSTS`、`SERVER_HOST`、`SERVER_USER`、`SERVER_PATH`；`GITHUB_TOKEN` 用于 GHCR 与 Pages。

## 10.9 发布前检查清单

1. 同步版本号：`package.json.version`、`src-tauri/Cargo.toml.version`、`src-tauri/tauri.conf.json.version`；更新 `package.json.releaseDate`。
2. 更新 `docs/RELEASE-<version>.md`。
3. `npm run lint` 与 `npm test` 全绿。
4. 桌面端在目标平台各跑一次 `npm run desktop:build:<platform>`。
5. 打 tag `v<version>` 触发桌面与 Docker 发布。

## 10.10 便携模式（Windows）

`run()` 开头检测便携目录（`portable_directory()`）：若存在，`config_dir` 与 `data_dir` 切到应用同目录，便于 U 盘携带。详见 `docs/PORTABLE.txt`。
