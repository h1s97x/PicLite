/**
 * 工作台：左侧队列 / 中间对比预览 / 右侧参数。
 *
 * 刻意保持"一个组件三栏"的极简形态。当视图需求变复杂时，
 * 应把三栏各自抽成独立组件，而不是继续往这里堆。
 */

import { useCallback, useRef, useState } from "react";
import { formatBytes, savedPercent, sizeChangeLabel } from "../core/format.ts";
import { BUILT_IN_PRESETS } from "../store/settings.ts";
import { createTranslator } from "./i18n.ts";
import type { LiteImgStore } from "./useLiteImg.ts";
import type { CompressionMode, OutputFormat } from "../types.ts";

const MODES: CompressionMode[] = ["lossless", "balanced", "small", "manual"];
const FORMATS: OutputFormat[] = ["keep", "image/jpeg", "image/png", "image/webp"];
const TARGET_PRESETS = [
  { value: 0, label: "关闭" },
  { value: 200, label: "200 KB" },
  { value: 100, label: "100 KB" },
  { value: 50, label: "50 KB" },
];

const MODE_LABELS: Record<CompressionMode, [string, string]> = {
  lossless: ["无损优先", "Lossless priority"],
  balanced: ["智能平衡", "Balanced"],
  small: ["更小体积", "Smaller"],
  manual: ["手动", "Manual"],
};

const FORMAT_LABELS: Record<OutputFormat, string> = {
  keep: "保持原格式",
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
};

export function Workbench({ store }: { store: LiteImgStore }) {
  const {
    settings,
    preferences,
    items,
    selected,
    setSelectedId,
    busy,
    totals,
    addFiles,
    removeItem,
    clearItems,
    compressSelected,
    compressAll,
    exportAll,
    updateSettings,
    applyPreset,
  } = store;
  const t = createTranslator(preferences.language);
  const [compare, setCompare] = useState(52);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      setDragging(false);
      void addFiles(Array.from(event.dataTransfer.files));
    },
    [addFiles],
  );

  const selectedResult = selected?.outputUrl ?? null;

  return (
    <div
      className={`workbench${dragging ? " dragging" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      {/* ---------- 队列 ---------- */}
      <section className="panel queue">
        <div className="panel-head">
          <h2>{t("队列", "Queue")}</h2>
          <span className="muted">
            {items.length} {t("张", "items")}
          </span>
        </div>

        <div className="row wrap">
          <button type="button" onClick={() => fileInputRef.current?.click()}>
            {t("导入图片", "Import images")}
          </button>
          <button type="button" onClick={() => folderInputRef.current?.click()}>
            {t("导入文件夹", "Import folder")}
          </button>
        </div>
        <div className="row wrap">
          <button type="button" disabled={busy || !items.length} onClick={() => void compressAll()}>
            {busy ? t("处理中…", "Working…") : t("全部压缩", "Compress all")}
          </button>
          <button
            type="button"
            disabled={busy || !selected}
            onClick={() => void compressSelected()}
          >
            {t("压缩当前", "Compress current")}
          </button>
        </div>
        <div className="row wrap">
          <button
            type="button"
            disabled={!totals.finished}
            onClick={() => void exportAll()}
          >
            {t("导出结果", "Export results")}
          </button>
          <button type="button" disabled={!items.length} onClick={clearItems}>
            {t("清空", "Clear")}
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            void addFiles(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          hidden
          // webkitdirectory 不在标准 React 属性中，只能以原生属性透传。
          {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
          onChange={(event) => {
            void addFiles(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />

        <ul className="queue-list">
          {items.map((item) => (
            <li
              key={item.id}
              className={item.id === selected?.id ? "selected" : ""}
              onClick={() => setSelectedId(item.id)}
            >
              <img src={item.sourceUrl} alt="" loading="lazy" />
              <div className="queue-meta">
                <span className="queue-name" title={item.name}>
                  {item.name}
                </span>
                <span className="muted">
                  {item.width}×{item.height} · {formatBytes(item.originalBytes)}
                </span>
                <span className={`status status-${item.status}`}>
                  {item.status === "ready" && t("待处理", "Ready")}
                  {item.status === "processing" && t("处理中", "Working")}
                  {item.status === "done" &&
                    (item.keptOriginal
                      ? t("保留原图", "Original kept")
                      : `${sizeChangeLabel(item.originalBytes, item.outputBytes)}`)}
                  {item.status === "error" && t("失败", "Failed")}
                </span>
                {item.error && <span className="error-text">{item.error}</span>}
              </div>
              <button
                type="button"
                className="ghost"
                title={t("移除", "Remove")}
                onClick={(event) => {
                  event.stopPropagation();
                  removeItem(item.id);
                }}
              >
                ×
              </button>
            </li>
          ))}
          {!items.length && (
            <li className="empty">
              {t(
                "把图片拖到这里，或点击「导入图片」。图片只在本机处理。",
                "Drop images here or click Import. Everything stays on this device.",
              )}
            </li>
          )}
        </ul>
      </section>

      {/* ---------- 预览 ---------- */}
      <section className="panel preview">
        <div className="panel-head">
          <h2>{t("对比预览", "Compare")}</h2>
          {selected?.strategy && <span className="muted">{selected.strategy}</span>}
        </div>

        {selected ? (
          <>
            <div className="compare">
              <img className="compare-base" src={selected.sourceUrl} alt={t("原图", "Original")} />
              {selectedResult && (
                <img
                  className="compare-top"
                  src={selectedResult}
                  alt={t("结果", "Result")}
                  style={{ clipPath: `inset(0 0 0 ${compare}%)` }}
                />
              )}
              {selectedResult && (
                <>
                  <div className="compare-handle" style={{ left: `${compare}%` }} />
                  <input
                    className="compare-range"
                    type="range"
                    min={0}
                    max={100}
                    value={compare}
                    aria-label={t("对比分割位置", "Compare split")}
                    onChange={(event) => setCompare(Number(event.target.value))}
                  />
                </>
              )}
            </div>

            <dl className="metrics">
              <div>
                <dt>{t("原图", "Original")}</dt>
                <dd>
                  {formatBytes(selected.originalBytes)} · {selected.width}×{selected.height}
                </dd>
              </div>
              <div>
                <dt>{t("结果", "Result")}</dt>
                <dd>
                  {selected.outputBytes != null
                    ? `${formatBytes(selected.outputBytes)} · ${selected.outputWidth}×${selected.outputHeight}`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>{t("节省", "Saved")}</dt>
                <dd>
                  {selected.outputBytes != null
                    ? `${savedPercent(selected.originalBytes, selected.outputBytes)}%`
                    : "—"}
                </dd>
              </div>
            </dl>
          </>
        ) : (
          <div className="empty-block">
            {t("还没有图片", "No image selected")}
          </div>
        )}
      </section>

      {/* ---------- 参数 ---------- */}
      <section className="panel params">
        <div className="panel-head">
          <h2>{t("参数", "Settings")}</h2>
        </div>

        <label className="field">
          <span>{t("预设", "Preset")}</span>
          <div className="row wrap">
            {BUILT_IN_PRESETS.map((preset) => (
              <button
                type="button"
                key={preset.id}
                className={settings.mode === preset.settings.mode ? "active" : ""}
                onClick={() => applyPreset(preset.settings)}
              >
                {preferences.language === "zh" ? preset.name : preset.id}
              </button>
            ))}
          </div>
        </label>

        <label className="field">
          <span>{t("压缩模式", "Mode")}</span>
          <select
            value={settings.mode}
            onChange={(event) =>
              updateSettings({ mode: event.target.value as CompressionMode })
            }
          >
            {MODES.map((mode) => (
              <option key={mode} value={mode}>
                {MODE_LABELS[mode][preferences.language === "zh" ? 0 : 1]}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>
            {t("画质 / 编码质量", "Quality")}
            <b>{Math.round(settings.quality)}%</b>
          </span>
          <input
            type="range"
            min={1}
            max={100}
            value={settings.quality}
            onChange={(event) => updateSettings({ quality: Number(event.target.value) })}
          />
        </label>

        <label className="field">
          <span>
            {t("等比例尺寸", "Scale")}
            <b>{Math.round(settings.scale)}%</b>
          </span>
          <input
            type="range"
            min={10}
            max={100}
            value={settings.scale}
            onChange={(event) => updateSettings({ scale: Number(event.target.value) })}
          />
        </label>

        <label className="field">
          <span>{t("目标文件大小", "Target size")}</span>
          <div className="row wrap">
            {TARGET_PRESETS.map((preset) => (
              <button
                type="button"
                key={preset.value}
                className={settings.targetSizeKb === preset.value ? "active" : ""}
                onClick={() => updateSettings({ targetSizeKb: preset.value })}
              >
                {preset.value === 0 ? t("关闭", "Off") : preset.label}
              </button>
            ))}
            <input
              className="number"
              type="number"
              min={0}
              max={100000}
              value={settings.targetSizeKb}
              onChange={(event) =>
                updateSettings({ targetSizeKb: Math.max(0, Number(event.target.value) || 0) })
              }
            />
          </div>
        </label>

        <label className="field">
          <span>{t("输出格式", "Format")}</span>
          <select
            value={settings.format}
            onChange={(event) =>
              updateSettings({ format: event.target.value as OutputFormat })
            }
          >
            {FORMATS.map((format) => (
              <option key={format} value={format}>
                {FORMAT_LABELS[format]}
              </option>
            ))}
          </select>
        </label>

        <label className="field inline">
          <input
            type="checkbox"
            checked={settings.resize}
            onChange={(event) => updateSettings({ resize: event.target.checked })}
          />
          <span>{t("限制最大宽高（只缩不放）", "Limit max size (never upscale)")}</span>
        </label>

        {settings.resize && (
          <div className="row">
            <input
              className="number"
              type="number"
              min={1}
              value={settings.width}
              onChange={(event) =>
                updateSettings({ width: Math.max(1, Number(event.target.value) || 1) })
              }
            />
            <span className="muted">×</span>
            <input
              className="number"
              type="number"
              min={1}
              value={settings.height}
              onChange={(event) =>
                updateSettings({ height: Math.max(1, Number(event.target.value) || 1) })
              }
            />
          </div>
        )}

        <label className="field inline">
          <input
            type="checkbox"
            checked={settings.lockRatio}
            onChange={(event) => updateSettings({ lockRatio: event.target.checked })}
          />
          <span>{t("锁定宽高比", "Lock aspect ratio")}</span>
        </label>

        <label className="field inline">
          <input
            type="checkbox"
            checked={settings.stripMetadata}
            onChange={(event) => updateSettings({ stripMetadata: event.target.checked })}
          />
          <span>{t("剥离元数据（保留方向）", "Strip metadata (keep orientation)")}</span>
        </label>

        <label className="field inline">
          <input
            type="checkbox"
            checked={settings.preventLarger}
            onChange={(event) => updateSettings({ preventLarger: event.target.checked })}
          />
          <span>{t("结果更大时保护原图", "Never enlarge the result")}</span>
        </label>

        <div className="field">
          <label className="inline">
            <input
              type="checkbox"
              checked={settings.watermark.enabled}
              onChange={(event) =>
                updateSettings({
                  watermark: { ...settings.watermark, enabled: event.target.checked },
                })
              }
            />
            <span>{t("水印", "Watermark")}</span>
          </label>

          {settings.watermark.enabled && (
            <div className="subfields">
              <select
                value={settings.watermark.kind}
                onChange={(event) =>
                  updateSettings({
                    watermark: {
                      ...settings.watermark,
                      kind: event.target.value as "text" | "image" | "blind",
                    },
                  })
                }
              >
                <option value="text">{t("文字", "Text")}</option>
                <option value="blind">{t("盲水印", "Blind")}</option>
              </select>
              <input
                type="text"
                value={settings.watermark.text}
                placeholder={t("水印内容", "Watermark text")}
                onChange={(event) =>
                  updateSettings({
                    watermark: { ...settings.watermark, text: event.target.value },
                  })
                }
              />
              <label className="field">
                <span>
                  {t("透明度", "Opacity")}
                  <b>{Math.round(settings.watermark.opacity)}%</b>
                </span>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={settings.watermark.opacity}
                  onChange={(event) =>
                    updateSettings({
                      watermark: {
                        ...settings.watermark,
                        opacity: Number(event.target.value),
                      },
                    })
                  }
                />
              </label>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
