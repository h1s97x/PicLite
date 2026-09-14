/**
 * 设置：外观与命名 + 插件管理。
 *
 * 插件管理的安全提示是刻意的：容器不是沙箱，用户必须知道自己在加载什么。
 */

import { useRef, useState } from "react";
import { cleanSuffix } from "../core/format.ts";
import { jsPluginDocument, parsePluginManifest } from "../plugin/registry.ts";
import { uid } from "../store/settings.ts";
import { createTranslator } from "./i18n.ts";
import type { LiteImgStore } from "./useLiteImg.ts";
import type { WorkspacePlugin } from "../plugin/types.ts";

export function SettingsPanel({ store }: { store: LiteImgStore }) {
  const { preferences, plugins, setPlugins, updatePreferences, notify } = store;
  const t = createTranslator(preferences.language);
  const [pluginName, setPluginName] = useState("");
  const [pluginUrl, setPluginUrl] = useState("");
  const importRef = useRef<HTMLInputElement>(null);

  const addPlugin = (plugin: WorkspacePlugin) => {
    setPlugins((current) => [...current.filter((item) => item.id !== plugin.id), plugin]);
    notify(t(`已添加插件：${plugin.nameZh}`, `Plugin added: ${plugin.nameEn}`));
  };

  const importFile = async (file: File) => {
    const text = await file.text();
    const lower = file.name.toLowerCase();

    if (lower.endsWith(".json")) {
      const manifest = parsePluginManifest(text);
      if (!manifest) {
        notify(t("清单缺少 url 字段", "Manifest is missing the url field"));
        return;
      }
      addPlugin({
        id: uid(),
        nameZh: manifest.nameZh,
        nameEn: manifest.nameEn,
        kind: "url",
        enabled: true,
        url: manifest.url,
      });
      return;
    }

    const base = file.name.replace(/\.[^.]+$/, "");
    addPlugin({
      id: uid(),
      nameZh: base,
      nameEn: base,
      kind: "html",
      enabled: true,
      // .js 包一层最小文档；.html 直接使用。
      source: lower.endsWith(".js") ? jsPluginDocument(text) : text,
    });
  };

  return (
    <div className="settings">
      <section className="panel">
        <div className="panel-head">
          <h2>{t("外观与命名", "Appearance & naming")}</h2>
        </div>

        <label className="field">
          <span>{t("主题", "Theme")}</span>
          <select
            value={preferences.theme}
            onChange={(event) =>
              updatePreferences({ theme: event.target.value as typeof preferences.theme })
            }
          >
            <option value="system">{t("跟随系统", "System")}</option>
            <option value="light">{t("浅色", "Light")}</option>
            <option value="dark">{t("深色", "Dark")}</option>
          </select>
        </label>

        <label className="field">
          <span>{t("语言", "Language")}</span>
          <select
            value={preferences.language}
            onChange={(event) =>
              updatePreferences({ language: event.target.value as typeof preferences.language })
            }
          >
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </label>

        <label className="field">
          <span>{t("输出文件名后缀", "Output suffix")}</span>
          <input
            type="text"
            value={preferences.exportSuffix}
            onChange={(event) =>
              updatePreferences({ exportSuffix: cleanSuffix(event.target.value) })
            }
          />
        </label>

        <label className="field">
          <span>{t("输出文件命名模板", "File name template")}</span>
          <input
            type="text"
            value={preferences.renameTemplate}
            onChange={(event) => updatePreferences({ renameTemplate: event.target.value })}
          />
          <small className="muted">
            {t(
              "可用：{name} {suffix} {ext} {date} {time} {datetime} {size} {width} {height}",
              "Available: {name} {suffix} {ext} {date} {time} {datetime} {size} {width} {height}",
            )}
          </small>
        </label>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>{t("插件", "Plugins")}</h2>
          <span className="muted">{plugins.length}</span>
        </div>

        <p className="warning">
          {t(
            "插件以可信代码方式运行，可以访问页面内容。请只安装你信任的插件。",
            "Plugins run as trusted code and can access page content. Only install what you trust.",
          )}
        </p>

        <ul className="plugin-list">
          {plugins.map((plugin) => (
            <li key={plugin.id}>
              <label className="inline">
                <input
                  type="checkbox"
                  checked={plugin.enabled}
                  onChange={(event) =>
                    setPlugins((current) =>
                      current.map((item) =>
                        item.id === plugin.id ? { ...item, enabled: event.target.checked } : item,
                      ),
                    )
                  }
                />
                <span>
                  {preferences.language === "zh" ? plugin.nameZh : plugin.nameEn}
                  <small className="muted"> · {plugin.kind}</small>
                </span>
              </label>
              <button
                type="button"
                className="ghost"
                onClick={() =>
                  setPlugins((current) => current.filter((item) => item.id !== plugin.id))
                }
              >
                {t("移除", "Remove")}
              </button>
            </li>
          ))}
          {!plugins.length && (
            <li className="empty">{t("还没有插件", "No plugins yet")}</li>
          )}
        </ul>

        <div className="row wrap">
          <input
            type="text"
            placeholder={t("插件名称", "Plugin name")}
            value={pluginName}
            onChange={(event) => setPluginName(event.target.value)}
          />
          <input
            type="text"
            placeholder="https://example.com/plugin/"
            value={pluginUrl}
            onChange={(event) => setPluginUrl(event.target.value)}
          />
          <button
            type="button"
            disabled={!pluginUrl.trim()}
            onClick={() => {
              const url = pluginUrl.trim();
              addPlugin({
                id: uid(),
                nameZh: pluginName.trim() || url,
                nameEn: pluginName.trim() || url,
                kind: "url",
                enabled: true,
                url,
              });
              setPluginName("");
              setPluginUrl("");
            }}
          >
            {t("添加", "Add")}
          </button>
          <button type="button" onClick={() => importRef.current?.click()}>
            {t("导入本地文件", "Import file")}
          </button>
        </div>

        <input
          ref={importRef}
          type="file"
          accept=".html,.htm,.js,.json,text/html,text/javascript,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importFile(file);
            event.target.value = "";
          }}
        />
      </section>
    </div>
  );
}
