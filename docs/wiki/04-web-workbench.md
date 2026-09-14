# 04 · Web 工作台（`app/`）

## 4.1 组件树

```
<RootLayout>                       app/layout.tsx
└── <Home>                         app/page.tsx
    └── <PicLiteApp>               app/piclite-app.tsx:2253   ← 导出组件，按 windowLabel 分发
        ├── <TrayDropDock>         :1794  （桌面拖放悬浮区）
        ├── <CornerDropTarget>     :2227  （屏幕角落拖放热区）
        └── <PicLiteWorkbench>     :2260  （主体，约 2150 行）
            ├── 顶栏 / 导航（工作区、监测、重命名、图库、设置、插件标签）
            ├── 左侧队列（图片列表 + 缩略图 + 状态）
            ├── 中间预览区（compare / original / result，支持缩放平移）
            │   └── <PluginRuntime> :436  （当 view = plugin:xxx）
            ├── 右侧参数面板（模式、质量、尺寸、目标体积、格式、水印）
            ├── <BatchRenamePage>   :552  （批量重命名视图）
            ├── 文件夹监测视图（多任务 WatchProfile 编辑）
            ├── 图库视图（IndexedDB）
            └── 设置视图（12 个 PreferenceSection 分区）
```

## 4.2 `PicLiteApp`（导出组件）

唯一对外导出的组件。职责：

1. 读取 `window.picLite`（`NativeBridge`）。
2. 按 `bridge.windowLabel` 分发到 `TrayDropDock` / `CornerDropTarget` / `PicLiteWorkbench`。
3. 当 label 为 `preferences` 时，以 `initialView="preferences"`、`standalonePreferences=true` 打开工作台设置视图。

## 4.3 `PicLiteWorkbench` — 状态模型

这是全项目最大的组件。状态分六组：

### A. 图片与选中
| 状态 | 类型 | 说明 |
| --- | --- | --- |
| `items` | `ImageItem[]` | 队列；镜像到 `itemsRef` 供异步流程读取最新值 |
| `selectedId` | `string \| null` | 选中项 |
| `selected`（memo） | `ImageItem \| null` | 回退到 `items[0]` |
| `selectedTarget`（memo） | `{width,height} \| null` | `getTargetDimensions(selected, settings)` |

### B. 压缩参数
| 状态 | 类型 | 持久化键 |
| --- | --- | --- |
| `settings` | `CompressionSettings` | `piclite.compressionSettings.v2`（桌面端还会写入 `NativeAppProfile.settings`） |
| `presets` | `SavedPreset[]` | `piclite.customPresets.v1` |
| `activePresetId` | `string` | `piclite.activePreset.v1` |

### C. 预览交互
`compare`（对比分割位置 %，默认 52）、`previewMode`（compare/original/result）、`previewZoom`、`previewFit`、`previewPan`、`dragging`。
预览拖拽通过 `previewDragRef` 记录 pointerId 与初始 pan，避免 re-render 抖动。

### D. 桌面偏好
`desktopPreferences: DesktopPreferences`（主题/配色/语言/导出模式/快捷键/开机自启等），键 `piclite.desktopPreferences.v1`；在桌面端还会同步到原生 `NativeAppProfile`。

### E. 监控
`watcherSettings`、`watchProfiles`（来自 `loadDesktopSettings().watchProfiles`）、`selectedWatchProfileId`、`watcherActive`、`watcherEvents`。

### F. 图库 / 上传 / 更新 / 插件
`galleryItems`、`galleryRevision`、`gallerySelectedId`、`galleryPreviewId`、`galleryCheckedIds`、`galleryDeleteScope`；
`uploadSettings`、`uploadSecret`、`uploadProfileSaved`、`uploadingId`；
`updateInfo`、`checkingUpdate`；
`workspacePlugins`、`pluginName`、`pluginUrl`。

### 关键 Ref
| Ref | 用途 |
| --- | --- |
| `itemsRef` | 异步流程中读取最新 items |
| `settingsReadyRef` / `desktopPreferencesReadyRef` | 首次水合后再写回，避免覆盖 |
| `livePreviewGenerationRef` / `livePreviewRunningRef` / `livePreviewPendingRef` | 实时预览去抖与串行化（只保留最后一次请求） |
| `galleryUrlsRef` | 统一 revoke ObjectURL |
| `systemFontFilesRef` / `loadedSystemFontsRef` | 系统字体按需加载去重 |
| `hydratedWatermarkFontRef` / `importedFontsHydratedRef` | 水印字体一次性水合 |

## 4.4 核心类型

| 类型 | 位置 | 说明 |
| --- | --- | --- |
| `ImageItem` | :243 | 队列项：原始文件、尺寸、字节、输出 Blob/URL/类型/尺寸、`status`、`keptOriginal`、`sizeGuardQuality`、`strategy`、`fileHandle`、`sourcePath`、`sourceIsThumbnail`、`thumbnailUrl` |
| `CompressionSettings` | :291 | `mode / quality / scale / targetSizeKb / format / resize / width / height / lockRatio / stripMetadata / preventLarger / watermark` |
| `WatermarkSettings` | :269 | `kind: text\|image\|blind`、字体、颜色、透明度、旋转、密度、位置、阴影、`blindStrength` |
| `CompressionMode` | :22 | `lossless \| balanced \| small \| manual` |
| `OutputFormat` | :23 | `keep \| image/jpeg \| image/png \| image/webp` |
| `ViewName` | :24 | `workspace \| watcher \| rename \| gallery \| preferences \| plugin:${id}` |
| `NativeBridge` | :162 | 与 Rust 通信的完整契约（约 70 个方法） |
| `GalleryRecord` | :372 | 图库记录（含 `blob`、`sourcePath`、`outputPath`、`remoteUrl`） |
| `WorkspacePlugin` | :389 | 插件：`kind: builtin\|html\|url`、`enabled`、`source`、`url` |
| `DesktopPreferences` | :306 | 桌面偏好（主题、导出、快捷键、更新检查等 20+ 字段） |

## 4.5 主要函数清单

### 压缩管线
| 函数 | 行 | 说明 |
| --- | --- | --- |
| `compressImage(item, settings, bridge)` | 1649 | **总入口**。先处理缩略图源（回读原图），再按是否有 `targetSizeKb` 分支 |
| `compressImageBase(item, settings, bridge)` | 1456 | 单次编码：动图/水印/原生/浏览器四条路径 + 智能多候选 + 体积守卫 |
| `canvasCompress(item, settings, bridge)` | 1282 | 浏览器 Canvas 编码（JPEG/PNG/WebP），含水印合成与格式回退校验 |
| `animatedGifCompress(item, settings)` | 1233 | 用 `gifenc`（`quantize` + `applyPalette` + `GIFEncoder`）重编码 GIF |
| `encodeIndexedPng(ctx, w, h, quality)` | 1399 | 手写索引色 PNG：量化 + 抖动 + `CompressionStream("deflate")` + 手写 PNG chunk（IHDR/PLTE/tRNS/IDAT/IEND） |
| `stochasticDitherToPalette(...)` | 1351 | 基于哈希的三角抖动，强度随质量反比 |
| `pngPaletteSize(quality)` | 1346 | 64–256 色调色板（非线性映射） |
| `pngChunk(type, data)` | 1386 | PNG chunk 封装（含 CRC32 表） |
| `smartCandidates(item, settings)` | 1433 | 生成候选设置；`keep` 时同时测 `image/webp`，并按模式钳制质量上限（lossless 92 / balanced 82 / small 48） |
| `getTargetDimensions(item, settings)` | 1086 | 按 `scale` / `resize` + `lockRatio` 计算目标尺寸（不放大） |
| `optimizeLosslessly(file)` | 1080 | 仅剥离元数据（PNG/JPEG） |
| `stripPngMetadata` / `stripJpegMetadata` | 994 / 1014 | 手工移除元数据 chunk / 段 |
| `readExifOrientation` / `minimalOrientationSegment` | 1045 / 1063 | 读取 EXIF 方向并在无损路径中保留最小方向段 |
| `createWatermarkLayer` / `applyWatermark` / `applyBlindWatermark` | 1113 / 1181 / 1190 | 水印图层生成与合成 |
| `hasWatermark(watermark)` | 1107 | 判断是否存在有效水印 |
| `isAnimatedWebPFile(file)` | 941 | 解析 RIFF/VP8X 判断动图 WebP |

### 工具与持久化
| 函数 | 行 | 说明 |
| --- | --- | --- |
| `loadStoredSettings` / `loadStoredPresets` | 786 / 798 | 读取压缩设置与预设（含内置三预设合并） |
| `loadStoredDesktopPreferences` | 695 | 读偏好并做旧键迁移（剪贴板开关、配色、更新频率、dockLayout） |
| `loadUploadSettings` | 722 | 读图床配置 |
| `presetSettings(mode, quality, scale)` | 776 | 由模式构造完整 `CompressionSettings` |
| `resolveTheme(theme)` | 732 | `system` → 依据 `prefers-color-scheme` |
| `shortcutFromKeyboardEvent` / `shortcutLabel` | 740 / 765 | 快捷键录制与展示（平台符号） |
| `formatBytes` / `savedPercent` / `sizeChangeLabel` | 891 / 903 / 908 | 展示格式化 |
| `outputName(item, suffix, template)` / `outputExtension` / `mimeFromName` | 960 / 924 / 931 | 输出文件名与类型推导 |
| `modeFromQuality` / `formatScale` | 915 / 920 | 质量→模式、缩放百分比文案 |
| `openGalleryDb` / `galleryPut` / `galleryList` / `galleryDelete` / `galleryDeleteMany` | 834–878 | IndexedDB（库 `piclite-gallery`，store `images`） |
| `createDemoFile()` | 1732 | 生成 1800×1125 渐变演示图 |
| `detectBrowserPlatform()` | 1779 | 依据 UA 判断下载引导平台 |

### 插件
| 函数 | 行 | 说明 |
| --- | --- | --- |
| `loadWorkspacePlugins()` | 405 | 读 `piclite.workspacePlugins.v1`，与内置插件合并 |
| `jsPluginDocument(script)` | 414 | 把 `.js` 包成 HTML 文档（转义 `</script`） |
| `absolutisePluginUrl(value, baseUrl)` | 419 | 相对地址→绝对地址（跳过 data/blob/javascript/#） |
| `rewritePluginCss(css, baseUrl)` | 424 | 重写 CSS 里的 `url(...)` |
| `loadPluginText(url, bridge)` | 429 | 桌面走 `fetchPlugin_source`，浏览器走 `fetch` |
| `<PluginRuntime>` | 436 | 可信插件容器（详见 [11-插件系统](11-plugin-system.md)） |

## 4.6 视图状态机

`ViewName` 取值与守卫：

- 内置视图 `watcher` / `rename` / `gallery` 是**内置插件**，可在「设置 → 插件」中停用。
- 在 `useEffect`（:2353）中：若当前视图对应的内置/自定义插件被禁用，自动回退到 `workspace`。
- 插件视图以 `plugin:${id}` 形式出现在导航。

## 4.7 导入与导出

| 能力 | 实现 |
| --- | --- |
| 选图 | `<input type=file multiple>`（Web）或 `bridge.selectImageEntries()`（桌面，带缩略图，避免全量解码） |
| 导入文件夹 | `bridge.selectImageFolderEntries()` 递归收集；配合 `onImageImportProgress` 显示进度 |
| 大批量 | `runImport()` 包装带进度的操作；`batchThreshold`（默认 30）以上走低内存队列 |
| 缩略图延迟加载 | `sourceIsThumbnail=true` 的项在真正压缩前才通过 `readImagesFromPaths` 回读原图（`compressImage` 开头） |
| 导出 | `exportItems()`：`download`（a + ObjectURL）、`overwrite`（File System Access `createWritable`）、`same-folder`/`fixed-folder`（`bridge.exportImages`） |

## 4.8 关键行为说明

1. **格式回退保护**：`canvasCompress` 编码后校验 `isRequestedMimeType(result.type, outputType)`，若浏览器把 WebP 回退成 PNG 会直接抛错，避免产出错误格式。
2. **WKWebView WebP 问题**：Web 端请求 WebP 且存在原生桥时，先把合成结果编码为 PNG，再交给 Rust 转 WebP（Base64 传输），绕开 WKWebView 无法编码 WebP 的限制。
3. **动图保护**：动态 WebP 只允许 `keep`/`image/webp`；浏览器端不允许把 GIF 转动态 WebP（会明确报错而不是静默压成静态图）。
4. **实时预览串行化**：`livePreviewRunningRef` + `livePreviewPendingRef` 保证同时只有一个预览任务，且只执行最后一次参数。
5. **ObjectURL 回收**：所有 `URL.createObjectURL` 的引用都登记在 ref（如 `galleryUrlsRef`）或 `useEffect` cleanup 中统一 `revokeObjectURL`。
