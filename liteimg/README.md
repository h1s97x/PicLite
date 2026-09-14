# LiteImg

本地优先的图片压缩工作台。**图片全程在浏览器内处理，不会上传到服务器。**

这是从 [PicLite](../) 提炼出的 Phase 1 极简骨架：保留最有价值的三样东西
（智能择优策略、目标体积自适应搜索、显式约束优先的体积守卫），
去掉全部历史包袱，**不包含任何 Rust / 桌面端代码**。

> `liteimg` 是占位名。改名只需替换目录名与 `package.json` 的 `name`、`Dockerfile` 中的服务名。

## 快速开始

```bash
npm install
npm run dev        # http://localhost:5173
```

验证与构建：

```bash
npm run typecheck  # tsc --noEmit
npm test           # node --test（纯函数单测）
npm run build      # 产出 dist/
```

容器化部署：

```bash
docker compose up --build -d   # http://localhost:3456
```

## 目录结构

```
src/
├── core/                 纯逻辑层：无 React、无副作用，可被 Node 直接单测
│   ├── policy.ts             择优策略 + 保真门槛（决策）
│   ├── compress.ts           压缩管线入口（编排）
│   ├── dimensions.ts         目标尺寸（只缩不放）
│   ├── metadata.ts           PNG/JPEG 元数据剥离 + EXIF 方向保留
│   ├── watermark.ts          可见水印 / 盲水印
│   ├── probe.ts              格式探测、动态 WebP 判定、尺寸读取
│   ├── format.ts             体积/命名/模板纯函数
│   └── encode/               编码器（唯一与 Canvas/WebCodecs 耦合的地方）
│       ├── canvas.ts             JPEG / PNG / WebP
│       ├── gif.ts                动态 GIF 重编码
│       └── indexed-png.ts        手写索引色 PNG
├── store/settings.ts     持久化 + 版本迁移 + 字段钳制
├── plugin/               可信插件容器（Shadow DOM + Proxy 作用域）
├── ui/                   React 视图层
└── styles.css            手写主题变量（深色模式只覆盖变量）
```

分层规则只有一条：**`core/` 不允许 import `ui/` 或 `plugin/`**。
编码执行与业务判断严格分离，因此策略改动只需改 `policy.ts` 并补一条单测。

## 设计取舍

### 1. 真实编码，不做字节预测

目标体积、智能择优、体积守卫全部调用真实编码器测量，不估算。
代价是 CPU 开销，收益是所有结果都可复现、不会"看起来应该更小"。

### 2. 显式约束优先于静默优化

用户指定的格式 / 尺寸 / 水印是**硬约束**。体积守卫遇到"结果反而更大"时：

| 情况 | 行为 |
| --- | --- |
| 无视觉变换 | 返回原图（`keptOriginal`） |
| 有视觉变换且非无损 | 沿质量阶梯下降，取第一个小于原图的结果 |
| 有视觉变换且无损 | **直接返回候选** —— 绝不偷偷降质量来满足守卫 |

无损缩放本来就可能更大，静默降质量会让控件"看起来失灵"，比体积超标更糟。

### 3. 目标是"最小但值得"

有损智能压缩必须省下足够字节才值得改变像素：

- `balanced`：省下 `max(256, 原图 × 5%)`
- `small`：省下 `max(128, 原图 × 2%)`

否则返回原图，并在 `strategy` 字段说明原因（会直接展示在 UI 上）。

### 4. 串行队列，不是 Promise.all

批量压缩逐个执行。并发解码多张大图会瞬间拉高内存峰值，甚至让标签页崩溃。
宁可慢一点，也不要崩。

### 5. ObjectURL 统一登记回收

所有 `URL.createObjectURL` 的产物登记在 `urlsRef` 中，移除、替换、卸载时统一回收。
`keptOriginal` 时复用源 URL，避免为同一份 Blob 建立两个 URL。

### 6. 插件是可信容器，不是沙箱

能防住意外污染（样式、DOM 查询、主题存储），防不住恶意代码。
因此 UI 上明确告知用户"只安装你信任的插件"，不做虚假的安全承诺。

## 已知边界

这些是 Phase 1 有意识的能力缺口，不是缺陷：

- **不支持动态 WebP**：纯浏览器无法编码，代码会明确报错而不会把动画压成静态图
- **择优候选串行编码**：没有 Rust 侧的 `thread::scope` 并行
- **不支持 GIF → 动态 WebP 转换**：同上
- **无剪贴板监听 / 文件夹监控 / 悬浮窗 / 托盘**：这些需要原生进程
- **导出为浏览器下载**：没有桌面端的原地覆写（`ExportMode` 类型已预留）
- **无 ESLint**：仅用 `tsc --noEmit` 做类型门禁，保持依赖精简；需要时再加

## 与 PicLite 的对应关系

| LiteImg | PicLite 来源 | 改动 |
| --- | --- | --- |
| `core/policy.ts` | `app/compression-policy.ts` | 近乎原样，补充注释 |
| `core/metadata.ts` | `app/piclite-app.tsx` 994–1084 | 签名由 `File` 放宽为 `Blob` |
| `core/watermark.ts` | 同上 1107–1216 | 去掉未使用的 width/height 参数 |
| `core/encode/*` | 同上 1233–1429 | 删除原生桥分支 |
| `core/compress.ts` | 同上 1433–1731 | 删除全部 `nativeBridge.*` 分支 |
| `plugin/` | 同上 399–550 | `fetchPluginSource` 改为 `fetch` |
| `store/settings.ts` | `desktop/clop-store.ts` + `app/piclite-app.tsx` 617–807 | 合并并重写迁移逻辑 |

## 下一步

1. 用你自己的视图替换 `Workbench` 的三栏内容
2. 需要原生能力时，新增 `src/bridge/` 并在运行时注入实现（`core/` 无需改动）
3. 扩展插件时，在内置视图表 `plugin/registry.ts` 的 `BUILTIN_PLUGINS` 注册
