/**
 * 可信插件容器。
 *
 * 隔离手段（按强度递增）：
 *  1. Shadow DOM：插件样式不外泄，宿主选择器不外泄。
 *  2. document Proxy：querySelector / getElementById 被限制在 shadowRoot 内。
 *  3. localStorage Proxy：含 "theme" 的写入被忽略，插件无法篡改宿主主题。
 *  4. 禁止 type="module"：避免通过动态 import 绕过加载审查。
 *
 * 明确不做的：这不是沙箱。脚本仍通过 new Function 在宿主 window 上执行。
 */

import { useEffect, useRef, useState } from "react";
import { absolutiseUrl, jsPluginDocument, loadPluginText, rewriteCss } from "./registry.ts";
import { PLUGIN_API_VERSION, PLUGIN_GLOBAL, PLUGIN_MESSAGE_EVENT } from "./types.ts";
import type { Language } from "../types.ts";
import type { PluginApi, WorkspacePlugin } from "./types.ts";

const RUNTIME_STYLE = `:host{display:block;width:100%;min-height:100%;background:#fff;color:#172033}
:host([data-theme='dark']){background:#0b1220;color:#e6eef8}
.liteimg-plugin-page{width:100%;min-height:100%;box-sizing:border-box}`;

type Props = {
  plugin: WorkspacePlugin;
  language: Language;
  theme: "light" | "dark";
};

export function PluginRuntime({ plugin, language, theme }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let disposed = false;
    let activeApi: unknown;
    let activeHost: HTMLDivElement | null = null;

    const boot = async () => {
      try {
        setError("");
        const raw = plugin.source || (plugin.url ? await loadPluginText(plugin.url) : "");
        if (!raw) {
          throw new Error(language === "en" ? "The plugin has no page source." : "插件没有可运行的页面内容。");
        }
        if (disposed || !hostRef.current) return;

        // 独立 .js 插件包成最小 HTML 文档，复用同一条加载流程。
        const source = plugin.kind === "html" ? raw : jsPluginDocument(raw);

        const parsed = new DOMParser().parseFromString(source, "text/html");
        activeHost = hostRef.current;
        activeHost.dataset.theme = theme;

        const shadow = activeHost.shadowRoot || activeHost.attachShadow({ mode: "open" });
        shadow.replaceChildren();

        const runtimeStyle = document.createElement("style");
        runtimeStyle.textContent = RUNTIME_STYLE;
        shadow.append(runtimeStyle);

        for (const style of Array.from(parsed.querySelectorAll("style"))) {
          const element = document.createElement("style");
          element.textContent = rewriteCss(style.textContent || "", plugin.url);
          shadow.append(element);
        }

        // <link rel=stylesheet> 转内联：避免受站点 CORS / X-Frame-Options 影响。
        for (const link of Array.from(parsed.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]'))) {
          const href = absolutiseUrl(link.getAttribute("href") || "", plugin.url);
          if (!href) continue;
          const element = document.createElement("style");
          element.textContent = rewriteCss(await loadPluginText(href), href);
          shadow.append(element);
        }

        const page = document.createElement("div");
        page.className = "liteimg-plugin-page";
        page.dataset.theme = theme;

        // 先剥离脚本再插入 DOM，否则脚本会在内容就绪前执行。
        const body = parsed.body.cloneNode(true) as HTMLBodyElement;
        body.querySelectorAll("script").forEach((script) => script.remove());
        page.innerHTML = body.innerHTML;

        for (const element of Array.from(page.querySelectorAll<HTMLElement>("[src],[href],[action],[poster]"))) {
          for (const attribute of ["src", "href", "action", "poster"]) {
            const value = element.getAttribute(attribute);
            if (value) element.setAttribute(attribute, absolutiseUrl(value, plugin.url));
          }
        }
        page.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((anchor) => {
          anchor.target = "_blank";
          anchor.rel = "noreferrer noopener";
        });

        shadow.append(page);

        const api: PluginApi = {
          version: PLUGIN_API_VERSION,
          root: page.querySelector<HTMLElement>("#liteimg-plugin-root") || page,
          theme,
          post(type, payload) {
            window.dispatchEvent(
              new CustomEvent(PLUGIN_MESSAGE_EVENT, {
                detail: { pluginId: plugin.id, type, payload },
              }),
            );
          },
        };
        activeApi = api;
        (window as unknown as Record<string, unknown>)[PLUGIN_GLOBAL] = api;

        // 主题键写入被忽略：插件不能改动宿主主题。
        const scopedStorage = new Proxy(window.localStorage, {
          get(target, key) {
            if (key === "getItem") {
              return (name: string) => (/theme/i.test(name) ? theme : target.getItem(name));
            }
            if (key === "setItem") {
              return (name: string, value: string) => {
                if (!/theme/i.test(name)) target.setItem(name, value);
              };
            }
            if (key === "removeItem") {
              return (name: string) => {
                if (!/theme/i.test(name)) target.removeItem(name);
              };
            }
            const value = Reflect.get(target, key);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });

        const scopedDocument = new Proxy(document, {
          get(target, key) {
            if (key === "documentElement" || key === "body") return page;
            if (key === "querySelector") return shadow.querySelector.bind(shadow);
            if (key === "querySelectorAll") return shadow.querySelectorAll.bind(shadow);
            if (key === "getElementById") {
              return (id: string) => shadow.querySelector(`#${CSS.escape(id)}`);
            }
            const value = Reflect.get(target, key);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });

        const scopedWindow = new Proxy(window, {
          get(target, key) {
            if (key === "document") return scopedDocument;
            if (key === "localStorage") return scopedStorage;
            if (key === PLUGIN_GLOBAL) return api;
            const value = Reflect.get(target, key);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });

        for (const [index, script] of Array.from(parsed.querySelectorAll("script")).entries()) {
          if ((script.type || "").toLowerCase() === "module") {
            throw new Error(
              language === "en"
                ? "Module scripts are not supported by the trusted plugin runtime. Bundle the plugin into one classic JavaScript file."
                : "可信插件容器暂不支持 module 脚本，请把插件打包为单个普通 JavaScript 文件。",
            );
          }
          const src = script.getAttribute("src");
          const code = src ? await loadPluginText(absolutiseUrl(src, plugin.url)) : script.textContent || "";
          if (disposed) return;
          // 注入顺序即参数顺序；sourceURL 让 DevTools 里的堆栈可读。
          new Function(
            "window",
            "document",
            PLUGIN_GLOBAL,
            "localStorage",
            `${code}\n//# sourceURL=liteimg-plugin-${plugin.id}-${index}.js`,
          )(scopedWindow, scopedDocument, api, scopedStorage);
        }
      } catch (reason) {
        if (!disposed) setError(reason instanceof Error ? reason.message : String(reason));
      }
    };

    void boot();

    return () => {
      disposed = true;
      const target = window as unknown as Record<string, unknown>;
      if (target[PLUGIN_GLOBAL] === activeApi) delete target[PLUGIN_GLOBAL];
      activeHost?.shadowRoot?.replaceChildren();
    };
  }, [plugin, language, theme]);

  return (
    <div className="plugin-shell">
      {error && (
        <div className="plugin-error">
          <strong>{language === "en" ? "Plugin could not be loaded" : "插件载入失败"}</strong>
          <p>{error}</p>
        </div>
      )}
      <div className="plugin-host" ref={hostRef} />
    </div>
  );
}
