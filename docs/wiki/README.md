# PicLite Code Wiki

> 面向开发者的结构化代码文档。基于仓库源码（`v1.8.3`，release date `2026-09-12`）分析生成。

## 文档导航

| 编号 | 文档 | 内容 |
| --- | --- | --- |
| 01 | [项目总览](01-project-overview.md) | 产品定位、能力矩阵、技术栈一览、三端形态 |
| 02 | [整体架构](02-architecture.md) | 分层架构、四种构建产物、核心数据流、跨端桥接 |
| 03 | [目录结构与模块职责](03-repository-layout.md) | 逐目录说明与模块边界 |
| 04 | [Web 工作台 (`app/`)](04-web-workbench.md) | 页面入口、状态模型、UI 组件、压缩入口 |
| 05 | [桌面悬浮窗 (`desktop/`)](05-desktop-floating-window.md) | 渲染入口、设置存储、Tauri 桥、监控运行时 |
| 06 | [Rust 后端 (`src-tauri/`)](06-rust-backend.md) | 全局状态、51 条 Tauri 命令、托盘/剪贴板/窗口 |
| 07 | [核心算法与流程](07-core-algorithms.md) | 智能择优、目标体积、GIF/动图、批量重命名、监控 |
| 08 | [数据模型与持久化](08-data-model-and-persistence.md) | 类型清单、localStorage/IndexedDB/原生配置 |
| 09 | [依赖关系](09-dependencies.md) | 前端/后端依赖树、模块依赖图、外部服务 |
| 10 | [运行、构建与部署](10-build-run-deploy.md) | 本地开发、测试、Docker、Nginx/systemd、CI |
| 11 | [插件系统与扩展点](11-plugin-system.md) | 可信插件容器、运行时 API、内置插件 |
| 12 | [测试与质量保障](12-testing.md) | 测试分层、用例清单、Lint、冒烟脚本 |

## 阅读建议

- **新贡献者**：按 01 → 02 → 03 → 10 顺序阅读，先建立整体认知并跑通本地环境。
- **改压缩效果**：读 04（`compressImage*`）与 06（`optimize_image_data`），并对照 07 的策略说明与 12 的回归用例。
- **改桌面自动化**（剪贴板/监控/悬浮窗）：读 05 与 06 的 `DesktopState`、`start_clipboard_monitor`、`start_watcher`。
- **加一个图床**：读 06 的 `upload_*` 系列函数与 09 的协议依赖。

## 关键速查

- 版本：`package.json`（`1.8.3`）与 `src-tauri/Cargo.toml`（`1.8.3`）需同步
- Web 入口：`app/page.tsx` → `app/piclite-app.tsx` 的 `PicLiteApp`
- 桌面入口：`desktop/renderer.tsx`（按 `window.picLite.windowLabel` 分发）
- Rust 入口：`src-tauri/src/main.rs` → `piclite_lib::run()`（`src-tauri/src/lib.rs`）
- Tauri 命令总表：`src-tauri/src/lib.rs` 的 `generate_handler!`（见 06）
- 桥接契约：`desktop/clop-types.ts` 的 `PicLiteBridge`（悬浮窗）与 `app/piclite-app.tsx` 的 `NativeBridge`（工作台）
