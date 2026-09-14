/**
 * 压缩管线入口。
 *
 * 执行顺序：
 *   compressImage        → 目标体积自适应搜索（可选）
 *   compressImageBase    → 智能择优 / 体积守卫
 *   encode/*             → 真实编码
 *
 * 两条贯穿始终的硬规则：
 * 1. 所有体积判断都基于真实编码结果，不做字节预测。
 * 2. 用户显式指定的格式/尺寸/水印是硬约束，绝不为"变小"而静默还原。
 */

import { canvasCompress } from "./encode/canvas.ts";
import { animatedGifCompress } from "./encode/gif.ts";
import { formatBytes, formatForLabel, formatScale } from "./format.ts";
import { isSmartCompressionWorthwhile, minimumSmartSavingsBytes, smartCandidateOutputFormats } from "./policy.ts";
import { isAnimatedWebPFile } from "./probe.ts";
import { hasWatermark } from "./watermark.ts";
import type { CompressionMode, CompressionResult, CompressionSettings, ImageItem, OutputFormat } from "../types.ts";

/** 目标体积搜索的最大轮数，防止批处理时耗时不可控。 */
export const MAX_TARGET_PASSES = 9;

/**
 * 智能模式的质量上限。
 *
 * lossless 在这里是"高保真优先"而非"像素级无损"：严格无损重编码通常省下 0 字节，
 * 作为默认选项没有实际价值。真正需要像素级无损时走 quality = 100 + keep 的快路径。
 */
function smartQualityCeiling(mode: CompressionMode, quality: number) {
  if (mode === "lossless") return Math.min(quality, 92);
  if (mode === "balanced") return Math.min(quality, 82);
  return Math.min(quality, 48);
}

/**
 * 生成候选设置。
 *
 * 只在"智能模式 + 保留原格式 + 非 GIF + 无水印"时扩展候选：
 * 显式格式是硬约束，水印会改变像素所以不能靠候选掩盖。
 */
export function smartCandidates(
  item: Pick<ImageItem, "type">,
  settings: CompressionSettings,
): CompressionSettings[] {
  if (
    settings.mode === "manual" ||
    settings.format !== "keep" ||
    item.type === "image/gif" ||
    hasWatermark(settings.watermark)
  ) {
    return [settings];
  }

  const quality = smartQualityCeiling(settings.mode, settings.quality);
  return smartCandidateOutputFormats<OutputFormat>(settings.format).map((format) => ({
    ...settings,
    quality,
    format,
  }));
}

export function strategyLabel(settings: CompressionSettings) {
  return `${formatForLabel(settings.format)} · ${Math.round(settings.quality)}% · ${formatScale(settings.scale)} 尺寸`;
}

export async function compressImageBase(
  item: ImageItem,
  settings: CompressionSettings,
): Promise<CompressionResult> {
  // 纯浏览器无法编码动态 WebP。明确报错，而不是把动画压成静态图。
  if (await isAnimatedWebPFile(item.file)) {
    throw new Error("动态 WebP 需要原生编码能力；当前版本不会把动画压成静态图。");
  }
  if (item.type === "image/gif" && settings.format === "image/webp") {
    throw new Error("GIF 转动态 WebP 需要原生编码能力；当前版本会保留 GIF 动画。");
  }

  const encodeCandidate = (candidate: CompressionSettings) =>
    item.type === "image/gif" && candidate.format === "keep"
      ? animatedGifCompress(item, candidate)
      : canvasCompress(item, candidate);

  const candidates = smartCandidates(item, settings);

  // 多候选：全部真实编码后取最小者，再判断是否值得改变像素。
  if (candidates.length > 1) {
    let best: (CompressionResult & { settings: CompressionSettings }) | null = null;
    for (const candidateSettings of candidates) {
      const result = await encodeCandidate(candidateSettings);
      if (!best || result.blob.size < best.blob.size) {
        best = { ...result, settings: candidateSettings };
      }
    }
    if (!best) throw new Error("未生成可用的智能优化结果");

    const smartMode = settings.mode === "small" ? "small" : "balanced";
    if (!isSmartCompressionWorthwhile(item.originalBytes, best.blob.size, smartMode)) {
      const minimum = minimumSmartSavingsBytes(item.originalBytes, smartMode);
      return {
        blob: item.file,
        width: item.width,
        height: item.height,
        keptOriginal: true,
        strategy:
          best.blob.size >= item.originalBytes
            ? "所有高质量候选都更大"
            : `候选仅节省 ${formatBytes(item.originalBytes - best.blob.size)}，低于 ${formatBytes(minimum)} 的保真门槛`,
      };
    }

    return {
      blob: best.blob,
      width: best.width,
      height: best.height,
      strategy: strategyLabel(best.settings),
    };
  }

  const candidate = await encodeCandidate(settings);
  const hasVisualTransform =
    candidate.width !== item.width ||
    candidate.height !== item.height ||
    settings.format !== "keep";

  // 水印是显式视觉输出：已经付出一次合成成本，不再跑体积守卫阶梯。
  if (hasWatermark(settings.watermark)) return candidate;

  if (settings.preventLarger && candidate.blob.size >= item.originalBytes) {
    const mayReduceQuality = settings.mode !== "lossless" && settings.quality < 100;

    if (hasVisualTransform && mayReduceQuality) {
      let smallest = { ...candidate, quality: settings.quality };
      const qualitySteps = Array.from(
        new Set(
          [
            settings.quality - 4,
            settings.quality - 8,
            settings.quality - 14,
            settings.quality - 22,
            settings.quality - 32,
            settings.quality - 44,
            settings.quality - 58,
            settings.quality - 72,
            1,
          ].map((value) => Math.max(1, Math.round(value))),
        ),
      ).filter((value) => value < settings.quality);

      for (const quality of qualitySteps) {
        const guarded = await encodeCandidate({ ...settings, quality });
        if (guarded.blob.size < smallest.blob.size) smallest = { ...guarded, quality };
        if (guarded.blob.size < item.originalBytes) {
          return { ...guarded, sizeGuardQuality: quality };
        }
      }

      // 用户要求的缩放/换格式是硬约束。返回最小的合法变换结果，
      // 而不是偷偷还原尺寸或格式，让控件看起来"卡住不动"。
      return {
        blob: smallest.blob,
        width: smallest.width,
        height: smallest.height,
        sizeGuardQuality: smallest.quality,
      };
    }

    // 无损缩放/换格式本来就可能更大 —— 绝不通过偷偷降质量来满足体积守卫。
    if (hasVisualTransform) return candidate;

    return { blob: item.file, width: item.width, height: item.height, keptOriginal: true };
  }

  return candidate;
}

/**
 * 目标体积压缩：先花质量，再降尺寸并回调质量，每轮都用真实编码器测量。
 *
 * 相比"固定候选阶梯"，有界搜索在批量场景下耗时可控，且始终保留历史最优。
 */
export async function compressImage(
  item: ImageItem,
  settings: CompressionSettings,
): Promise<CompressionResult> {
  const targetSizeKb = Math.max(0, Math.round(settings.targetSizeKb || 0));
  if (!targetSizeKb) return compressImageBase(item, settings);

  // 十进制 KB + 2% 安全余量：不少平台会拒绝正好等于文档上限的文件。
  const targetBytes = Math.max(1000, Math.floor(targetSizeKb * 1000 * 0.98));
  const hasExplicitTransform =
    settings.format !== "keep" ||
    settings.scale < 100 ||
    settings.resize ||
    hasWatermark(settings.watermark);

  if (item.originalBytes <= targetBytes && !hasExplicitTransform) {
    return {
      blob: item.file,
      width: item.width,
      height: item.height,
      keptOriginal: true,
      strategy: `原图已低于 ${targetSizeKb} KB`,
    };
  }

  let quality = Math.max(1, Math.min(88, Math.round(settings.quality)));
  let scale = Math.max(0.1, Math.min(100, settings.scale));
  let best: (CompressionResult & { quality: number; scale: number }) | null = null;

  for (let pass = 0; pass < MAX_TARGET_PASSES; pass += 1) {
    // 每轮必须清掉目标体积并强制 manual，否则会递归回 compressImage。
    const attempt: CompressionSettings = {
      ...settings,
      targetSizeKb: 0,
      mode: "manual",
      quality,
      scale,
      preventLarger: false,
    };

    const result = await compressImageBase(item, attempt);
    if (!best || result.blob.size < best.blob.size) best = { ...result, quality, scale };

    if (result.blob.size <= targetBytes) {
      return { ...result, strategy: `≤ ${targetSizeKb} KB · ${quality}% · ${formatScale(scale)} 尺寸` };
    }

    const ratio = targetBytes / Math.max(1, result.blob.size);
    if (pass < 3 && quality > 38) {
      // 前几轮只花质量，避免过早牺牲分辨率。
      const adaptive = Math.max(38, Math.floor(quality * Math.max(0.58, Math.min(0.86, ratio * 1.15))));
      quality = adaptive < quality ? adaptive : Math.max(38, quality - 8);
    } else {
      // 质量已经很低时改为降像素，同时把质量回调到合理区间。
      const reduction = Math.max(0.42, Math.min(0.86, Math.sqrt(ratio) * 0.96));
      const nextScale = Math.max(0.1, Math.round(scale * reduction * 10) / 10);
      scale = nextScale < scale ? nextScale : Math.max(0.1, Math.round((scale - 0.1) * 10) / 10);
      quality = Math.min(70, Math.max(46, quality + 14));
    }
  }

  if (!best) throw new Error("未生成可用的目标体积结果");
  return {
    blob: best.blob,
    width: best.width,
    height: best.height,
    strategy: `最接近 ${targetSizeKb} KB · ${best.quality}% · ${formatScale(best.scale)} 尺寸`,
  };
}
