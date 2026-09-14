# 01 · 项目总览

## 1.1 产品定位

**PicLite 图轻** 是一个**本地优先（local-first）、可自托管**的跨平台图片与 GIF 压缩工作台。核心主张：

- **图片默认只在本机处理**。Web 端在浏览器内用 Canvas / WebCodecs 相关 API 编码；桌面端在 Rust 侧用 `image` / `webp` crate 编码。只有用户主动使用「图床上传」时，文件才会离开本机。
- **智能择优压缩**：不盲目重编码原格式，而是真实编码多个候选（JPEG / WebP / PNG），按体积最小者输出，并用「节省字节门槛」避免为几个字节牺牲画质。
- **自动化**：剪贴板监听、全局快捷键、多任务文件夹监测、类 Clop 的悬浮结果窗。

授权：GPL-3.0-or-later。桌面自动化工作流借鉴并改编自 GPL 项目 [FuzzyIdeas/Clop](https://github.com/FuzzyIdeas/Clop)（见 `THIRD_PARTY_NOTICES.md`）。

## 1.2 三种运行形态

| 形态 | 入口 | 构建命令 | 说明 |
| --- | --- | --- | --- |
| **Web / 静态站** | `app/` + `worker/` | `npm run build`（vinext → Cloudflare Worker） | 部署到 Cloudflare Workers / GitHub Pages |
| **自托管服务** | `dist/standalone/server.js` | `npm run build` + Docker | Node 服务器，默认端口 `3456` |
| **桌面端** | `desktop/` + `src-tauri/` | `npm run desktop:build`（Tauri 2） | Windows / macOS / Linux |

> 浏览器端受权限限制，不提供系统托盘、全局快捷键与持续文件夹监测。

## 1.3 能力矩阵

### 图片处理
- 导入格式：`jpg / jpeg / jfif / png / webp / gif / avif / tif / tiff`（`IMAGE_EXTENSIONS`）
- 输出：`keep`（原格式）或强制 `image/jpeg` / `image/png` / `image/webp`
- 压缩模式：`lossless`（无损优先）、`balanced`（智能平衡）、`small`（更小体积）、`manual`（手动）
- 等比例缩放、最大宽高限制（只缩不放）
- **目标文件大小**：200 KB / 100 KB / 50 KB / 自定义，按真实编码结果自适应调质量与尺寸
- 文字水印 / 图片水印 / 盲水印（平铺或单个、旋转、阴影、密度控制）
- 元数据剥离（PNG/JPEG 手工 chunk 剥离 + 编码器参数）
- EXIF 方向一次性纠正（`decode_static_oriented` / `readExifOrientation`）

### 动图
- GIF 解码/重编码（浏览器端用 `gifenc` 量化 + 抖动；桌面端用 `image::codecs::gif`）
- 动态 WebP 解码/编码（`webp::AnimDecoder/AnimEncoder`）
- 动图水印（可见水印图层 / 盲水印）

### 桌面自动化
- 剪贴板监听（位图与文件路径两种载荷，带 change-token 与指纹去重）
- 全局快捷键（默认 `CommandOrControl+Alt+D/P/V/L/U`）
- 多任务文件夹监测（互不重叠目录各配独立规则，含目录冲突/循环检测）
- 悬浮结果窗（复制、预览、撤销、继续缩小、切格式、水印、上传；堆叠/展开布局；自动隐藏；禁止截屏捕获）
- 系统托盘 + 最小化到托盘 + macOS Dock 显隐控制
- 桌面拖放区（dropzone 窗口、角落拖放目标）

### 输出与集成
- 导出模式：`download`（Web） / `overwrite` / `same-folder` / `fixed-folder`（桌面）
- 图床上传：WebDAV、S3/R2（AWS SigV4）、阿里云 OSS、FTP、SFTP
- 输出产物定期清理（`cleanup_optimised_files`）
- 本地图库（IndexedDB 存 Blob）

## 1.4 技术栈一览

| 层 | 技术 |
| --- | --- |
| UI 框架 | React 19.2.6（`react-dom/client`） |
| 元框架 / 构建 | **vinext 0.0.50**（Vite 8 上的 Next.js 兼容层）+ Next 16.2.6 |
| 样式 | Tailwind CSS 4.2.1（`@tailwindcss/postcss`）+ `app/globals.css` 手写主题变量 |
| 语言 | TypeScript 5.9.3（`strict: true`，`moduleResolution: bundler`，路径别名 `@/*`） |
| 服务端 / 边缘 | Cloudflare Workers（`worker/index.ts`）+ `@cloudflare/vite-plugin`，D1/Drizzle ORM 可选 |
| 桌面壳 | Tauri 2（`tauri 2`、`tauri-build 2`）+ Vite 8 渲染器 |
| 桌面渲染 | 同 React 代码，`desktop/renderer.tsx` 按 windowLabel 分发 |
| 原生语言 | Rust（edition 2021），`image 0.25`、`webp 0.3`、`gifenc`（JS 侧） |
| 包管理 | npm（Node >= 22.13.0，CI/Docker 用 Node 24） |
| 质量 | ESLint 9 flat config、`node --test`、Cargo test |

## 1.5 版本与仓库信息

- 名称：`piclite`，版本 `1.8.3`，`releaseDate: 2026-09-12`
- 仓库：`https://github.com/amiaoapp/PicLite`
- Tauri 标识：`com.piclite.desktop`，产品名 `PicLite`
- 许可证文件：`LICENSE`（GPL-3.0-or-later）

## 1.6 设计原则（从代码中提炼）

1. **真实编码而非估算**：目标体积、智能择优、体积守卫都调用真实编码器测量，不做字节预测。
2. **显式约束优先于静默优化**：用户指定的格式/尺寸/水印是硬约束，不会为了「变小」而偷偷还原（见 `compressImageBase` 的 `hasVisualTransform` 分支）。
3. **单一可信源**：主窗口与悬浮窗是两个 WebView，因此关键偏好写在原生配置（`NativeAppProfile`）并双向同步。
4. **失败可见**：桥接调用失败会给出中文/英文提示（如 `copyImageWithFeedback`），不静默吞错。
5. **向后兼容迁移**：`loadSettings` / `loadStoredDesktopPreferences` 内有大量旧键迁移与一次性修复逻辑（如 Windows 剪贴板修复）。
