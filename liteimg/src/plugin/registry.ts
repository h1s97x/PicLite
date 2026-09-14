/**
 * 插件的存储、合并与资源加载。
 *
 * 纯逻辑与 DOM 组件分离：本文件不依赖 React，可单测。
 */

import { STORAGE_KEYS } from "../store/settings.ts";
import type { WorkspacePlugin } from "./types.ts";

/**
 * 内置视图（以代码实现、可被用户停用）。
 * 新增一个内置视图：在这里加一条，并在 ui/App.tsx 的视图分发中加对应分支。
 */
export const BUILTIN_PLUGINS: WorkspacePlugin[] = [];

function isPluginKind(value: unknown): value is WorkspacePlugin["kind"] {
  return value === "builtin" || value === "html" || value === "url";
}

function sanitizePlugin(value: unknown): WorkspacePlugin | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
  if (!id) return null;
  const kind = isPluginKind(candidate.kind) ? candidate.kind : null;
  if (!kind) return null;
  return {
    id,
    nameZh: typeof candidate.nameZh === "string" && candidate.nameZh.trim() ? candidate.nameZh : id,
    nameEn: typeof candidate.nameEn === "string" && candidate.nameEn.trim() ? candidate.nameEn : id,
    kind,
    enabled: candidate.enabled !== false,
    source: typeof candidate.source === "string" ? candidate.source : undefined,
    url: typeof candidate.url === "string" ? candidate.url : undefined,
  };
}

/**
 * 内置插件以存档中的 enabled 为准（缺省启用）；非内置插件原样追加。
 * 这样"停用内置视图"是用户偏好，而不会因为升级被重置。
 */
export function mergePlugins(plugins: WorkspacePlugin[]): WorkspacePlugin[] {
  const builtins = BUILTIN_PLUGINS.map((plugin) => ({
    ...plugin,
    enabled: plugins.find((item) => item.id === plugin.id)?.enabled ?? true,
  }));
  return [...builtins, ...plugins.filter((plugin) => plugin.kind !== "builtin")];
}

export function loadPlugins(): WorkspacePlugin[] {
  if (typeof window === "undefined") return [...BUILTIN_PLUGINS];
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.plugins);
    const parsed = saved ? (JSON.parse(saved) as unknown[]) : [];
    const plugins = Array.isArray(parsed)
      ? parsed.map(sanitizePlugin).filter((plugin): plugin is WorkspacePlugin => plugin !== null)
      : [];
    return mergePlugins(plugins);
  } catch {
    return [...BUILTIN_PLUGINS];
  }
}

export function savePlugins(plugins: WorkspacePlugin[]) {
  try {
    window.localStorage.setItem(STORAGE_KEYS.plugins, JSON.stringify(plugins));
  } catch {
    // 忽略：插件列表落盘失败不影响已加载的插件运行。
  }
}

/** data/blob/javascript/# 等协议不做 URL 绝对化，否则会破坏内联资源。 */
export function absolutiseUrl(value: string, baseUrl?: string) {
  if (
    !baseUrl ||
    !value ||
    value.startsWith("#") ||
    value.startsWith("data:") ||
    value.startsWith("blob:") ||
    value.startsWith("javascript:")
  ) {
    return value;
  }
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return value;
  }
}

/** 把 CSS 中的 url(...) 重写为绝对地址，避免插件样式引用相对路径时全部 404。 */
export function rewriteCss(css: string, baseUrl?: string) {
  if (!baseUrl) return css;
  return css.replace(
    /url\((['"]?)([^)'"\s]+)\1\)/g,
    (_match, quote: string, value: string) =>
      `url(${quote}${absolutiseUrl(value, baseUrl)}${quote})`,
  );
}

/** 把独立 .js 文件包成一个最小 HTML 文档，复用同一条加载流程。 */
export function jsPluginDocument(script: string) {
  const safeScript = script.replace(/<[/]script/gi, "<" + "\\/" + "script");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>html,body,#liteimg-plugin-root{height:100%;margin:0;font-family:system-ui}</style></head><body><main id="liteimg-plugin-root"></main><script>${safeScript}</script></body></html>`;
}

export async function loadPluginText(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

/** 解析插件清单：https://example.com/plugin/manifest.json */
export function parsePluginManifest(text: string): { nameZh: string; nameEn: string; url: string } | null {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const url = typeof parsed.url === "string" ? parsed.url.trim() : "";
    if (!url) return null;
    return {
      nameZh: typeof parsed.nameZh === "string" && parsed.nameZh.trim() ? parsed.nameZh : url,
      nameEn: typeof parsed.nameEn === "string" && parsed.nameEn.trim() ? parsed.nameEn : url,
      url,
    };
  } catch {
    return null;
  }
}
