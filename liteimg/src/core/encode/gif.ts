/**
 * 动态 GIF 重编码（WebCodecs ImageDecoder 逐帧解码 + gifenc 编码）。
 *
 * 纯浏览器路径无法产出动态 WebP，因此 GIF 保持 GIF —— 这是明确的
 * 能力边界，调用方会收到清晰错误而不是静默压成静态图。
 */

import { GIFEncoder, quantize } from "gifenc";
import { getTargetDimensions } from "../dimensions.ts";
import { applyBlindWatermark, applyWatermark, createWatermarkLayer } from "../watermark.ts";
import { stochasticDitherToPalette } from "./indexed-png.ts";
import type { CompressionSettings, EncodedImage, ImageItem } from "../../types.ts";

type DecodedGifFrame = {
  image: {
    duration?: number | null;
    close: () => void;
  };
};

type GifDecoder = {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount?: number } | null };
  decode: (options: { frameIndex: number }) => Promise<DecodedGifFrame>;
  close: () => void;
};

type GifDecoderConstructor = new (options: { data: ArrayBuffer; type: string }) => GifDecoder;

export async function animatedGifCompress(
  item: ImageItem,
  settings: CompressionSettings,
): Promise<EncodedImage> {
  const Decoder = (window as unknown as { ImageDecoder?: GifDecoderConstructor }).ImageDecoder;
  if (!Decoder) {
    throw new Error("动态 GIF 压缩需要支持 WebCodecs ImageDecoder 的浏览器（Chrome / Edge 94+）");
  }

  const { width, height } = getTargetDimensions(item, settings);
  const decoder = new Decoder({ data: await item.file.arrayBuffer(), type: "image/gif" });
  await decoder.tracks.ready;

  const frameCount = decoder.tracks.selectedTrack?.frameCount || 1;
  const encoder = GIFEncoder();

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: true, willReadFrequently: true });
  if (!context) {
    decoder.close();
    throw new Error("当前浏览器无法创建 GIF 画布");
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";

  // 指数曲线：低质量区间颜色数快速下降，高质量区间保持细腻。
  const colors = Math.max(2, Math.min(256, Math.round(2 + 254 * (settings.quality / 100) ** 1.45)));
  const watermarkLayer = await createWatermarkLayer(width, height, settings.watermark);

  try {
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
      const { image } = await decoder.decode({ frameIndex });
      context.clearRect(0, 0, width, height);
      context.drawImage(image as unknown as CanvasImageSource, 0, 0, width, height);
      applyWatermark(context, settings.watermark, watermarkLayer);
      applyBlindWatermark(context, width, height, settings.watermark);

      const rgba = context.getImageData(0, 0, width, height).data;
      const palette = quantize(rgba, colors, { format: "rgba4444", oneBitAlpha: true });
      const indexed = stochasticDitherToPalette(rgba, palette, width, height, settings.quality);
      const transparentIndex = palette.findIndex((color) => color[3] === 0);

      encoder.writeFrame(indexed, width, height, {
        palette,
        delay: Math.max(20, Math.round((image.duration || 100_000) / 1000)),
        repeat: 0,
        transparent: transparentIndex >= 0,
        transparentIndex: Math.max(0, transparentIndex),
      });
      image.close();
    }

    encoder.finish();
    return { blob: new Blob([new Uint8Array(encoder.bytes())], { type: "image/gif" }), width, height };
  } finally {
    decoder.close();
  }
}
