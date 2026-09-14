/**
 * 全项目共享的数据契约。
 *
 * Phase 1 刻意不定义 NativeBridge：浏览器编码路径不需要跨进程契约。
 * 当 Phase 2 引入桌面端时，只需新增 `bridge/types.ts` 并在运行时注入实现，
 * core/ 与 ui/ 均无需改动。
 */

export type CompressionMode = "lossless" | "balanced" | "small" | "manual";
export type OutputFormat = "keep" | "image/jpeg" | "image/png" | "image/webp";
export type WatermarkKind = "text" | "image" | "blind";
export type WatermarkLayout = "tile" | "single";
export type ThemeMode = "system" | "light" | "dark";
export type Language = "zh" | "en";
export type ItemStatus = "ready" | "processing" | "done" | "error";
export type ExportMode = "download" | "overwrite";

export type WatermarkSettings = {
  enabled: boolean;
  kind: WatermarkKind;
  text: string;
  imageDataUrl: string;
  imageName: string;
  imageScale: number;
  blindStrength: number;
  layout: WatermarkLayout;
  fontFamily: string;
  fontScale: number;
  color: string;
  opacity: number;
  rotation: number;
  density: number;
  positionX: number;
  positionY: number;
  shadow: boolean;
  shadowBlur: number;
  shadowColor: string;
};

export type CompressionSettings = {
  mode: CompressionMode;
  quality: number;
  scale: number;
  /** 0 表示关闭目标体积；否则按真实编码结果自适应搜索。 */
  targetSizeKb: number;
  format: OutputFormat;
  resize: boolean;
  width: number;
  height: number;
  lockRatio: boolean;
  stripMetadata: boolean;
  preventLarger: boolean;
  watermark: WatermarkSettings;
};

/** File System Access API 的最小可用子集，用于在同一位置覆写导出。 */
export type WritableFileHandleLike = {
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
};

export type ImageItem = {
  id: string;
  file: File;
  name: string;
  type: string;
  width: number;
  height: number;
  originalBytes: number;
  sourceUrl: string;
  outputUrl?: string;
  outputBlob?: Blob;
  outputBytes?: number;
  outputType?: string;
  outputWidth?: number;
  outputHeight?: number;
  status: ItemStatus;
  error?: string;
  keptOriginal?: boolean;
  sizeGuardQuality?: number;
  /** 人类可读的策略说明，直接展示在 UI 上。 */
  strategy?: string;
  fileHandle?: WritableFileHandleLike;
};

export type CompressionResult = {
  blob: Blob;
  width: number;
  height: number;
  keptOriginal?: boolean;
  sizeGuardQuality?: number;
  strategy?: string;
};

/** 编码器的统一返回：只描述"产出了什么"，不含任何业务判断。 */
export type EncodedImage = {
  blob: Blob;
  width: number;
  height: number;
};

export type AppPreferences = {
  theme: ThemeMode;
  language: Language;
  exportSuffix: string;
  renameTemplate: string;
};

export type SavedPreset = {
  id: string;
  name: string;
  settings: CompressionSettings;
  custom?: boolean;
};

/** outputName() 只需要这些字段，因此刻意不依赖完整 ImageItem。 */
export type NamingInput = {
  name: string;
  type: string;
  originalBytes: number;
  width: number;
  height: number;
  outputType?: string;
  outputBytes?: number;
  outputWidth?: number;
  outputHeight?: number;
};
