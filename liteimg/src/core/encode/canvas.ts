/**
 * Canvas 静态图编码器（JPEG / PNG / WebP）。
 *
 * 相对 PicLite 的改动：删除了全部原生桥分支。原先 WebP 在 WKWebView 下
 * 需要把像素交给 Rust 转码，纯浏览器版没有这个能力，因此改为依赖
 * isRequestedMimeType() 校验 —— 浏览器若把 WebP 回退成 PNG，直接报错。
 */

import { getTargetDimensions } from "../dimensions.ts";
import { optimizeLosslessly } from "../metadata.ts";
import { isRequestedMimeType } from "../policy.ts";
import { applyBlindWatermark, applyWatermark, createWatermarkLayer, hasWatermark } from "../watermark.ts";
import { encodeIndexedPng } from "./indexed-png.ts";
import type { CompressionSettings, EncodedImage, ImageItem } from "../../types.ts";

const CANVAS_ENCODABLE = ["image/jpeg", "image/png", "image/webp"];

export async function canvasCompress(
  item: ImageItem,
  settings: CompressionSettings,
): Promise<EncodedImage> {
  const bitmap = await createImageBitmap(item.file);
  const { width, height } = getTargetDimensions(item, settings);
  const sameSize = width === item.width && height === item.height;
  const plainLossless =
    settings.quality >= 100 && settings.format === "keep" && sameSize && !hasWatermark(settings.watermark);

  // 像素完全不需要改变时，只剥离元数据，避免一次无意义的重编码。
  if (plainLossless) {
    bitmap.close();
    const blob = settings.stripMetadata ? await optimizeLosslessly(item.file) : item.file;
    return { blob, width, height };
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: true });
  if (!context) throw new Error("当前浏览器无法创建图片画布");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";

  let outputType = settings.format === "keep" ? item.type : settings.format;
  if (!CANVAS_ENCODABLE.includes(outputType)) outputType = "image/png";

  // JPEG 无 alpha 通道，透明区域必须先垫白底，否则会变成黑块。
  if (outputType === "image/jpeg") {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const watermarkLayer = await createWatermarkLayer(width, height, settings.watermark);
  applyWatermark(context, settings.watermark, watermarkLayer);
  applyBlindWatermark(context, width, height, settings.watermark);

  const quality = Math.min(1, Math.max(0.01, settings.quality / 100));

  // Canvas 对 PNG 忽略 quality。100% 时保留真彩色无损输出；
  // 低于 100% 时改写索引色 PNG，让滑杆有真实且可预期的作用，同时保留 alpha。
  const result =
    outputType === "image/png" && settings.quality < 100
      ? await encodeIndexedPng(context, width, height, settings.quality)
      : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outputType, quality));

  if (!result) throw new Error("当前浏览器不支持所选输出格式");
  if (!isRequestedMimeType(result.type, outputType)) {
    throw new Error(
      `当前浏览器把 ${outputType} 回退成了 ${result.type || "未知格式"}，已阻止错误格式结果`,
    );
  }

  // 有些浏览器即使请求无损也会重新编码并变大；此时回退到只剥元数据的原图。
  if (plainLossless && result.size >= item.originalBytes) {
    const blob = settings.stripMetadata ? await optimizeLosslessly(item.file) : item.file;
    return { blob, width, height };
  }

  return { blob: result, width, height };
}
