# 08 · 数据模型与持久化

## 8.1 核心类型（`app/piclite-app.tsx`）

### `ImageItem`（:243）
| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `string` | 唯一键 |
| `file` | `File` | 原始文件 |
| `name` | `string` | 文件名 |
| `url` / `sourceUrl` | `string` | 预览 ObjectURL / 源 ObjectURL |
| `width` / `height` | `number` | 原始尺寸 |
| `originalBytes` | `number` | 原始字节数 |
| `type` | `string` | MIME |
| `outputUrl` / `outputBlob` | `string \| Blob` | 结果 |
| `outputBytes` / `outputWidth` / `outputHeight` | `number` | 结果度量 |
| `outputType` | `string` | 结果 MIME |
| `status` | `"idle" \| "working" \| "done" \| "error"` | 状态 |
| `error` | `string` | 错误信息 |
| `keptOriginal` | `boolean` | 是否保留原图（智能择优判定） |
| `sizeGuardQuality` | `number` | 体积守卫最终质量 |
| `strategy` | `string` | 人类可读的策略说明（展示在 UI） |
| `fileHandle` | `FileSystemFileHandle` | 浏览器覆写导出用 |
| `sourcePath` | `string` | 桌面端源文件路径 |
| `sourceIsThumbnail` | `boolean` | 当前 `file` 为缩略图，压缩前需回读原图 |
| `thumbnailUrl` | `string` | 缩略图 ObjectURL |

### `CompressionSettings`（:291）
```ts
{
  mode: "lossless" | "balanced" | "small" | "manual";
  quality: number;          // 1-100
  scale: number;            // 10-100 (%)
  targetSizeKb: number;     // 0 = 关闭；200/100/50 或自定义
  format: "keep" | "image/jpeg" | "image/png" | "image/webp";
  resize: boolean;
  width / height: number;
  lockRatio: boolean;
  stripMetadata: boolean;
  preventLarger: boolean;
  watermark: WatermarkSettings;
}
```

### `WatermarkSettings`（:269）
`kind: "text" | "image" | "blind"`、`text`、`fontFamily`、`fontSize`、`color`、`opacity`、`rotation`、`layout`、`density`、`positionX/Y`、`shadow`、`imageDataUrl`、`imageScale`、`blindStrength`、`enabled`。

### `DesktopPreferences`（:306）
主题（`appearance: system/light/dark`）、`colorTheme`、`language`、`watermarkFontFamily`、导出模式、快捷键、`launchAtLogin`、`minimizeToTray`、`showInTaskbarDock`、`enableFloatingResults`、`floatingLayout`、`floatingCorner`、`floatingWidth/Height`、`autoHideSeconds`、`allowFloatingCapture`、`outputSuffix`、`renameTemplate`、`pauseAutomaticOptimisations`、`autoCleanupDays`、`updateCheckIntervalDays`、`lastUpdateCheckAt`、`ignoredUpdateTag`、`autoSelectNewestMonitor`、`preventLargerDefault` 等。

### `NativeBridge`（:162）
约 70 个方法，分七类：
1. **窗口**：`showMainWindow`、`showGalleryWindow`、`showPreferencesWindow`、`hideCurrentWindow`、`quitApp`
2. **配置**：`loadAppProfile` / `saveAppProfile`、`updateDesktopPreferences`、`configureGlobalShortcuts`、`setTrayTheme`
3. **文件**：`selectFolder`、`selectImages`、`selectImageEntries`、`selectImageFolderEntries`、`readImagesFromPaths`、`exportImages`、`revealPath`、`openImage`、`suggestScreenshotFolder`
4. **压缩**：`compressImageData`、`compressAnimationData`、`compressImageWithWatermarkData`、`compressAnimationWithWatermarkData`
5. **剪贴板**：`readClipboardImage`、`readClipboardPaths`、`takePendingClipboard`、`copyImageData`、`copyCompressedData`、`cacheImageData`、`copyImagePath`、`copyText`
6. **监控**：`startWatcher`、`stopWatcher`、`getWatcherState`
7. **杂项**：`uploadImage`、`loadUploadProfile`、`saveUploadProfile`、`listSystemFonts`、`readSystemFont`、`loadImportedFonts`、`saveImportedFont`、`checkForUpdates`、`fetchPluginSource`、`openExternalUrl`、`cleanupOptimisedFiles`、`on*` 事件订阅

## 8.2 桌面端类型（`desktop/clop-types.ts`）

| 类型 | 说明 |
| --- | --- |
| `DesktopSettings` | 悬浮窗完整设置（含 `preset`、`floating*`、`shortcut*`、`watchProfiles`） |
| `WatcherSettings` | 单条监控规则：`input_folder`、`output_folder`、`output_suffix`、`rename_template`、`regex_filter`、`folder_rename`、`quality`、`format`、`scale`、`only_when_needed`、`keep_original` … |
| `WatchProfile` | 命名的监控任务（含 `enabled`） |
| `OptimisedFile` | 悬浮结果：`path`、`original_bytes`、`optimised_bytes`、`optimised`、`success`、`status`、`history`（撤销栈）、`preview` |
| `OptimiserResult` | 批量结果：`status`、`message`、`files[]` |
| `PicLiteBridge` | 悬浮窗侧桥（:207） |

## 8.3 持久化矩阵

| 数据 | 位置 | 键 / 路径 | 说明 |
| --- | --- | --- | --- |
| 压缩设置 | localStorage | `piclite.compressionSettings.v2` | 桌面端同时写入原生 profile |
| 自定义预设 | localStorage | `piclite.customPresets.v1` | |
| 当前预设 | localStorage | `piclite.activePreset.v1` | |
| 桌面偏好 | localStorage | `piclite.desktopPreferences.v1` | 与悬浮窗设置双向同步 |
| 悬浮窗设置 | localStorage | `piclite.desktop.clop-settings.v1` | `desktop/clop-store.ts` |
| 插件 | localStorage | `piclite.workspacePlugins.v1` | |
| 图床配置 | 原生配置目录 | `save_upload_profile` | 含敏感信息，不进 localStorage |
| UI 配置快照 | 原生配置目录 | `save_app_profile` | 设置 + 预设 + 字体 |
| 导入字体 | 原生配置目录 | `save_imported_font` | |
| 图库 | IndexedDB | 库 `piclite-gallery` / store `images` | 存 Blob |
| 监控任务 | 原生配置 | 由前端 `startWatcher` 持久化 | `watcher-runtime.ts` 负责恢复 |
| 生成产物登记 | 文件系统 | `<输出目录>/.piclite-generated.txt` | 防止监控自我循环 |
| 一次性修复标记 | localStorage | `piclite.windows-clipboard-repair.v1.8.3` | |

## 8.4 配置读写流程（桌面）

```
PicLiteWorkbench / Preferences
   ├─ setSettings()      → localStorage + bridge.saveAppProfile()
   └─ setDesktopPreferences() → localStorage + bridge.updateDesktopPreferences()
                                          + saveDesktopSettings()（悬浮窗键）
                                          + api.setTrayTheme()
读取优先级：
   bridge.loadAppProfile()  →  localStorage  →  DEFAULT_SETTINGS
```

**双向同步机制**：`desktop/clop-store.ts` 的 `saveSettings` 会 dispatch `piclite:settings-changed`；`subscribeSettings` 同时监听该事件与 `storage` 事件，使主窗口与悬浮窗/设置窗（两个独立 WebView）保持一致。

## 8.5 迁移与兼容

| 场景 | 处理 |
| --- | --- |
| `targetSizeMode`（旧）→ `targetSizeKb`（新） | `loadStoredSettings` 换算 |
| `watchFolders: string[]` → `watchProfiles` | `loadSettings` 生成独立 profile |
| 旧剪贴板开关键 | `loadStoredDesktopPreferences` 迁移到 `clipboardOptimiser` |
| Windows 剪贴板历史默认关闭 | 一次性修复（受版本键保护，用户后续手动关闭仍生效） |
| `floatingWidth/Height` 过小 | 钳制到 280 / 220 |
| `floatingActions` 超长 | 截断到 6 个 |
| 缺失内置插件项 | `loadWorkspacePlugins` 与内置列表合并补齐 |

## 8.6 数据库（可选）

`db/` 与 `examples/d1/` 提供 Cloudflare D1 + Drizzle ORM 的**可选**接入：

- `db/index.ts` 的 `getDb()`：未绑定 D1 时抛出带排查提示的错误（不影响默认功能）。
- `db/schema.ts` 默认为空（`export {}`），`examples/d1/db/schema.ts` 给出示例表定义。
- `drizzle.config.ts` 指向 `./db/schema.ts` 与 `./drizzle`。
- `build/sites-vite-plugin.ts` 把 `drizzle/` 与 `.openai/hosting.json` 拷进 `dist/.openai`。

**默认部署不启用数据库**，属于扩展点。
