# 11 · 插件系统与扩展点

## 11.1 概念

PicLite 的「插件」是**工作区视图扩展**：一个插件 = 一个可停用的导航项 + 一段页面内容。

- **内置插件（`kind: "builtin"`）**：由 `app/piclite-app.tsx` 自身实现，只是把视图抽出来并允许用户停用。
  | id | 名称 | 实现视图 |
  | --- | --- | --- |
  | `watcher` | 文件夹监测 | 监控视图 |
  | `rename` | 图片批量重命名 | `BatchRenamePage`（:552） |
  | `gallery` | 图库 | 图库视图 |
- **HTML 插件（`kind: "html"`）**：`source` 字段存完整 HTML 文本。
- **URL 插件（`kind: "url"`）**：`url` 字段存页面地址，运行时拉取（`loadPluginText`）。

## 11.2 存储与加载

| 项 | 值 |
| --- | --- |
| 键 | `piclite.workspacePlugins.v1`（localStorage） |
| 读取 | `loadWorkspacePlugins()`（:405），与 `BUILTIN_WORKSPACE_PLUGINS` 合并 |
| 合并规则 | 内置项以存档中的 `enabled` 为准（缺省 `true`）；非内置项原样追加 |
| 变更事件 | `piclite:plugins-changed` |

视图名：`plugin:${id}`（如 `plugin:watcher`）。
守卫（`useEffect`，:2353）：若当前视图对应的插件被禁用，自动回退到 `workspace`。

## 11.3 `PluginRuntime`（`app/piclite-app.tsx:436`）

### 渲染流程
1. 取源码：`plugin.source` 优先，否则 `loadPluginText(plugin.url, bridge)`（桌面走 `fetchPlugin_source` 命令，绕过 CORS；浏览器走 `fetch`）。
2. `DOMParser` 解析为文档。
3. 在宿主 `div` 上 `attachShadow({ mode: "open" })`，注入运行时基础样式（`:host` 明暗主题）。
4. 注入 `<style>`（CSS 中的 `url()` 用 `rewritePluginCss` 绝对化）与 `<link rel=stylesheet>`（拉取后转内联）。
5. 剥离 `<script>` 后把 `parsed.body.innerHTML` 塞进 `.piclite-plugin-page` 容器。
6. 改写 `src` / `href` / `action` / `poster` 为绝对地址；`<a href>` 强制 `target="_blank" rel="noreferrer noopener"`。
7. 构造 `PicLitePlugin` API 与三个 Proxy（`window` / `document` / `localStorage`），用 `new Function(...)` 执行**经典脚本**（非 module）。
8. 卸载时 `disposed = true`，清空 shadowRoot，删除 `window.PicLitePlugin`。

### `PicLitePlugin` API（v1.0.0）
```ts
{
  version: "1.0.0";
  root: HTMLElement;        // #piclite-plugin-root 或页面容器
  theme: "light" | "dark";
  post(type: string, payload?: unknown): void;
}
```
`post()` 会 `window.dispatchEvent(new CustomEvent("piclite:plugin-message", { detail: { pluginId, type, payload } }))`，前端可据此响应。

### 作用域隔离（Proxy 行为）
| 对象 | 拦截 |
| --- | --- |
| `document` | `documentElement` / `body` → 页面容器；`querySelector` / `querySelectorAll` → shadow 内查询；`getElementById` → `shadow.querySelector("#" + CSS.escape(id))` |
| `window` | `document` → scopedDocument；`localStorage` → scopedStorage；`PicLitePlugin` → api |
| `localStorage` | 名称含 `theme` 的 `getItem` 返回当前主题；含 `theme` 的 `setItem` / `removeItem` **被忽略**（防止插件改全局主题） |

### 限制
- **不支持 `type="module"` 脚本**——会抛出明确错误并要求打包成单个经典 JS 文件。
- 脚本通过 `new Function` 执行，注入参数顺序：`window, document, PicLitePlugin, localStorage`，并附加 `//# sourceURL=piclite-plugin-<id>-<index>.js` 便于调试。
- `<a>` 外链由 `open_external_url` 白名单之外一律新窗口打开。

## 11.4 安全模型

**定位：可信插件容器（trusted runtime），不是沙箱。** 源码注释明确说明这一点。

| 措施 | 说明 |
| --- | --- |
| 来源限制 | 桌面端 `fetch_plugin_source` 仅允许 HTTP(S)、8 MB 上限、15 s 超时、UTF-8 |
| Module 脚本禁止 | 避免 import maps / 动态加载绕过审查 |
| Storage 主题保护 | 插件无法改写含 `theme` 的存储键 |
| DOM 作用域 | `document` 查询被限制在 shadowRoot |
| 外链 | `<a>` 强制 `noopener noreferrer`；`open_external_url` 走域名白名单 |
| 无 Tauri 直连 | 插件运行时**不暴露** `window.picLite`，无法直接调用原生命令 |

> 因此：只应安装你信任的插件。

## 11.5 其他扩展点

| 扩展点 | 位置 | 说明 |
| --- | --- | --- |
| 新增图床 | Rust `upload_*` + `upload_image_sync`（`lib.rs:5065`） | 在 provider 分派处加分支；前端 `UploadSettings.type` 增加枚举 |
| 新增压缩格式 | Rust `encode_static` / `encode_static_ref` + `extension_for`；前端 `smartCandidates` | 需同步 `compression-policy.ts` |
| 新增内置视图 | `app/piclite-app.tsx` 的 `ViewName` + `BUILTIN_WORKSPACE_PLUGINS` | 自动出现在导航并可停用 |
| 新增 Tauri 命令 | `lib.rs` 加 `#[tauri::command]` 并注册到 `generate_handler!`；`tauri-bridge.ts` 暴露；`NativeBridge` / `PicLiteBridge` 声明 | 三处必须同步 |
| 主题 | `app/globals.css` 的 `:root` 变量 + `colorTheme` 枚举 | |
| 水印字体 | `saveImportedFont` / `list_system_fonts` | |

## 11.6 相关文档

- `docs/PLUGIN_DEVELOPMENT.md`（中文）/ `PLUGIN_DEVELOPMENT.en-US.md`（英文）
- `docs/PORTABLE.txt`：Windows 便携模式说明
- `docs/RELEASE-*.md`：各版本发布说明（1.6.0 → 1.8.3）
