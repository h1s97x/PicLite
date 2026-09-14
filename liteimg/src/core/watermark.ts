/**
 * 可见水印与盲水印。
 *
 * 设计约束（沿用 PicLite 的取舍）：水印是**显式视觉输出**，不是优化手段。
 * 因此它只合成一次，调用方不会为了满足体积守卫而反复重编码水印图层。
 */

import type { WatermarkSettings } from "../types.ts";

/** 盲水印载荷前缀，用于校验归属。改成你自己的标识即可。 */
export const BLIND_WATERMARK_PREFIX = "LiteImg";

export function hasWatermark(watermark: WatermarkSettings) {
  if (!watermark.enabled) return false;
  if (watermark.kind === "image") return Boolean(watermark.imageDataUrl);
  return Boolean(watermark.text.trim());
}

export async function createWatermarkLayer(
  width: number,
  height: number,
  watermark: WatermarkSettings,
) {
  if (!hasWatermark(watermark) || watermark.kind === "blind") return null;

  const layer = document.createElement("canvas");
  layer.width = width;
  layer.height = height;
  const layerContext = layer.getContext("2d", { alpha: true });
  if (!layerContext) return null;

  let markWidth = 0;
  let markHeight = 0;
  let drawMark: (context: CanvasRenderingContext2D) => void;

  if (watermark.kind === "image") {
    const response = await fetch(watermark.imageDataUrl);
    const bitmap = await createImageBitmap(await response.blob());
    const maxSide = Math.max(12, (Math.min(width, height) * watermark.imageScale) / 100);
    const ratio = Math.min(maxSide / bitmap.width, maxSide / bitmap.height);
    markWidth = Math.max(1, bitmap.width * ratio);
    markHeight = Math.max(1, bitmap.height * ratio);
    drawMark = (context) =>
      context.drawImage(bitmap, -markWidth / 2, -markHeight / 2, markWidth, markHeight);
  } else {
    const text = watermark.text.trim();
    const fontSize = Math.max(8, (Math.min(width, height) * watermark.fontScale) / 100);
    layerContext.fillStyle = watermark.color;
    layerContext.font = `${fontSize}px "${watermark.fontFamily.replaceAll('"', "")}", sans-serif`;
    layerContext.textAlign = "center";
    layerContext.textBaseline = "middle";
    if (watermark.shadow) {
      layerContext.shadowColor = watermark.shadowColor;
      layerContext.shadowBlur = watermark.shadowBlur;
      layerContext.shadowOffsetX = Math.max(1, watermark.shadowBlur * 0.2);
      layerContext.shadowOffsetY = Math.max(1, watermark.shadowBlur * 0.2);
    }
    markWidth = Math.max(fontSize * 2, layerContext.measureText(text).width);
    markHeight = fontSize;
    drawMark = (context) => context.fillText(text, 0, 0);
  }

  const angle = (watermark.rotation * Math.PI) / 180;

  if (watermark.layout === "single") {
    layerContext.translate((width * watermark.positionX) / 100, (height * watermark.positionY) / 100);
    layerContext.rotate(angle);
    drawMark(layerContext);
    return layer;
  }

  const diagonal = Math.hypot(width, height);
  const density = Math.min(1, Math.max(0, watermark.density / 100));
  // 非线性曲线让低密度区间真正稀疏：0% 时普通照片上只落一两个标记，
  // 100% 时依然足够密。线性映射会让 0% 就已经铺满。
  const sparse = (1 - density) ** 2;
  const stepX = markWidth + markHeight * (1.05 + sparse * 18);
  const stepY = markHeight * (1.45 + sparse * 14);

  layerContext.translate(width / 2, height / 2);
  layerContext.rotate(angle);

  let row = 0;
  for (let y = -diagonal; y <= diagonal; y += stepY) {
    const offset = row % 2 ? stepX / 2 : 0;
    for (let x = -diagonal - offset; x <= diagonal; x += stepX) {
      layerContext.save();
      layerContext.translate(x + offset, y);
      drawMark(layerContext);
      layerContext.restore();
    }
    row += 1;
  }

  return layer;
}

/** 一次性整体叠加，让透明度同时作用于字形与阴影。 */
export function applyWatermark(
  context: CanvasRenderingContext2D,
  watermark: WatermarkSettings,
  layer: HTMLCanvasElement | null,
) {
  if (!layer) return;
  context.save();
  context.globalAlpha = Math.min(1, Math.max(0.01, watermark.opacity / 100));
  context.drawImage(layer, 0, 0);
  context.restore();
}

/**
 * 盲水印：按 8x8 块在蓝/红通道做极轻微调制，肉眼不可见但可程序化校验。
 * 只在 RGB 上做加减，绝不触碰 alpha，因此不会破坏透明图。
 */
export function applyBlindWatermark(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  watermark: WatermarkSettings,
) {
  if (!watermark.enabled || watermark.kind !== "blind" || !watermark.text.trim()) return;

  const payload = new TextEncoder().encode(
    `${BLIND_WATERMARK_PREFIX}:${watermark.text.trim()}`,
  );
  const bits = Array.from(payload).flatMap((byte) =>
    Array.from({ length: 8 }, (_, bit) => (byte >> (7 - bit)) & 1),
  );
  if (!bits.length) return;

  const image = context.getImageData(0, 0, width, height);
  const strength = Math.max(1, Math.min(8, Math.round(watermark.blindStrength)));
  const block = 8;
  const blocksAcross = Math.ceil(width / block);
  const samples = [
    [1, 1, 1],
    [2, 1, -1],
    [5, 5, 1],
    [6, 5, -1],
  ] as const;

  for (let y = 0; y < height; y += block) {
    for (let x = 0; x < width; x += block) {
      const bit = bits[((y / block) * blocksAcross + x / block) % bits.length] ? 1 : -1;
      for (const [dx, dy, carrier] of samples) {
        const px = x + dx;
        const py = y + dy;
        if (px >= width || py >= height) continue;
        const offset = (py * width + px) * 4;
        const delta = bit * carrier * strength;
        image.data[offset] = Math.max(0, Math.min(255, image.data[offset] + delta));
        image.data[offset + 1] = Math.max(0, Math.min(255, image.data[offset + 1] + delta));
        image.data[offset + 2] = Math.max(0, Math.min(255, image.data[offset + 2] + delta));
      }
    }
  }

  context.putImageData(image, 0, 0);
}
