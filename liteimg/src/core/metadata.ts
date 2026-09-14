/**
 * 无损元数据剥离。
 *
 * 不重新编码像素，只按容器结构丢弃非关键块/段，因此不会引入任何画质损失。
 * 关键细节：JPEG 的 EXIF 段里带有方向信息，剥离前必须先读出来，
 * 再用一个最小方向段写回，否则图片会在其他软件里"躺倒"。
 */

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const REMOVABLE_PNG_CHUNKS = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

const JPEG_SOI = 0xff;
const JPEG_MARKER_APP1 = 0xe1;
const JPEG_MARKER_COM = 0xfe;
const JPEG_MARKER_APP13 = 0xed;
const JPEG_MARKER_SOS = 0xda;
const JPEG_MARKER_EOI = 0xd9;

function toBlob(parts: Uint8Array[], type: string) {
  return new Blob(
    parts.map(
      (part) => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) as ArrayBuffer,
    ),
    { type },
  );
}

export async function stripPngMetadata(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 12 || !PNG_SIGNATURE.every((value, index) => bytes[index] === value)) {
    return file;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Uint8Array[] = [bytes.slice(0, 8)];
  let offset = 8;

  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const end = offset + 12 + length;
    if (end > bytes.length) return file;
    const type = String.fromCharCode(...bytes.slice(offset + 4, offset + 8));
    if (!REMOVABLE_PNG_CHUNKS.has(type)) chunks.push(bytes.slice(offset, end));
    offset = end;
    if (type === "IEND") break;
  }

  return toBlob(chunks, "image/png");
}

export async function stripJpegMetadata(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 4 || bytes[0] !== JPEG_SOI || bytes[1] !== 0xd8) return file;

  const segments: Uint8Array[] = [bytes.slice(0, 2)];
  let offset = 2;

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== JPEG_SOI) return file;
    const marker = bytes[offset + 1];

    if (marker === JPEG_MARKER_SOS) {
      segments.push(bytes.slice(offset));
      break;
    }
    if (marker === JPEG_MARKER_EOI) {
      segments.push(bytes.slice(offset, offset + 2));
      break;
    }

    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    const end = offset + 2 + length;
    if (length < 2 || end > bytes.length) return file;

    const removable =
      marker === JPEG_MARKER_COM || marker === JPEG_MARKER_APP1 || marker === JPEG_MARKER_APP13;
    if (!removable) {
      segments.push(bytes.slice(offset, end));
    } else if (marker === JPEG_MARKER_APP1) {
      const orientation = readExifOrientation(bytes, offset, end);
      if (orientation > 1) segments.push(minimalOrientationSegment(orientation));
    }

    offset = end;
  }

  return toBlob(segments, "image/jpeg");
}

export function readExifOrientation(bytes: Uint8Array, offset: number, end: number) {
  const payload = offset + 4;
  if (
    payload + 14 > end ||
    String.fromCharCode(...bytes.slice(payload, payload + 6)) !== "Exif\0\0"
  ) {
    return 1;
  }

  const tiff = payload + 6;
  const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
  if (!little && !(bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d)) return 1;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ifd = tiff + view.getUint32(tiff + 4, little);
  if (ifd + 2 > end) return 1;

  const count = view.getUint16(ifd, little);
  for (let index = 0; index < count; index += 1) {
    const entry = ifd + 2 + index * 12;
    if (entry + 12 > end) break;
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
  }
  return 1;
}

/** 构造仅包含方向标签的最小 APP1 段（36 字节），替代被剥离的完整 EXIF。 */
export function minimalOrientationSegment(orientation: number) {
  const segment = new Uint8Array(36);
  segment.set([0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 0);
  const view = new DataView(segment.buffer);
  const tiff = 10;
  view.setUint16(tiff, 0x4d4d, false);
  view.setUint16(tiff + 2, 42, false);
  view.setUint32(tiff + 4, 8, false);
  view.setUint16(tiff + 8, 1, false);
  view.setUint16(tiff + 10, 0x0112, false);
  view.setUint16(tiff + 12, 3, false);
  view.setUint32(tiff + 14, 1, false);
  view.setUint16(tiff + 18, Math.min(8, Math.max(1, orientation)), false);
  view.setUint32(tiff + 22, 0, false);
  return segment;
}

/** 无损路径入口：只剥离元数据，不改动任何像素。不支持的格式原样返回。 */
export async function optimizeLosslessly(file: Blob) {
  if (file.type === "image/jpeg") return stripJpegMetadata(file);
  if (file.type === "image/png") return stripPngMetadata(file);
  return file;
}
