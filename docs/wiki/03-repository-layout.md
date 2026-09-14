# 03 · 目录结构与模块职责

## 3.1 顶层结构

```
/workspace
├── app/                    # Web/桌面共用的 React 工作台（Next 风格路由目录）
├── desktop/                # 桌面端渲染器：悬浮窗、设置、Tauri 桥
├── src-tauri/              # Tauri 2 + Rust 原生后端
├── worker/                 # Cloudflare Worker 入口（vinext app-router）
├── db/                     # Drizzle ORM 入口（默认空，按需启用 D1）
├── drizzle/                # 迁移元数据
├── build/                  # 构建期资源与 Vite 插件（sites-vite-plugin.ts）
├── deploy/                 # 自托管部署样例（nginx / systemd）
├── docs/                   # 文档（本 Wiki 位于 docs/wiki/）
├── examples/d1/            # D1 + Drizzle 的可选示例
├── public/                 # 静态资源（og.png 等）
├── scripts/                # 一次性脚本（托盘图标生成）
├── tests/                  # node --test 用例 + CDP 冒烟
├── types/                  # 第三方模块类型补丁（gifenc.d.ts）
├── *.config.ts             # next / vite(×3) / drizzle / postcss / eslint
├── Dockerfile, docker-compose*.yml
└── package.json
```

## 3.2 `app/` — 工作台（约 4400 行核心）

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `layout.tsx` | 40 | 根布局；`generateMetadata()` 依据 `x-forwarded-host` 动态生成 metadataBase / OG / Twitter |
| `page.tsx` | 12 | 首页，直接渲染 `<PicLiteApp />` |
| `piclite-app.tsx` | 4411 | **核心**：类型定义、`NativeBridge` 契约、压缩管线、工作台/监控/重命名/图库/设置视图、拖放区、插件运行时 |
| `compression-policy.ts` | 36 | 智能择优策略（候选格式、节省字节门槛）纯函数，被单测覆盖 |
| `chatgpt-auth.ts` | 86 | 预留的 ChatGPT 登录头解析（`oai-authenticated-user-*`）与登录/登出跳转，安全校验 returnTo |
| `globals.css` | 1995 | 主题变量、组件样式、桌面/拖放根类 |

## 3.3 `desktop/` — 桌面渲染层

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `index.html` | — | 渲染器 HTML 壳（`#root`） |
| `renderer.tsx` | 27 | **入口分发**：按 `windowLabel` 决定挂载 `PicLiteDesktopApp` 还是 `PicLiteApp`（并先启动监控） |
| `tauri-bridge.ts` | 368 | 注入 `window.picLite`：真实 Tauri 实现 + localhost noop 桩；Base64 编解码；事件订阅封装 |
| `clop-types.ts` | 266 | 悬浮窗侧类型：`DesktopSettings`、`WatcherSettings`、`PicLiteBridge` |
| `clop-store.ts` | 229 | 悬浮窗设置持久化：`DEFAULT_SETTINGS`、`loadSettings`、`saveSettings`、`subscribeSettings`、旧键迁移 |
| `clop-desktop-app.tsx` | 1084 | 悬浮结果窗 + 批量优化 + 设置面板 UI |
| `clop-desktop.css` | 346 | 悬浮窗专属样式 |
| `clop-icons.tsx` | 45 | 内联 SVG 图标表 |
| `watcher-runtime.ts` | 26 | `startSavedWatchTasks()`：主窗口保持存活时同步监控任务到 Rust |
| `operation-feedback.ts` | 19 | `copyImageWithFeedback()`：复制结果并给出成功/失败提示 |

## 3.4 `src-tauri/` — Rust 后端

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `src/lib.rs` | 7622 | 全部命令、状态、编解码、监控、上传、托盘、窗口管理 + `#[cfg(test)]` 单测 |
| `src/main.rs` | 5 | `fn main() { piclite_lib::run(); }` |
| `build.rs` | — | `tauri-build` |
| `capabilities/default.json` | 17 | 权限白名单（窗口 main/dropzone/preferences） |
| `tauri.conf.json` | 56 | 窗口、打包、图标、macOS 私有 API、ad-hoc 签名 |
| `Cargo.toml` | 54 | 依赖与 release profile（`panic=abort`, `lto`, `opt-level="s"`, `strip`） |
| `icons/` | — | 应用图标 + `tray-light.png` / `tray-dark.png`（由 `scripts/generate-tray-icons.mjs` 生成） |

## 3.5 其他目录

| 目录 | 说明 |
| --- | --- |
| `worker/` | `index.ts` 拦截 `/_vinext/image` 走 Cloudflare Images，其余交给 `vinext/server/app-router-entry`；`cloudflare.d.ts` 声明 `env` |
| `db/` | `schema.ts` 默认为空（`export {}`），`index.ts` 的 `getDb()` 在未绑定 D1 时抛错并给出排查提示 |
| `examples/d1/` | `app/api/notes/route.ts` + `db/schema.ts`，演示如何接入 D1 |
| `build/` | `sites-vite-plugin.ts`：构建收尾时把 `.openai/hosting.json` 与 `drizzle/` 拷进 `dist/.openai` |
| `deploy/` | `nginx/piclite.conf`（反代 127.0.0.1:3000，100 MB body）、`systemd/piclite.service`（用户 `piclite`、安全加固项） |
| `scripts/` | `generate-tray-icons.mjs`（依赖 `sharp`，生成浅色/深色托盘图） |
| `tests/` | 见 [12-测试与质量保障](12-testing.md) |
| `types/` | `gifenc.d.ts`：`quantize` / `applyPalette` / `GIFEncoder` 类型声明 |
| `.github/workflows/` | `release-desktop.yml`、`release-docker.yml`、`deploy-pages.yml`、`deploy-server.yml` |

## 3.6 模块依赖边界

```
app/piclite-app.tsx
    ├── app/compression-policy.ts      （纯策略，无副作用）
    ├── desktop/clop-store.ts          （读写悬浮窗设置键）
    ├── @tauri-apps/plugin-autostart   （开机自启）
    ├── gifenc                         （GIF 量化/编码）
    └── package.json                   （版本号与发布日期）

desktop/clop-desktop-app.tsx
    ├── desktop/clop-store.ts
    ├── desktop/clop-types.ts
    ├── desktop/operation-feedback.ts
    ├── desktop/clop-icons.tsx
    └── window.picLite（由 tauri-bridge.ts 注入）

desktop/watcher-runtime.ts → clop-store + clop-types
desktop/renderer.tsx       → tauri-bridge（副作用导入）+ 动态 import 上面两者

src-tauri/src/lib.rs       → 独立进程，仅通过 invoke/event 与前端通信
```

**约束**：`app/` 不直接 `import` `desktop/tauri-bridge.ts`（否则 Web 构建会引入 Tauri API），而是通过 `window.picLite` 在运行时获得能力。唯一的例外是 `app/piclite-app.tsx` 导入 `desktop/clop-store.ts`（纯 localStorage 逻辑，无 Tauri 依赖）。
