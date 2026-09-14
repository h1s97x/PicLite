# 07 · 核心算法与关键流程

## 7.1 智能择优压缩（Smart Candidate Selection）

**目标**：不假设「WebP 一定更小」，而是**真实编码**每个候选再选最小者；若节省量不足以抵消画质损失，则保留原图。

### 浏览器端
- 入口：`compressImageBase`（`app/piclite-app.tsx:1456`）。
- 候选生成：`smartCandidates`（:1433）。
  - 依据 `app/compression-policy.ts` 的 `smartCandidateOutputFormats`：`keep` → `[keep, image/webp]`；显式格式 → 只有一个（硬约束）。
  - 按模式钳制质量上限：`lossless` 92 / `balanced` 82 / `small` 48。
- 择优：逐个 `encodeCandidate` 后取 `blob.size` 最小者。
- 保真门槛：`isSmartCompressionWorthwhile(originalBytes, outputBytes, mode)`
  - `balanced`：需省 `max(256, orig*5%)` 字节
  - `small`：需省 `max(128, orig*2%)` 字节
  - 不满足 → `keptOriginal: true`，并把原因写进 `strategy`（中文说明，如「候选仅节省 X，低于 Y 的保真门槛」）。

### 桌面端（Rust `optimize_image_data`，`lib.rs:1888`）
1. 解码：`decode_static_oriented`（先纠正 EXIF 方向，再解码，避免后续重复纠正）。
2. 透明检测：`has_transparency`。
3. 候选格式顺序：
   - 先把源格式（且不是「jpg + 透明」这种不可行组合）加入；
   - 再补充：有透明 → `["webp","png"]`；无透明 → `["webp","jpg","png"]`。
4. **并行编码**：`pixel_count <= 24_000_000 && formats.len() > 1` 时用 `thread::scope` 并行编码；否则串行（避免超大图内存峰值）。
   - `lossless` 模式下 PNG 用 `quality = 100`（PNG 无感知质量控制）。
5. 取 `bytes.len()` 最小者。
6. 节省判定：`mode == "auto"` → `has_meaningful_savings`；否则要求 `best < original`。
7. `prevent_larger && !worthwhile && !visual_transform` → 直接返回原字节（扩展名也还原为源扩展名）。

### 体积守卫（preventLarger）
当结果反而更大：
- **无视觉变换**（没缩放、没改格式）→ 返回原图。
- **有视觉变换且非 lossless** → 沿 `guarded_quality_steps` 阶梯降质量，取第一个小于原图的结果；都不满足则返回阶梯中最小者。
- **有视觉变换且 lossless** → 直接返回候选。注释明确：*「用户要求的无损缩放/改格式本来就可能更大，绝不能通过偷偷降质量来满足体积守卫」*。

## 7.2 目标文件大小（Target Size）

`compressImage`（`app/piclite-app.tsx:1649`）：

```
targetBytes = max(1000, floor(targetSizeKb * 1000 * 0.98))   // 十进制 KB + 2% 安全余量
hasExplicitTransform = format!==keep || scale<100 || resize || 有水印

若 originalBytes <= targetBytes && !hasExplicitTransform → 直接保留原图（strategy="原图已低于 X KB"）

最多 9 轮自适应搜索（每轮用真实编码器测量）：
  pass < 3 且 quality > 38：
      adaptiveQuality = clamp(38, floor(quality * clamp(0.58, 0.86, ratio*1.15)))
      quality = min(adaptiveQuality, max(38, quality - 8))
  否则：
      reduction = clamp(0.42, 0.86, sqrt(ratio) * 0.96)
      scale     = max(0.1, round(scale * reduction, 1))   （至少再降 0.1）
      quality   = clamp(46, 70, quality + 14)             （降尺寸后恢复合理质量）
  ratio = targetBytes / result.blob.size
命中 targetBytes → strategy = "≤ X KB · Q% · Y% 尺寸"
9 轮仍不中 → 返回历史最小者，strategy = "最接近 X KB · ..."
```

关键约束：每轮都把 `targetSizeKb` 置 0、`mode` 置 `manual`、`preventLarger` 置 false，避免递归。

## 7.3 尺寸计算

`getTargetDimensions`（:1086）与 Rust `target_dimensions`：
- 若开启 `resize`，先按 `width`/`height` 限幅（**只缩不放**）；
- 再乘 `scale / 100`；
- 保持宽高比（`lockRatio`）。
- Rust 侧缩放用 `FilterType::Lanczos3`。

## 7.4 GIF / 动态 WebP

### 浏览器端 GIF（`animatedGifCompress`，:1233）
依赖 WebCodecs `ImageDecoder` + `gifenc`：
1. `new ImageDecoder({ data, type: "image/gif" })`，等待 `tracks.ready`，取 `frameCount`。
2. 颜色数：`colors = clamp(2, 256, round(2 + 254 * (quality/100)^1.45))`（指数曲线，低质量快速降色）。
3. 逐帧：`drawImage` → 应用可见水印/盲水印 → `getImageData` → `quantize(rgba, colors, { format: "rgba4444", oneBitAlpha: true })` → `stochasticDitherToPalette` → `encoder.writeFrame`。
4. 帧延时：`max(20, round(duration/1000))`；`repeat: 0`（无限循环）；若调色板存在全透明色则设置 `transparentIndex`。
5. `encoder.finish()` → `new Blob([encoder.bytes()], { type: "image/gif" })`。

### 三角抖动（`stochasticDitherToPalette`，:1351）
基于坐标哈希的确定性噪声，强度与质量反比；避免 Floyd–Steinberg 的逐行扫描开销与拖影。

### 索引色 PNG（`encodeIndexedPng`，:1399）
手写 PNG 编码器：量化 → 抖动 → `CompressionStream("deflate")` 压缩 IDAT → 手写 IHDR/PLTE/tRNS/IDAT/IEND（CRC32 查表，`pngChunk` :1386）。
调色板大小 `pngPaletteSize(quality)`：64–256 非线性映射。

### 动态 WebP
浏览器端**不做**；`compressImageBase` 明确抛错：
- 动图 WebP 只允许 `keep` / `image/webp`（否则「已停止处理以避免动画被压成静态图」）。
- 无原生桥时抛「需要 PicLite 桌面客户端」。
桌面端由 `compress_animation_data` / `compress_animation_with_watermark_data`（`lib.rs:2555/2597`）用 `webp::AnimDecoder/AnimEncoder` 处理。

### 动图水印
水印图层先在浏览器编码成 PNG 字节，连同 `opacity/rotation/layout/density/position` 一起传给 Rust（或纯浏览器路径直接合成）。

## 7.5 元数据剥离（无损路径）

| 函数 | 行 | 说明 |
| --- | --- | --- |
| `optimizeLosslessly(file)` | 1080 | 只剥元数据，不改像素 |
| `stripPngMetadata` | 994 | 遍历 PNG chunk，丢弃非关键 chunk（保留 IHDR/PLTE/IDAT/IEND 等） |
| `stripJpegMetadata` | 1014 | 丢弃 APPn/COM 段，保留 SOI/SOF/EOI |
| `readExifOrientation` / `minimalOrientationSegment` | 1045 / 1063 | 剥离前读出方向，剥离后写回最小方向段，避免「剥离后图片躺倒」 |

## 7.6 批量重命名

### 模板占位符（`batch_rename_name`，`lib.rs:566`）
| 占位符 | 含义 |
| --- | --- |
| `{name}` | 原文件名（不含扩展名） |
| `{name:words}` | 按非字母数字切词再用分隔符连接 |
| `{name:initials}` | 每个词首字母大写后连接 |
| `{ext}` | 扩展名（若模板未含 `{ext}`，自动追加 `.ext`） |
| `{folder}` | 父目录名 |
| `{match}` | 正则匹配到的文本 |
| `{code}` | 由捕获组拼成的编号 |
| `{index}`、`{index:0N}`（N=1..8） | 序号及零填充 |
| `{1}`、`{2}`… | 正则捕获组 |
| `{N:initial}` / `{N:initials}` / `{N:words}` | 捕获组的派生形式 |

- `rename_code`（:643）：单捕获组直接返回；多个则按 `first_padding` / `second_padding` 零填充后拼接（`padded_capture` :559，宽度 1–12）。
- `safe_file_name` 做非法字符清理。
- 默认模板：`{code}_{name}`。
- 两阶段执行（`apply_batch_rename` :902）：先全部改名为临时名，再改成最终名，避免 A→B 与 B→A 互相覆盖。

### 正则来源
- 普通模式：对文件名匹配 `pattern`。
- 目录重命名模式（`folder_rename`）：对**相对输入根目录的路径**匹配（`folder_match_for_path` :734），得到 `{folder}` / `{match}` / 捕获组。

## 7.7 文件夹监测

### 校验（`validated_watch_rules`，`lib.rs:5175`）
1. 基本校验：输入目录非空且存在；输出目录存在或可创建；后缀非空。
2. 若关闭 `only_when_needed`，只在「输出目录 ≠ 输入目录」时才禁止重叠——**开启按需压缩时允许输出到源目录覆盖原图**（这是用户显式选择）。
3. 正则（`regex_filter` / `folder_pattern`）编译校验。
4. 输出目录循环检测（`is_within_directory`）。

### 处理（`process_watched_file`，`lib.rs:3190`）
1. 路径与扩展名检查；`registered_output` 跳过 PicLite 自己生成的产物（读 `.piclite-generated.txt`）。
2. `processing` 集合去重（并发事件）。
3. `settings.regex_filter` 过滤（Windows 上用 `/` 统一分隔符）。
4. `watched_file_needs_processing`（:717）：开启 `only_when_needed` 时，若格式已匹配且尺寸无需变化则跳过。
5. 读原文件 → `optimize_image` → `watched_output_name`（:664）生成输出名（支持目录重命名模板或 `{name}{suffix}` 模板）→ 原子写入 → `mark_output`（登记到 `.piclite-generated.txt`）→ `record_optimised_output`（:3002，定期清理）。
6. 复制/移动原文件（依 `keep_original` 与 `input_folder` 设置）。
7. `emit("watcher:event", { status: "success" | "error", ... })`。
8. 结束后延迟（1.5 s）从 `processing` 移除，避开编辑器保存时的重复事件。

## 7.8 剪贴板压缩流程

```
剪贴板变化（changeCount / sequenceNumber）
  → 优先读文件路径（单目录优先，最多 20 张）
  → 无路径则读位图（PNG 字节 + 指纹）
  → 指纹去重（paths:... 或位图指纹，上限 200 条）
  → 悬浮窗不存在：pending_clipboard + ensure_dropzone_window()
     存在：emit clipboard:paths / clipboard:image
  → useOptimiser.optimise() → quick_compress_paths
  → copy_compressed_data（写文件 + 复制文件引用）
  → suppress_next_clipboard_observation()  // 防止把结果再喂回监听
```

## 7.9 水印合成

| 类型 | 实现 |
| --- | --- |
| 文字 | `createWatermarkLayer` 在离屏 canvas 绘制（字体、颜色、透明度、旋转、阴影、密度、位置） |
| 图片 | 用户提供的 `imageDataUrl`，按 `imageScale` 缩放后绘制 |
| 盲水印 | `applyBlindWatermark`：基于画布像素做轻微调制（不可见，可校验） |

布局：`layout` 控制平铺/单个，`density` 控制平铺密度，`positionX/positionY` 控制单个时的位置。

## 7.10 输出保留策略（监控）

| 设置 | 行为 |
| --- | --- |
| `keep_original` | 原文件保留（默认） |
| `output_suffix` | 输出文件后缀（默认 `-piclite`） |
| `rename_template` | 输出文件名模板 |
| `folder_rename` | 输出时按父目录规则重命名 |
| `only_when_needed` | 仅当格式/尺寸需要变化时才处理 |
| 产物清理 | `cleanup_optimised_files` 按后缀与保留时长定期清理 |
