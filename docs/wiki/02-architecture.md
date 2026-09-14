# 02 · 整体架构

## 2.1 分层视图

```
┌──────────────────────────────────────────────────────────────────┐
│                        用户交互层 (React 19)                       │
│  app/piclite-app.tsx        desktop/clop-desktop-app.tsx          │
│  PicLiteWorkbench（工作台）   FloatingResults（悬浮结果）            │
│  BatchRenamePage / Watcher  Preferences（设置）                    │
│  Gallery / PluginRuntime    TrayDropDock / CornerDropTarget        │
└───────────────┬──────────────────────────────┬───────────────────┘
                │ 浏览器能力                     │ window.picLite 桥
                │ (Canvas/WebCodecs/gifenc)     │ (Tauri invoke + event)
┌───────────────▼──────────────┐  ┌─────────────▼──────────────────┐
│  浏览器端压缩管线              │  │  desktop/tauri-bridge.ts        │
│  canvasCompress               │  │  __TAURI_INTERNALS__ 存在时注入  │
│  animatedGifCompress          │  │  否则 localhost 下注入 noop stub │
│  encodeIndexedPng             │  └─────────────┬──────────────────┘
│  app/compression-policy.ts    │                │ invoke()/listen()
└──────────────────────────────┘  ┌─────────────▼──────────────────┐
                                  │  src-tauri/src/lib.rs (Rust)    │
                                  │  51 条 #[tauri::command]         │
                                  │  DesktopState / notify / 上传    │
                                  └─────────────────────────────────┘
```

## 2.2 四种构建产物

| 产物 | 配置 | 输出 | 用途 |
| --- | --- | --- | --- |
| Cloudflare Worker | `vite.config.ts`（`vinext()` + `cloudflare()` + `sites()`） | `dist/` + `dist/server/index.js` | Workers / Pages 部署 |
| Node 独立服务 | `next.config.ts` `output: "standalone"` | `dist/standalone/server.js` | Docker（端口 3456）与 systemd |
| GitHub Pages 静态 | `vite.pages.config.ts`（`base: "/PicLite/"`，root `desktop`） | `pages-dist/` | `amiaoapp.github.io/PicLite/` |
| 桌面应用 | `vite.desktop.config.ts` + `tauri.conf.json` | `desktop-dist/` → Tauri 打包 | Win/macOS/Linux |

**关键设计**：桌面端**复用同一份 React 组件**（`app/piclite-app.tsx`），由 `desktop/renderer.tsx` 动态 import，只是把 `window.picLite` 换成真实的 Tauri 桥。

## 2.3 渲染入口分发

`desktop/renderer.tsx` 在 `window.picLite.windowLabel` 上做路由：

| windowLabel | 挂载内容 | 说明 |
| --- | --- | --- |
| `dropzone` | `PicLiteDesktopApp` | 桌面悬浮拖放区 / 悬浮结果 |
| `preferences` | `PicLiteDesktopApp` | 独立设置窗（渲染 `Preferences` 分区） |
| `main` | `startSavedWatchTasks()` + `PicLiteApp` | 完整工作台，并启动已保存的监控任务 |
| `corner-drop-target` | `CornerDropTarget` | 屏幕角落拖放热区（在 `PicLiteApp` 内分发） |

`PicLiteApp`（`app/piclite-app.tsx:2253`）进一步分发：

```2253:2258:app/piclite-app.tsx
export function PicLiteApp() {
  const bridge = typeof window !== "undefined" ? window.picLite : undefined;
  if (bridge?.windowLabel === "dropzone") return <TrayDropDock bridge={bridge} />;
  if (bridge?.windowLabel === "corner-drop-target") return <CornerDropTarget bridge={bridge} />;
  return <PicLiteWorkbench nativeBridge={bridge} initialView={bridge?.windowLabel === "preferences" ? "preferences" : "workspace"} standalonePreferences={bridge?.windowLabel === "preferences"} />;
}
```

## 2.4 桥接契约（双桥）

仓库里有两套「桥」类型，字段大体一致但服务对象不同：

| 桥 | 定义位置 | 服务对象 | 特点 |
| --- | --- | --- | --- |
| `NativeBridge` | `app/piclite-app.tsx:162` | 工作台 UI | 含 `loadAppProfile/saveAppProfile`、`exportImages`、`fetchPluginSource`、`selectImageEntries` |
| `PicLiteBridge` | `desktop/clop-types.ts:207` | 悬浮窗 / 设置 | 含 `watchProfiles` 相关、`onWatcherEvent`、`checkForUpdates` |

两者都由 `desktop/tauri-bridge.ts` 在运行时赋值到 `window.picLite`：
- 若 `"__TAURI_INTERNALS__" in window` → 真实实现（`invoke` + `listen`）。
- 若 `hostname` 为 `localhost` / `127.0.0.1` → **noop 桩实现**，便于浏览器调试桌面 UI（原生编码能力会抛出「需要桌面客户端」错误）。
- 否则不注入，走纯浏览器路径。

二进制数据统一以 **Base64 字符串**跨桥传输（`encodeBase64` / `decodeBase64`，分块 0x8000 避免 `String.fromCharCode` 爆栈）。

## 2.5 核心数据流

### 单图压缩（Web）
```
用户调参 → PicLiteWorkbench.settings
        → 实时预览（livePreviewGenerationRef 去抖，仅预览当前选中项）
        → compressImage(item, settings, nativeBridge)
             ├─ 有 targetSizeKb → 自适应循环（最多 9 pass）
             └─ 无 → compressImageBase
                   ├─ 动图 + 水印 → nativeBridge.compressAnimationWithWatermarkData
                   ├─ 动图       → nativeBridge.compressAnimationData
                   ├─ 桌面无水印 → nativeBridge.compressImageData
                   ├─ 桌面图片水印 → nativeBridge.compressImageWithWatermarkData
                   └─ 纯浏览器   → smartCandidates() 多候选 → canvasCompress / animatedGifCompress
        → { blob, width, height, keptOriginal, strategy }
        → ImageItem.outputUrl / outputBlob / outputBytes / strategy
```

### 批量 / 导出
```
items[] → 低内存队列（batchThreshold，默认 30）
       → 逐项 compressImage
       → exportImages（桌面，写磁盘）/ 浏览器下载 / File System Access API 覆写
```

### 桌面自动化
```
剪贴板变化 ──► start_clipboard_monitor (Rust 线程, 650ms 轮询)
             ├─ 有文件路径 → clipboard:paths / pending_clipboard
             └─ 有位图     → clipboard:image / pending_clipboard
                                    │
                                    ▼
                          ensure_dropzone_window() 唤出悬浮窗
                                    │
                                    ▼
                     useOptimiser.optimise(paths) → quick_compress_paths
                                    │
                                    ▼
                          FloatingResults 展示 + 操作

文件夹变化 ──► notify::recommended_watcher（Rust）
             → 匹配最长输入根 → process_watched_file → optimize_image
             → watcher:event 事件 → UI / 通知 / 悬浮结果
```

## 2.6 窗口模型（桌面）

| 窗口 label | 创建方式 | 生命周期 |
| --- | --- | --- |
| `main` | `tauri.conf.json` 静态声明（1120×700，最小 820×540） | 常驻；关闭 = 隐藏 |
| `dropzone` | `ensure_dropzone_window()` 懒创建 | 首次拖放/剪贴板时创建，`dropzone_positioned` 只定位一次 |
| `preferences` | `ensure_preferences_window()` 懒创建 | 关闭即销毁（下次重建） |
| `corner-drop-target` | `show_dropzone_window` 系列 | 屏幕角落热区 |

`RunEvent::ExitRequested` 与 `WindowEvent::CloseRequested` 都被拦截为「隐藏」，保证剪贴板与文件夹自动化继续运行；只有 `quit_application` 设置 `quitting` 后才真正退出。

## 2.7 事件通道（Rust → 前端）

| 事件名 | 载荷 | 触发点 |
| --- | --- | --- |
| `watcher:event` | `WatcherEvent`（`started/stopped/success/error`） | 监控启停与处理结果 |
| `clipboard:image` | `{ data: string(Base64) }` | 剪贴板位图变化 |
| `clipboard:paths` | `string[]` | 剪贴板图片文件路径变化 |
| `tray:action` | `string` | 托盘菜单点击 |
| `image-import:progress` | `{ current, total }` | 大量图片导入进度 |
| `corner:drop` | 路径数组 | 角落拖放 |
| `piclite:settings-changed`（前端内部） | `DesktopSettings` | 悬浮窗设置保存 |
| `piclite:plugins-changed`（前端内部） | — | 插件启停变化 |
| `piclite:plugin-message`（前端内部） | `{ pluginId, type, payload }` | 插件调用 `PicLitePlugin.post()` |

## 2.8 安全边界

- **CSP**：`tauri.conf.json` 中 `app.security.csp = null`（插件容器需要动态脚本）。
- **权限**：`src-tauri/capabilities/default.json` 仅开放 `core:default`、窗口主题/拖拽/内容保护、autostart、global-shortcut 注册注销。文件系统访问全部走 Rust 命令，不授予通用 fs 权限。
- **外链白名单**：`allowed_external_url()` 只允许 HTTPS + 特定 host（`github.com/amiaoapp/PicLite`、官网、社交站）。
- **插件**：明确声明为「可信插件」而非沙箱；`fetch_plugin_source` 限制 8 MB、仅 HTTP(S)。
- **上传凭证**：保存在原生配置目录（`save_upload_profile`），不暴露给插件运行时。
