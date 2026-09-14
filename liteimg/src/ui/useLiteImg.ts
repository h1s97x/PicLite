/**
 * 工作台状态与动作。
 *
 * 把状态从视图组件里抽出来，原因有三个：
 * 1. 视图只负责渲染，不负责数据流转。
 * 2. 批量压缩是"串行队列"而非 Promise.all —— 大图并发解码会直接把标签页吃爆。
 * 3. ObjectURL 统一登记回收，避免长时间使用后内存持续增长。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compressImage } from "../core/compress.ts";
import { cleanSuffix, outputName } from "../core/format.ts";
import { isSupportedImageFile, readDimensions } from "../core/probe.ts";
import { loadPlugins, savePlugins } from "../plugin/registry.ts";
import {
  cloneSettings,
  DEFAULT_PREFERENCES,
  loadStoredPreferences,
  loadStoredSettings,
  resolveTheme,
  saveStoredPreferences,
  saveStoredSettings,
  uid,
} from "../store/settings.ts";
import type { WorkspacePlugin } from "../plugin/types.ts";
import type { AppPreferences, CompressionSettings, ImageItem } from "../types.ts";

type ExportOutcome = { done: number; skipped: number };

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // 立即回收会让部分浏览器来不及开始下载，交给下一轮事件循环。
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useLiteImg() {
  const [settings, setSettings] = useState<CompressionSettings>(loadStoredSettings);
  const [preferences, setPreferences] = useState<AppPreferences>(loadStoredPreferences);
  const [plugins, setPlugins] = useState<WorkspacePlugin[]>(loadPlugins);
  const [items, setItems] = useState<ImageItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // 异步流程需要读取最新队列，state 在闭包里会过期。
  const itemsRef = useRef<ImageItem[]>([]);
  // 所有 createObjectURL 的产物都要登记，否则无法安全回收。
  const urlsRef = useRef<Set<string>>(new Set());
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  useEffect(() => saveStoredSettings(settings), [settings]);
  useEffect(() => saveStoredPreferences(preferences), [preferences]);
  useEffect(() => savePlugins(plugins), [plugins]);

  const theme = useMemo(() => resolveTheme(preferences.theme), [preferences.theme]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const notify = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 3200);
  }, []);

  const trackUrl = useCallback((url: string) => {
    urlsRef.current.add(url);
  }, []);

  const releaseUrls = useCallback((urls: Array<string | undefined>) => {
    for (const url of urls) {
      if (!url || !urlsRef.current.has(url)) continue;
      URL.revokeObjectURL(url);
      urlsRef.current.delete(url);
    }
  }, []);

  const addFiles = useCallback(
    async (files: File[]) => {
      const accepted = files.filter(isSupportedImageFile);
      if (!accepted.length) {
        notify("没有可导入的图片（支持 JPEG / PNG / WebP / GIF / AVIF / TIFF）");
        return;
      }

      const added: ImageItem[] = [];
      const rejected: string[] = [];

      for (const file of accepted) {
        try {
          const { width, height } = await readDimensions(file);
          const sourceUrl = URL.createObjectURL(file);
          trackUrl(sourceUrl);
          added.push({
            id: uid(),
            file,
            name: file.name,
            type: file.type,
            width,
            height,
            originalBytes: file.size,
            sourceUrl,
            status: "ready",
          });
        } catch {
          rejected.push(file.name);
        }
      }

      if (added.length) {
        setItems((current) => [...current, ...added]);
        setSelectedId((current) => current ?? added[0].id);
      }
      if (rejected.length) {
        notify(`${rejected.length} 个文件无法解码，已跳过：${rejected.slice(0, 3).join("、")}`);
      } else if (added.length) {
        notify(`已导入 ${added.length} 张图片`);
      }
    },
    [notify, trackUrl],
  );

  const removeItem = useCallback(
    (id: string) => {
      setItems((current) => {
        const target = current.find((item) => item.id === id);
        if (target) releaseUrls([target.sourceUrl, target.outputUrl]);
        const next = current.filter((item) => item.id !== id);
        setSelectedId((currentId) => (currentId === id ? next[0]?.id ?? null : currentId));
        return next;
      });
    },
    [releaseUrls],
  );

  const clearItems = useCallback(() => {
    setItems((current) => {
      current.forEach((item) => releaseUrls([item.sourceUrl, item.outputUrl]));
      return [];
    });
    setSelectedId(null);
  }, [releaseUrls]);

  const runOne = useCallback(
    async (item: ImageItem, currentSettings: CompressionSettings) => {
      const result = await compressImage(item, currentSettings);
      // 保留原图时复用同一个 ObjectURL，避免为同一份 Blob 建两个 URL。
      const outputUrl =
        result.blob === item.file ? item.sourceUrl : URL.createObjectURL(result.blob);
      if (outputUrl !== item.sourceUrl) trackUrl(outputUrl);
      return { result, outputUrl };
    },
    [trackUrl],
  );

  const compressSelected = useCallback(async () => {
    const target = itemsRef.current.find((item) => item.id === selectedId);
    if (!target || busy) return;
    setBusy(true);
    setItems((current) =>
      current.map((item) => (item.id === target.id ? { ...item, status: "processing" } : item)),
    );
    try {
      const { result, outputUrl } = await runOne(target, settings);
      setItems((current) =>
        current.map((item) => {
          if (item.id !== target.id) return item;
          if (item.outputUrl && item.outputUrl !== item.sourceUrl) releaseUrls([item.outputUrl]);
          return {
            ...item,
            status: "done",
            error: undefined,
            outputBlob: result.blob,
            outputUrl,
            outputBytes: result.blob.size,
            outputType: result.blob.type || item.type,
            outputWidth: result.width,
            outputHeight: result.height,
            keptOriginal: result.keptOriginal,
            sizeGuardQuality: result.sizeGuardQuality,
            strategy: result.strategy,
          };
        }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setItems((current) =>
        current.map((item) =>
          item.id === target.id ? { ...item, status: "error", error: message } : item,
        ),
      );
      notify(message);
    } finally {
      setBusy(false);
    }
  }, [busy, notify, releaseUrls, runOne, selectedId, settings]);

  const compressAll = useCallback(async () => {
    if (busy || !itemsRef.current.length) return;
    setBusy(true);
    // 串行执行：并发解码多张大图会瞬间拉高内存峰值，甚至让页面崩溃。
    for (const item of itemsRef.current) {
      setItems((current) =>
        current.map((candidate) =>
          candidate.id === item.id ? { ...candidate, status: "processing" } : candidate,
        ),
      );
      try {
        const { result, outputUrl } = await runOne(item, settings);
        setItems((current) =>
          current.map((candidate) => {
            if (candidate.id !== item.id) return candidate;
            if (candidate.outputUrl && candidate.outputUrl !== candidate.sourceUrl) {
              releaseUrls([candidate.outputUrl]);
            }
            return {
              ...candidate,
              status: "done",
              error: undefined,
              outputBlob: result.blob,
              outputUrl,
              outputBytes: result.blob.size,
              outputType: result.blob.type || candidate.type,
              outputWidth: result.width,
              outputHeight: result.height,
              keptOriginal: result.keptOriginal,
              sizeGuardQuality: result.sizeGuardQuality,
              strategy: result.strategy,
            };
          }),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setItems((current) =>
          current.map((candidate) =>
            candidate.id === item.id
              ? { ...candidate, status: "error", error: message }
              : candidate,
          ),
        );
      }
    }
    setBusy(false);
  }, [busy, releaseUrls, runOne, settings]);

  const exportAll = useCallback(async (): Promise<ExportOutcome> => {
    const ready = itemsRef.current.filter((item) => item.outputBlob);
    if (!ready.length) {
      notify("没有可导出的结果，请先压缩");
      return { done: 0, skipped: 0 };
    }

    const suffix = cleanSuffix(preferences.exportSuffix);
    let done = 0;
    let skipped = 0;

    for (const item of ready) {
      const name = outputName(
        {
          name: item.name,
          type: item.type,
          originalBytes: item.originalBytes,
          width: item.width,
          height: item.height,
          outputType: item.outputType,
          outputBytes: item.outputBytes,
          outputWidth: item.outputWidth,
          outputHeight: item.outputHeight,
        },
        suffix,
        preferences.renameTemplate,
      );

      if (item.outputBlob) {
        downloadBlob(item.outputBlob, name);
        done += 1;
      } else {
        skipped += 1;
      }
      // 逐个触发下载，间隔一拍让浏览器把多次下载并入同一个"保存"提示。
      await new Promise((resolve) => window.setTimeout(resolve, 120));
    }

    notify(`已导出 ${done} 个文件`);
    return { done, skipped };
  }, [notify, preferences.exportSuffix, preferences.renameTemplate]);

  const updateSettings = useCallback((patch: Partial<CompressionSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const updatePreferences = useCallback((patch: Partial<AppPreferences>) => {
    setPreferences((current) => ({ ...current, ...patch }));
  }, []);

  const applyPreset = useCallback((preset: CompressionSettings) => {
    setSettings(cloneSettings(preset));
  }, []);

  const resetPreferences = useCallback(() => {
    setPreferences({ ...DEFAULT_PREFERENCES });
  }, []);

  const selected = useMemo(
    () => items.find((item) => item.id === selectedId) || items[0] || null,
    [items, selectedId],
  );

  const totals = useMemo(() => {
    const original = items.reduce((sum, item) => sum + item.originalBytes, 0);
    const output = items.reduce((sum, item) => sum + (item.outputBytes ?? 0), 0);
    const finished = items.filter((item) => item.outputBytes != null).length;
    return { original, output, finished };
  }, [items]);

  return {
    settings,
    preferences,
    plugins,
    setPlugins,
    items,
    selected,
    selectedId,
    setSelectedId,
    busy,
    notice,
    notify,
    theme,
    totals,
    addFiles,
    removeItem,
    clearItems,
    compressSelected,
    compressAll,
    exportAll,
    updateSettings,
    updatePreferences,
    applyPreset,
    resetPreferences,
  };
}

export type LiteImgStore = ReturnType<typeof useLiteImg>;
