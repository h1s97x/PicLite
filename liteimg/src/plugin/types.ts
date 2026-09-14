/**
 * 插件契约。
 *
 * 定位声明：这是**可信插件容器**，不是沙箱。
 * 它能阻止插件意外污染宿主（样式、DOM 查询、主题存储），
 * 但无法防御恶意代码。因此产品上必须明确告知用户"只安装你信任的插件"。
 */

export type PluginKind = "builtin" | "html" | "url";

export type WorkspacePlugin = {
  id: string;
  nameZh: string;
  nameEn: string;
  kind: PluginKind;
  enabled: boolean;
  /** kind === "html" 时保存完整 HTML 文本。 */
  source?: string;
  /** kind === "url" 时保存页面地址。 */
  url?: string;
};

/** 通过 `window.PicLitePlugin` / `window.LiteImgPlugin` 暴露给插件脚本的 API。 */
export type PluginApi = {
  version: string;
  /** 插件页面容器（#liteimg-plugin-root，缺省时为页面根节点）。 */
  root: HTMLElement;
  theme: "light" | "dark";
  post: (type: string, payload?: unknown) => void;
};

export const PLUGIN_API_VERSION = "1.0.0";
export const PLUGIN_GLOBAL = "LiteImgPlugin";
export const PLUGIN_MESSAGE_EVENT = "liteimg:plugin-message";
