# 09 · 依赖关系

## 9.1 运行时依赖（前端）

全部声明在 `package.json` 的 `devDependencies`（本项目把所有前端依赖放在 devDependencies，构建产物为静态/Node bundle）。

| 包 | 版本 | 用途 | 使用者 |
| --- | --- | --- | --- |
| `react` / `react-dom` | 19.2.6 | UI 运行时 | 全项目 |
| `next` | 16.2.6 | 类型/约定兼容（`layout.tsx`、`generateMetadata`） | `app/` |
| `vinext` | 0.0.50 | **实际构建器**：`vinext dev/build/start`（Vite 上的 Next 兼容层） | 脚本 |
| `vite` | 8.0.13 | 底层构建 | 三个 vite 配置 |
| `@vitejs/plugin-react` | 6.0.2 | React 刷新 + JSX | vite 配置 |
| `@vitejs/plugin-rsc` | 0.5.26 | RSC 支持 | vinext |
| `react-server-dom-webpack` | 19.2.6 | RSC 运行时 | vinext |
| `tailwindcss` / `@tailwindcss/postcss` | 4.2.1 | 样式 | `app/globals.css` |
| `gifenc` | 1.0.3 | GIF 量化 + 编码（`quantize` / `applyPalette` / `GIFEncoder`） | `app/piclite-app.tsx`（类型见 `types/gifenc.d.ts`） |
| `@tauri-apps/api` | ^2.11.0 | `invoke` / `listen` / 窗口 / Webview | `desktop/tauri-bridge.ts` |
| `@tauri-apps/plugin-autostart` | ^2.5.1 | 开机自启 | `app/piclite-app.tsx` |
| `@tauri-apps/plugin-global-shortcut` | ^2.3.2 | 全局快捷键（前端侧注册辅助） | 设置视图 |
| `drizzle-orm` / `drizzle-kit` | 0.45.2 / 0.31.10 | 可选 D1 ORM | `db/`、`examples/d1/` |
| `@cloudflare/vite-plugin` | 1.37.1 | Workers/Pages 适配 | `vite.config.ts` |
| `wrangler` | 4.92.0 | Workers CLI / 日志 | dev/build 脚本 |
| `typescript` | 5.9.3 | 类型检查 | 全局 |
| `eslint` + `eslint-config-next` + `typescript-eslint` + `eslint-plugin-react-hooks` | 9.39.4 / 16.2.6 / 8.59.3 / 7.1.1 | Lint | `eslint.config.mjs` |

> 注意：仓库**没有** `dependencies` 段，运行时依赖也在 `devDependencies`；`next.config.ts` 的 `output: "standalone"` 产出自包含 bundle。

## 9.2 运行时依赖（Rust，`src-tauri/Cargo.toml`）

| crate | 版本 | 用途 |
| --- | --- | --- |
| `tauri` | 2（features: `tray-icon`, `macos-private-api`, `image-png`） | 应用框架 |
| `tauri-build` | 2 | 构建脚本 |
| `tauri-plugin-single-instance` | 2 | 单实例（**必须最先注册**） |
| `tauri-plugin-autostart` | 2 | 开机自启 |
| `tauri-plugin-dialog` | 2 | 文件选择对话框 |
| `tauri-plugin-notification` | 2 | 系统通知 |
| `tauri-plugin-global-shortcut` | 2 | 全局快捷键 |
| `image` | 0.25（default-features = false，启用 `bmp`/`gif`/`jpeg`/`png`/`webp`） | 静态图解码/编码/缩放 |
| `webp` | 0.3.1 | 动态 WebP 解码/编码 |
| `png` | 0.18.1 | 底层 PNG 处理 |
| `gif`（来自 image feature） | — | GIF |
| `color_quant` | 1.1 | GIF 量化 |
| `notify` | 8.2 | 文件系统监控 |
| `arboard` | 3.6 | 剪贴板（通用路径） |
| `objc2-app-kit` | 0.3.2（仅 macOS） | `NSPasteboard` changeCount |
| `windows-sys` | 0.61（仅 Windows） | `DataExchange`/`Memory`/`Ole`（CF_DIB、剪贴板序列号） |
| `reqwest` | 0.12（blocking + rustls-tls） | WebDAV / S3 / OSS / 更新检查 |
| `ssh2` | 0.9（vendored-openssl） | SFTP |
| `sha1` / `sha2` / `hmac` | 0.10 / 0.10 / 0.12 | S3 SigV4、OSS 签名、指纹 |
| `base64` | 0.22 | 二进制 ↔ Base64（跨桥传输） |
| `percent-encoding` | 2.3 | 对象键编码 |
| `url` | 2.5 | 端点/URL 解析与校验 |
| `regex` | 1 | 监控与重命名正则 |
| `chrono` | 0.4（clock） | SigV4 时间戳 |
| `serde` / `serde_json` | 1 | 命令参数与事件载荷序列化 |
| `ttf-parser` | 0.25 | 系统字体扫描与 TTC face 提取 |

**FTP 无第三方 crate**——`upload_ftp` 用 `std::net::TcpStream` 手工实现 PASV/STOR。

## 9.3 模块依赖图（前端）

```
app/layout.tsx
  └─> app/page.tsx ─> app/piclite-app.tsx
                          ├─> app/compression-policy.ts   (纯函数)
                          ├─> desktop/clop-store.ts       (localStorage)
                          ├─> @tauri-apps/plugin-autostart
                          ├─> gifenc
                          ├─> package.json (version / releaseDate)
                          └─> window.picLite (运行时注入, 类型本地定义)

desktop/renderer.tsx
  ├─> ./tauri-bridge            (副作用: 注入 window.picLite)
  ├─> ./clop-desktop-app.tsx ─> clop-store / clop-types / clop-icons / operation-feedback
  ├─> ./watcher-runtime.ts   ─> clop-store / clop-types
  └─> ../app/piclite-app.tsx  (动态 import)
```

**依赖倒置**：`app/` 不 import `desktop/tauri-bridge.ts`，只在运行时读 `window.picLite`。这是 Web 构建能排除 Tauri API 的关键。

## 9.4 跨端契约依赖

| 契约 | 定义方 | 实现方 |
| --- | --- | --- |
| `NativeBridge` | `app/piclite-app.tsx:162` | `desktop/tauri-bridge.ts`（Tauri）+ 无（浏览器纯路径） |
| `PicLiteBridge` | `desktop/clop-types.ts:207` | `desktop/tauri-bridge.ts` |
| `QuickCompressSettings` | `desktop/clop-types.ts` | Rust `quick_settings` / `WatcherSettings` |
| `WatcherSettings` | `desktop/clop-types.ts` ↔ `lib.rs` | 双向（serde 序列化同名同构） |
| `OptimisedFile` | `desktop/clop-types.ts` ↔ `lib.rs` | 双向 |

> 修改 Rust 侧 `WatcherSettings` 字段时，必须同步 `desktop/clop-types.ts` 与 `app/piclite-app.tsx` 中的镜像类型，否则运行时字段缺失。

## 9.5 外部服务依赖

| 服务 | 用途 | 可选 | 备注 |
| --- | --- | --- | --- |
| Cloudflare Workers / Pages | Web 部署 | 是 | `worker/index.ts` |
| Cloudflare Images | `/_vinext/image` 优化 | 是 | 未配置时走默认优化 |
| Cloudflare D1 | 可选数据库 | 是 | 默认不启用 |
| GitHub Releases API | 更新检查 | 是 | 可关闭 |
| WebDAV / S3-R2 / OSS / FTP / SFTP | 图床上传 | 是 | 用户配置 |
| 系统字体目录 | 水印字体 | 是 | `list_system_fonts` |

## 9.6 平台依赖

| 平台 | 额外要求 |
| --- | --- |
| Linux（Tauri 构建） | `webkit2gtk-4.1`、`libayatana-appindicator3`、`librsvg2`、`libssl`、`libgtk-3` |
| macOS | Xcode CLT；Tauri `macos-private-api`（透明窗口/激活策略） |
| Windows | MSVC + WebView2；`windows-sys` 用于剪贴板序列号 |
| Docker | `node:24-alpine`（运行时）、`node:24-bookworm-slim`（构建） |

## 9.7 版本一致性要求

| 位置 | 字段 | 必须同步 |
| --- | --- | --- |
| `package.json` | `version` `1.8.3` | ←→ `src-tauri/Cargo.toml` `version` |
| `package.json` | `releaseDate` | UI「关于」显示 |
| `src-tauri/tauri.conf.json` | `version` | 安装包版本 |
| `src-tauri/Cargo.toml` | `version` | Rust 侧版本 |

不一致会导致更新检查与「关于」页显示错误版本。
