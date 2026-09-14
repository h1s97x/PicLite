# 05 · 桌面悬浮窗与设置（`desktop/`）

## 5.1 渲染入口 `renderer.tsx`

```1:27:desktop/renderer.tsx
import "./tauri-bridge";
import { createRoot } from "react-dom/client";

const root = document.getElementById("root");
if (!root) throw new Error("PicLite renderer root is missing");

const floatingWindow = ["dropzone", "preferences"].includes(window.picLite?.windowLabel || "main");

async function mount() {
  if (floatingWindow) {
    const [{ PicLiteDesktopApp }] = await Promise.all([
      import("./clop-desktop-app"),
      import("./clop-desktop.css"),
    ]);
    createRoot(root!).render(<PicLiteDesktopApp />);
    return;
  }
  const { startSavedWatchTasks } = await import("./watcher-runtime");
  startSavedWatchTasks(window.picLite as unknown as import("./clop-types").PicLiteBridge);
  const [{ PicLiteApp }] = await Promise.all([
    import("../app/piclite-app"),
    import("../app/globals.css"),
  ]);
  createRoot(root!).render(<PicLiteApp />);
}

void mount();
```

要点：
- `import "./tauri-bridge"` 是**副作用导入**，必须在挂载前把 `window.picLite` 就绪。
- 主窗口路径会先调用 `startSavedWatchTasks()`，保证「软件重启后自动恢复监控」。
- 悬浮窗与主窗口的代码分割独立，避免拖放窗口加载 4400 行工作台代码。

## 5.2 `tauri-bridge.ts` — 桥接实现

### 双实现策略
| 条件 | 行为 |
| --- | --- |
| `"__TAURI_INTERNALS__" in window` | 真实实现：`invoke()` 调 Rust 命令，`listen()` 订阅事件，`getCurrentWindow()` / `getCurrentWebview()` 操作窗口 |
| `hostname` 为 `localhost` / `127.0.0.1` | **noop 桩**：所有窗口操作为空函数，原生编码方法抛「需要桌面客户端」错误，便于浏览器调 UI |
| 其他 | 不注入，工作台走纯浏览器路径 |

### 数据传输约定
- 二进制统一 **Base64 字符串**（`decodeBase64` / `encodeBase64`，`encodeBase64` 以 0x8000 分块避免参数展开溢出）。
- 部分命令用数组（`Array.from(data)`），例如 `copy_image_data`、`upload_image`、`save_imported_font`。
- 事件订阅统一采用「`disposed` 标志 + `unlisten`」模式，防止组件卸载后回调泄漏。

### 事件订阅清单
`onFileDrop`、`onTrayAction`、`onImageImportProgress`、`onClipboardImage`、`onClipboardPaths`、`onCornerDrop`、`onWatcherEvent`、`onWindowResized`。

`onWindowResized` 会把物理像素除以 `scaleFactor()` 转成逻辑像素回传。
`onImageImportProgress` 在 `current >= total` 时回传 `null`（表示结束）。

## 5.3 `clop-store.ts` — 设置持久化

### 存储键
| 键 | 内容 |
| --- | --- |
| `piclite.desktop.clop-settings.v1` | 悬浮窗完整 `DesktopSettings` |
| `piclite.desktopPreferences.v1` | 主窗口偏好（与悬浮窗双向同步的子集） |
| `piclite.windows-clipboard-repair.v1.8.3` | 一次性修复标记 |

### `DEFAULT_SETTINGS` 关键值（`desktop/clop-store.ts:8`）
```
language: "zh"            appearance: "system"      colorTheme: "graphite"
clipboardOptimiser: true  batchThreshold: 30
enableFloatingResults: true   floatingLayout: "compact"
floatingDisplayMode: "stack"  floatingMaxResults: 5
floatingCorner: "bottom-right"  floatingWidth: 320  floatingHeight: 230
floatingActions: ["downscale","watermark","undo","copy","preview","reveal"]
autoHideResults: true     autoHideSeconds: 10
allowFloatingCapture: false   outputSuffix: "-piclite"
renameTemplate: "{name}{suffix}"   preserveDates: true
stripMetadata: true       preserveColorProfile: true
shortcut*: CommandOrControl+Alt+D / V / P / L / U
preset: { mode: "auto", quality: 86, scale: 100, format: "keep", stripMetadata: true, preventLarger: true }
```

### API
| 函数 | 说明 |
| --- | --- |
| `loadSettings()` | 合并默认值 + 旧键迁移 + Windows 剪贴板一次性修复 + `watchFolders → watchProfiles` 迁移 |
| `saveSettings(s)` | 同时写两个键并 `dispatchEvent(piclite:settings-changed)` |
| `subscribeSettings(cb)` | 监听自定义事件 + `storage` 事件（跨 WebView 同步） |
| `tr(language, zh, en)` | 双语取词 |
| `toNativeFormat(format)` | `keep` → `keep`；否则 `image/${format}` |
| `formatBytes(value)` | 体积展示 |
| `fileName(path)` | 跨平台取文件名 |

### 迁移逻辑（重要）
- `watchFolders: string[]`（旧）→ `watchProfiles: WatchProfile[]`（新），每个旧目录生成独立 profile，保留 `preset` 中的质量/格式。
- `clipboardOptimiser` 优先级：专用桌面键 > 主窗口旧默认值；Windows 上若历史值为 false，会**一次性**改回 true（`repairWindowsClipboardPreference`，受 `WINDOWS_CLIPBOARD_REPAIR_KEY` 保护，用户之后手动关闭仍生效）。
- `floatingWidth/Height` 有下限（280 / 220）；`floatingActions` 最多 6 个。

## 5.4 `clop-desktop-app.tsx` — 悬浮窗 UI

### 主要组件
| 组件 | 行 | 职责 |
| --- | --- | --- |
| `PicLiteDesktopApp` | 1079 | 导出入口：按 `windowLabel` 渲染 `FloatingResults` 或 `Preferences` |
| `FloatingResults` | 407 | 悬浮结果窗：结果卡片列表、堆叠/展开、自动隐藏、窗口拖拽缩放、状态位提示 |
| `BatchOptimiser` | 631 | 批量选择与压缩入口 |
| `Preferences` | 717 | 桌面设置面板（`SettingsSection` 12 分区） |
| `ResultCard` | 380 | 单条结果：预览、体积对比、操作按钮、切换格式 |
| `ResultActions` | 300 | 操作按钮组（最多 6 个，可在设置中配置） |
| `FormatBar` | 374 | 快速切换输出格式 |
| `DropSurface` | 293 | 拖放提示层 |
| `Brand` | 289 | 品牌标识 |
| `Switch` / `Select` / `SettingsRow` / `SettingsCard` | 107–713 | 通用 UI 原子 |

### `useOptimiser(api, settings)` — 核心 Hook（:196）
返回 `{ results, setResults, optimise, reoptimise, remove, clear, working }`。

- `resultLimit = clamp(1, 20, settings.floatingMaxResults || 5)`，超出时丢弃最旧结果并 revoke 预览 URL。
- `optimise(paths, replace, overrides)`：过滤支持的图片扩展名 → 生成占位（`status: "working"`）→ 调 `api.quickCompressPaths` → `attachPreviews` 补缩略图 → 回填结果。
- `reoptimise(item, overrides, sourceOverride)`：单条重编码（继续缩小 / 切格式），把旧结果压入 `history` 以支持 **undo**。
- 卸载时统一 revoke 所有 `item.preview`。

### 其他关键函数
| 函数 | 行 | 说明 |
| --- | --- | --- |
| `nativeSettings(settings)` | 153 | `DesktopSettings` → Rust `QuickCompressSettings` |
| `attachPreviews(items, api)` | 169 | 用 `cacheImageData` / 读取输出文件生成预览 URL |
| `makeWatermarkedImage(api, item, watermark)` | 335 | 在悬浮窗内直接加水印重编码 |
| `shortcutFromEvent` / `shortcutLabel` | 122 / 143 | 快捷键录制与展示 |
| `cleanupSeconds(settings)` | 148 | 自动清理时间换算 |
| `installFontFace` / `ensureFontLoaded` | 70 / 78 | 动态注册字体（含系统字体读取） |
| `requestedSettingsSection()` | 668 | 从 `piclite.preferences.requested-section` 读取要跳转的分区 |
| `floatingActionLabel` / `floatingActionIcon` | 692 / 705 | 操作按钮文案与图标映射 |
| `useDesktopSettings()` | 90 | `loadSettings` + `subscribeSettings` 的 Hook 封装 |

## 5.5 `watcher-runtime.ts` — 监控任务同步

`startSavedWatchTasks(api)`：

1. 读取 `loadSettings().watchProfiles` 中 `enabled` 的项。
2. 检查 `piclite.workspacePlugins.v1` 里 `watcher` 内置插件是否被禁用。
3. 用 `JSON.stringify([profiles, pauseAutomaticOptimisations, enabled])` 作为幂等键，避免重复启动。
4. 串行化（`pending = pending.then(...)`）调用 `api.startWatcher({ ...profiles[0], profiles })`；失败时重置键以便重试。
5. 订阅 `piclite:settings-changed`、`storage`、`piclite:plugins-changed` 三个来源。

**设计意图**：主窗口即使关闭也常驻托盘，因此监控由主窗口进程驱动；悬浮窗不启动监控。

## 5.6 `operation-feedback.ts`

```3:19:desktop/operation-feedback.ts
export async function copyImageWithFeedback(
  copyImagePath: (path: string) => Promise<void>,
  output: string | undefined,
  language: "zh" | "en",
  notify: (text: string, tone?: OperationFeedbackTone) => void,
) {
  if (!output) return false;
  try {
    await copyImagePath(output);
    notify(language === "en" ? "Copied successfully" : "复制成功");
    return true;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    notify(language === "en" ? `Copy failed: ${detail}` : `复制失败：${detail}`, "error");
    return false;
  }
}
```

所有悬浮窗操作都走这类封装，保证「左下状态位反馈操作成功或失败」。

## 5.7 `clop-desktop.css` 与主题

- `app/globals.css` 定义 `:root` 主题变量（`--ink / --muted / --line / --paper / --surface / --deep / --accent / --accent-strong / --success / --danger / --shadow`）。
- `desktop/clop-desktop.css` 定义悬浮窗专属外观（卡片、堆叠、状态位、按钮组）。
- 根类：`html.desktop-root`（主窗口/设置）与 `html.dropzone-root`（拖放区，背景透明）；由 `tauri-bridge.ts` 依据 windowLabel 添加。
- 桌面端主题同步：`setWindowTheme()` 同时调用 `currentWindow.setTheme()` 与 Rust 的 `set_tray_theme`，保证托盘图标跟随深浅色。
