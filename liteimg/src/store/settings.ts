/**
 * 设置持久化。
 *
 * 三条沿用自 PicLite 的约定，值得在新项目里继续遵守：
 * 1. 键名带版本号，结构变更时升版本并写迁移，不原地覆盖。
 * 2. 读取时对每个数值字段做钳制（clamp），损坏的存档不会让 UI 崩坏。
 * 3. 解析失败一律回退默认值，绝不抛出。
 */

import { cleanSuffix } from "../core/format.ts";
import type {
  AppPreferences,
  CompressionSettings,
  SavedPreset,
  WatermarkSettings,
} from "../types.ts";

export const STORAGE_KEYS = {
  /** 当前设置版本。 */
  settings: "liteimg.compressionSettings.v2",
  /** 上一代设置版本，仅用于迁移。 */
  settingsLegacy: "liteimg.compressionSettings.v1",
  presets: "liteimg.customPresets.v1",
  preferences: "liteimg.preferences.v1",
  plugins: "liteimg.workspacePlugins.v1",
} as const;

export const DEFAULT_WATERMARK: WatermarkSettings = {
  enabled: false,
  kind: "text",
  text: "LiteImg",
  imageDataUrl: "",
  imageName: "",
  imageScale: 18,
  blindStrength: 3,
  layout: "tile",
  fontFamily: "Microsoft YaHei",
  fontScale: 4.5,
  color: "#ffffff",
  opacity: 28,
  rotation: -28,
  density: 55,
  positionX: 82,
  positionY: 88,
  shadow: true,
  shadowBlur: 7,
  shadowColor: "#000000",
};

export const DEFAULT_SETTINGS: CompressionSettings = {
  mode: "lossless",
  quality: 92,
  scale: 100,
  targetSizeKb: 0,
  format: "keep",
  resize: false,
  width: 1920,
  height: 1080,
  lockRatio: true,
  stripMetadata: true,
  preventLarger: true,
  watermark: { ...DEFAULT_WATERMARK },
};

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: "system",
  language: "zh",
  exportSuffix: "-liteimg",
  renameTemplate: "{name}{suffix}",
};

export function presetSettings(
  mode: CompressionSettings["mode"],
  quality: number,
  scale = 100,
): CompressionSettings {
  return { ...DEFAULT_SETTINGS, mode, quality, scale, watermark: { ...DEFAULT_WATERMARK } };
}

/** 内置预设不可删除，用户在「设置 → 参数」中仍可另存自定义预设。 */
export const BUILT_IN_PRESETS: SavedPreset[] = [
  { id: "lossless", name: "无损优先", settings: presetSettings("lossless", 92) },
  { id: "balanced", name: "智能平衡", settings: presetSettings("balanced", 82) },
  { id: "small", name: "更小体积", settings: presetSettings("small", 45, 75) },
];

export function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

function pickOne<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** 逐字段钳制，把任意来源的存档规整为合法设置。 */
export function normalizeSettings(
  input?: Partial<CompressionSettings> | null,
): CompressionSettings {
  const source = input ?? {};
  const watermark = { ...DEFAULT_WATERMARK, ...(source.watermark ?? {}) };
  return {
    mode: pickOne(
      source.mode,
      ["lossless", "balanced", "small", "manual"] as const,
      DEFAULT_SETTINGS.mode,
    ),
    quality: clamp(source.quality, 1, 100, DEFAULT_SETTINGS.quality),
    scale: clamp(source.scale, 0.1, 100, DEFAULT_SETTINGS.scale),
    targetSizeKb: clamp(source.targetSizeKb, 0, 100_000, DEFAULT_SETTINGS.targetSizeKb),
    format: pickOne(
      source.format,
      ["keep", "image/jpeg", "image/png", "image/webp"] as const,
      DEFAULT_SETTINGS.format,
    ),
    resize: Boolean(source.resize ?? DEFAULT_SETTINGS.resize),
    width: clamp(source.width, 1, 20_000, DEFAULT_SETTINGS.width),
    height: clamp(source.height, 1, 20_000, DEFAULT_SETTINGS.height),
    lockRatio: Boolean(source.lockRatio ?? DEFAULT_SETTINGS.lockRatio),
    stripMetadata: Boolean(source.stripMetadata ?? DEFAULT_SETTINGS.stripMetadata),
    preventLarger: Boolean(source.preventLarger ?? DEFAULT_SETTINGS.preventLarger),
    watermark: {
      ...watermark,
      kind: pickOne(watermark.kind, ["text", "image", "blind"] as const, DEFAULT_WATERMARK.kind),
      layout: pickOne(watermark.layout, ["tile", "single"] as const, DEFAULT_WATERMARK.layout),
      imageScale: clamp(watermark.imageScale, 1, 100, DEFAULT_WATERMARK.imageScale),
      blindStrength: clamp(watermark.blindStrength, 1, 8, DEFAULT_WATERMARK.blindStrength),
      fontScale: clamp(watermark.fontScale, 0.5, 40, DEFAULT_WATERMARK.fontScale),
      opacity: clamp(watermark.opacity, 1, 100, DEFAULT_WATERMARK.opacity),
      rotation: clamp(watermark.rotation, -180, 180, DEFAULT_WATERMARK.rotation),
      density: clamp(watermark.density, 0, 100, DEFAULT_WATERMARK.density),
      positionX: clamp(watermark.positionX, 0, 100, DEFAULT_WATERMARK.positionX),
      positionY: clamp(watermark.positionY, 0, 100, DEFAULT_WATERMARK.positionY),
      shadowBlur: clamp(watermark.shadowBlur, 0, 40, DEFAULT_WATERMARK.shadowBlur),
      enabled: Boolean(watermark.enabled),
    },
  };
}

/**
 * v1 → v2 迁移：v1 用 `targetSizeMode` 枚举（"off" | "200" | "100" | "50" | "custom"），
 * v2 改为直接存 KB 数值。迁移后立刻写回 v2，避免每次启动重复换算。
 */
function migrateLegacySettings(legacy: Record<string, unknown>) {
  const mode = legacy.targetSizeMode;
  let targetSizeKb = 0;
  if (mode === "200") targetSizeKb = 200;
  else if (mode === "100") targetSizeKb = 100;
  else if (mode === "50") targetSizeKb = 50;
  else if (mode === "custom") targetSizeKb = Number(legacy.targetSizeKb) || 0;
  return normalizeSettings({ ...legacy, targetSizeKb } as Partial<CompressionSettings>);
}

export function loadStoredSettings(): CompressionSettings {
  if (typeof window === "undefined") return normalizeSettings();
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.settings);
    if (saved) return normalizeSettings(JSON.parse(saved) as Partial<CompressionSettings>);

    const legacy = window.localStorage.getItem(STORAGE_KEYS.settingsLegacy);
    // 注意：这里必须返回深拷贝。`{ ...DEFAULT_SETTINGS }` 会共享 watermark 对象，
    // 调用方一次赋值就会污染模块级常量，且只在首次启动时复现。
    if (!legacy) return normalizeSettings();

    const migrated = migrateLegacySettings(JSON.parse(legacy) as Record<string, unknown>);
    saveStoredSettings(migrated);
    return migrated;
  } catch {
    return normalizeSettings();
  }
}

export function saveStoredSettings(settings: CompressionSettings) {
  try {
    window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
  } catch {
    // 隐私模式或配额用尽时忽略：设置不落盘不应该影响压缩本身。
  }
}

/** 深拷贝设置，避免调用方持有并修改共享引用。 */
export function cloneSettings(settings: CompressionSettings): CompressionSettings {
  return { ...settings, watermark: { ...settings.watermark } };
}

export function loadStoredPresets(): SavedPreset[] {
  const builtIns = BUILT_IN_PRESETS.map((preset) => ({
    ...preset,
    settings: cloneSettings(preset.settings),
  }));
  if (typeof window === "undefined") return builtIns;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.presets);
    const custom = saved ? (JSON.parse(saved) as SavedPreset[]) : [];
    return [
      ...builtIns,
      ...custom
        .filter((preset) => preset?.custom && preset.settings)
        .map((preset) => ({ ...preset, settings: normalizeSettings(preset.settings) })),
    ];
  } catch {
    return builtIns;
  }
}

export function saveStoredPresets(presets: SavedPreset[]) {
  try {
    window.localStorage.setItem(
      STORAGE_KEYS.presets,
      JSON.stringify(presets.filter((preset) => preset.custom)),
    );
  } catch {
    // 同上：持久化失败不阻断主流程。
  }
}

export function loadStoredPreferences(): AppPreferences {
  if (typeof window === "undefined") return { ...DEFAULT_PREFERENCES };
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.preferences);
    const parsed = saved ? (JSON.parse(saved) as Partial<AppPreferences>) : {};
    return {
      theme: pickOne(parsed.theme, ["system", "light", "dark"] as const, DEFAULT_PREFERENCES.theme),
      language: pickOne(parsed.language, ["zh", "en"] as const, DEFAULT_PREFERENCES.language),
      exportSuffix: cleanSuffix(parsed.exportSuffix ?? DEFAULT_PREFERENCES.exportSuffix),
      renameTemplate: parsed.renameTemplate?.trim() || DEFAULT_PREFERENCES.renameTemplate,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function saveStoredPreferences(preferences: AppPreferences) {
  try {
    window.localStorage.setItem(STORAGE_KEYS.preferences, JSON.stringify(preferences));
  } catch {
    // 忽略
  }
}

/** system 解析为当前实际主题，供渲染与配色使用。 */
export function resolveTheme(theme: AppPreferences["theme"]): "light" | "dark" {
  if (theme !== "system") return theme;
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
