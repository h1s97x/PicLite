import test from "node:test";
import assert from "node:assert/strict";

const values = new Map();
globalThis.localStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, value),
  removeItem: (key) => values.delete(key),
};
globalThis.window = {
  localStorage: globalThis.localStorage,
  matchMedia: () => ({ matches: false }),
};

const {
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  loadStoredPreferences,
  loadStoredSettings,
  normalizeSettings,
  saveStoredSettings,
} = await import("../src/store/settings.ts");

test("首次启动返回完整默认值，且不与模块常量共享引用", () => {
  values.clear();
  const settings = loadStoredSettings();
  assert.equal(settings.mode, DEFAULT_SETTINGS.mode);

  // 返回的 watermark 必须是独立对象。若这里用浅拷贝，
  // 调用方一次赋值就会污染默认值，而且只在首次启动时复现。
  settings.watermark.text = "changed";
  assert.equal(DEFAULT_SETTINGS.watermark.text, "LiteImg");
  assert.equal(loadStoredSettings().watermark.text, "LiteImg");
});

test("字段钳制：越界与非法枚举回退到安全值", () => {
  const normalized = normalizeSettings({
    quality: 9999,
    scale: -5,
    targetSizeKb: -100,
    width: 0,
    format: "image/bmp",
    mode: "ultra",
    watermark: { opacity: 500, rotation: -900, blindStrength: 99 },
  });
  assert.equal(normalized.quality, 100);
  assert.equal(normalized.scale, 0.1);
  assert.equal(normalized.targetSizeKb, 0);
  assert.equal(normalized.width, 1);
  assert.equal(normalized.format, "keep");
  assert.equal(normalized.mode, "lossless");
  assert.equal(normalized.watermark.opacity, 100);
  assert.equal(normalized.watermark.rotation, -180);
  assert.equal(normalized.watermark.blindStrength, 8);
});

test("v1 的 targetSizeMode 迁移为 v2 的 targetSizeKb 并写回", () => {
  values.clear();
  values.set(
    STORAGE_KEYS.settingsLegacy,
    JSON.stringify({ targetSizeMode: "100", quality: 80 }),
  );

  const migrated = loadStoredSettings();
  assert.equal(migrated.targetSizeKb, 100);
  assert.equal(migrated.quality, 80);

  // 迁移后立刻落到 v2，避免每次启动重复换算。
  const persisted = JSON.parse(values.get(STORAGE_KEYS.settings));
  assert.equal(persisted.targetSizeKb, 100);
});

test("v1 的 custom 模式读取显式数值，无效模式回退为不限制", () => {
  values.clear();
  values.set(
    STORAGE_KEYS.settingsLegacy,
    JSON.stringify({ targetSizeMode: "custom", targetSizeKb: 320 }),
  );
  assert.equal(loadStoredSettings().targetSizeKb, 320);

  values.clear();
  values.set(STORAGE_KEYS.settingsLegacy, JSON.stringify({ targetSizeMode: "nonsense" }));
  assert.equal(loadStoredSettings().targetSizeKb, 0);
});

test("损坏的存档不会抛错，直接回退默认值", () => {
  values.clear();
  values.set(STORAGE_KEYS.settings, "{ not json");
  assert.equal(loadStoredSettings().mode, DEFAULT_SETTINGS.mode);
});

test("偏好读取会补齐非法语言与主题", () => {
  values.clear();
  values.set(
    STORAGE_KEYS.preferences,
    JSON.stringify({ theme: "neon", language: "fr", exportSuffix: "" }),
  );
  const preferences = loadStoredPreferences();
  assert.equal(preferences.theme, "system");
  assert.equal(preferences.language, "zh");
  assert.equal(preferences.exportSuffix, "-liteimg");
});

test("保存后可原样读回", () => {
  values.clear();
  saveStoredSettings({ ...DEFAULT_SETTINGS, quality: 77, targetSizeKb: 200 });
  const settings = loadStoredSettings();
  assert.equal(settings.quality, 77);
  assert.equal(settings.targetSizeKb, 200);
});
