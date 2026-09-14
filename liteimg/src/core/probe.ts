/**
 * 文件探测：判断是否支持的图片、是否为动态 WebP、读取真实像素尺寸。
 * 只依赖 Blob/File 与 Web API，不含业务判断。
 */

export const IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "jfif",
  "png",
  "webp",
  "gif",
  "avif",
  "tif",
  "tiff",
] as const;

export const SUPPORTED_IMAGE_PATH = /\.(?:jpe?g|jfif|png|webp|gif|avif|tiff?)$/i;

export function isSupportedImagePath(path: string) {
  return SUPPORTED_IMAGE_PATH.test(path.split(/[\\/]/).pop() || path);
}

export function isSupportedImageFile(file: File) {
  return SUPPORTED_IMAGE_PATH.test(file.name) || file.type.startsWith("image/");
}

/**
 * 解析 RIFF/WEBP 容器判断是否为动态 WebP。
 * VP8X 的 ANIM 标志位，或出现 ANIM/ANMF chunk 都视为动图。
 * 只读取文件头 64 KB，避免为大图付出完整读取成本。
 */
export async function isAnimatedWebPFile(file: Blob & { name?: string }) {
  const isWebp = file.type === "image/webp" || /\.webp$/i.test(file.name || "");
  if (!isWebp) return false;

  const bytes = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer());
  if (bytes.length < 21) return false;

  const ascii = (offset: number, length: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WEBP") return false;
  if (ascii(12, 4) === "VP8X" && (bytes[20] & 0x02) !== 0) return true;

  for (let offset = 12; offset + 8 <= bytes.length; ) {
    const chunk = ascii(offset, 4);
    if (chunk === "ANIM" || chunk === "ANMF") return true;
    const size =
      bytes[offset + 4] |
      (bytes[offset + 5] << 8) |
      (bytes[offset + 6] << 16) |
      (bytes[offset + 7] << 24);
    if (size < 0) return false;
    const next = offset + 8 + size + (size & 1);
    if (next <= offset || next > bytes.length) return false;
    offset = next;
  }
  return false;
}

/** 读取考虑了 EXIF 方向的真实尺寸，供队列展示与尺寸计算使用。 */
export async function readDimensions(file: Blob) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}
