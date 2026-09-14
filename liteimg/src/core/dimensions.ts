import type { CompressionSettings } from "../types.ts";

export type Dimensions = { width: number; height: number };

/**
 * 计算目标尺寸：先按 resize 限幅（只缩不放），再乘 scale。
 *
 * 不放大是一条硬约束 —— 用户把小图拖进来时不应该被"优化"成模糊的放大图。
 */
export function getTargetDimensions(
  source: Dimensions,
  settings: CompressionSettings,
): Dimensions {
  let ratio = Math.min(1, Math.max(0.001, settings.scale / 100));

  if (settings.resize && settings.lockRatio) {
    const maxWidth = Math.max(1, settings.width || source.width);
    const maxHeight = Math.max(1, settings.height || source.height);
    ratio = Math.min(ratio, maxWidth / source.width, maxHeight / source.height);
  }

  if (settings.resize && !settings.lockRatio) {
    return {
      width: Math.max(1, Math.round(Math.min(source.width * ratio, settings.width || source.width))),
      height: Math.max(1, Math.round(Math.min(source.height * ratio, settings.height || source.height))),
    };
  }

  return {
    width: Math.max(1, Math.round(source.width * ratio)),
    height: Math.max(1, Math.round(source.height * ratio)),
  };
}
