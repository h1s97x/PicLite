/**
 * 应用外壳：视图路由 + 全局偏好。
 *
 * 视图模型沿用"内置视图只是可停用的插件"这一思路：
 * 新增一个视图 = 在 plugin/registry.ts 的 BUILTIN_PLUGINS 加一条 + 这里加一个分支。
 */

import { useMemo, useState } from "react";
import { PluginRuntime } from "../plugin/PluginRuntime.tsx";
import { SettingsPanel } from "./SettingsPanel.tsx";
import { Workbench } from "./Workbench.tsx";
import { createTranslator } from "./i18n.ts";
import { useLiteImg } from "./useLiteImg.ts";

type View = "workspace" | "settings" | `plugin:${string}`;

export function App() {
  const store = useLiteImg();
  const [view, setView] = useState<View>("workspace");
  const { preferences, plugins, theme, notice, updatePreferences } = store;
  const t = createTranslator(preferences.language);

  // 插件被停用时自动回退到工作台，避免停留在空白视图。
  const resolvedView = useMemo<View>(() => {
    if (!view.startsWith("plugin:")) return view;
    const enabled = plugins.some((plugin) => `plugin:${plugin.id}` === view && plugin.enabled);
    return enabled ? view : "workspace";
  }, [plugins, view]);

  const activePlugin = resolvedView.startsWith("plugin:")
    ? plugins.find((plugin) => `plugin:${plugin.id}` === resolvedView)
    : undefined;

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <strong>LiteImg</strong>
          <small>{t("本地图片压缩工作台", "Local image compression workbench")}</small>
        </div>

        <nav className="app-nav">
          <button
            type="button"
            className={resolvedView === "workspace" ? "active" : ""}
            onClick={() => setView("workspace")}
          >
            {t("工作台", "Workbench")}
          </button>
          {plugins
            .filter((plugin) => plugin.enabled)
            .map((plugin) => (
              <button
                type="button"
                key={plugin.id}
                className={resolvedView === `plugin:${plugin.id}` ? "active" : ""}
                onClick={() => setView(`plugin:${plugin.id}`)}
              >
                {preferences.language === "zh" ? plugin.nameZh : plugin.nameEn}
              </button>
            ))}
          <button
            type="button"
            className={resolvedView === "settings" ? "active" : ""}
            onClick={() => setView("settings")}
          >
            {t("设置", "Settings")}
          </button>
        </nav>

        <div className="app-tools">
          <button
            type="button"
            title={t("切换主题", "Toggle theme")}
            onClick={() =>
              updatePreferences({ theme: theme === "dark" ? "light" : "dark" })
            }
          >
            {theme === "dark" ? "☾" : "☀"}
          </button>
          <button
            type="button"
            title={t("切换语言", "Toggle language")}
            onClick={() =>
              updatePreferences({ language: preferences.language === "zh" ? "en" : "zh" })
            }
          >
            {preferences.language === "zh" ? "中" : "EN"}
          </button>
        </div>
      </header>

      <main className="app-main">
        {resolvedView === "workspace" && <Workbench store={store} />}
        {resolvedView === "settings" && <SettingsPanel store={store} />}
        {activePlugin && (
          <PluginRuntime
            plugin={activePlugin}
            language={preferences.language}
            theme={theme}
          />
        )}
      </main>

      {notice && <div className="toast">{notice}</div>}
    </div>
  );
}
