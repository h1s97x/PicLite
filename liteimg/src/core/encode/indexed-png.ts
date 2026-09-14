/**
 * 手写索引色 PNG 编码器。
 *
 * 为什么要自己写：Canvas 对 PNG 完全忽略 quality 参数，导致"质量"滑杆
 * 在 PNG 输出时形同虚设。这里量化成索引色后自行拼 PNG，让质感控制真正生效，
 * 同时保留 alpha 通道。
 */

import { applyPalette, quantize } from "gifenc";

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < table.length; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

/** 调色板大小 64–256 非线性映射：低质量区间降色更快。 */
export function pngPaletteSize(quality: number) {
  const normalized = Math.min(0.99, Math.max(0.01, quality / 100));
  return Math.max(64, Math.min(256, Math.round(64 + 192 * normalized ** 1.35)));
}

/**
 * 基于坐标哈希的确定性三角抖动。
 *
 * 相比 Floyd–Steinberg：无需逐行串行扫描，可并行/向量化，也不会产生
 * 沿扫描方向的"拖影"条纹。强度与质量成反比。
 */
export function stochasticDitherToPalette(
  rgba: Uint8ClampedArray,
  palette: number[][],
  width: number,
  height: number,
  quality: number,
) {
  const dithered = new Uint8ClampedArray(rgba);
  const strength = Math.max(2, Math.min(12, Math.ceil((100 - Math.max(1, Math.min(99, quality))) / 6)));

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixelOffset = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        let hash =
          (Math.imul(x & 63, 374761393) +
            Math.imul(y & 63, 668265263) +
            Math.imul(channel, -2048144777)) >>> 0;
        hash = Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 0;
        hash ^= hash >>> 16;
        const triangular = (hash & 255) - ((hash >>> 8) & 255);
        dithered[pixelOffset + channel] = Math.max(
          0,
          Math.min(255, rgba[pixelOffset + channel] + (triangular * strength) / 255),
        );
      }
    }
  }

  return applyPalette(dithered, palette, "rgba4444");
}

export function pngChunk(type: string, data: Uint8Array) {
  const typeBytes = new TextEncoder().encode(type);
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);

  let crc = 0xffffffff;
  for (let index = 4; index < 8 + data.length; index += 1) {
    crc = PNG_CRC_TABLE[(crc ^ chunk[index]) & 0xff] ^ (crc >>> 8);
  }
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return chunk;
}

export async function encodeIndexedPng(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  quality: number,
) {
  // 没有压缩流时退化为真彩色 PNG，而不是产出损坏文件。
  if (typeof CompressionStream === "undefined") {
    return new Promise<Blob | null>((resolve) => context.canvas.toBlob(resolve, "image/png"));
  }

  const rgba = context.getImageData(0, 0, width, height).data;
  const palette = quantize(rgba, pngPaletteSize(quality), {
    format: "rgba4444",
    oneBitAlpha: false,
  });
  const indexed = stochasticDitherToPalette(rgba, palette, width, height, quality);

  // 每行前置一个 filter 字节（0 = None）。
  const scanlines = new Uint8Array((width + 1) * height);
  for (let row = 0; row < height; row += 1) {
    scanlines.set(indexed.subarray(row * width, (row + 1) * width), row * (width + 1) + 1);
  }

  const compressed = new Uint8Array(
    await new Response(
      new Blob([scanlines.buffer]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer(),
  );

  const header = new Uint8Array(13);
  const headerView = new DataView(header.buffer);
  headerView.setUint32(0, width);
  headerView.setUint32(4, height);
  // 位深 8、颜色类型 3（索引色）、压缩 0、滤镜 0、隔行 0
  header.set([8, 3, 0, 0, 0], 8);

  const paletteRgb = new Uint8Array(palette.length * 3);
  const paletteAlpha = new Uint8Array(palette.length);
  palette.forEach((color, index) => {
    paletteRgb.set(color.slice(0, 3), index * 3);
    paletteAlpha[index] = color[3] ?? 255;
  });

  // 尾部全不透明可省略，减小文件体积。
  let alphaLength = paletteAlpha.length;
  while (alphaLength > 0 && paletteAlpha[alphaLength - 1] === 255) alphaLength -= 1;

  const chunks = [PNG_SIGNATURE, pngChunk("IHDR", header), pngChunk("PLTE", paletteRgb)];
  if (alphaLength > 0) chunks.push(pngChunk("tRNS", paletteAlpha.subarray(0, alphaLength)));
  chunks.push(pngChunk("IDAT", compressed), pngChunk("IEND", new Uint8Array()));

  return new Blob(chunks.map((chunk) => chunk.buffer as ArrayBuffer), { type: "image/png" });
}
