/**
 * 展示与命名工具：纯函数，可单测。
 */

import type { NamingInput, OutputFormat } from "../types.ts";

export function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let index = 1; value >= 1024 && index < units.length; index += 1) {
    value /= 1024;
    unit = units[index];
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${unit}`;
}

export function savedPercent(original = 0, output = 0) {
  if (!original || !output) return 0;
  return Math.round((1 - output / original) * 100);
}

export function sizeChangeLabel(original = 0, output = 0) {
  const saved = savedPercent(original, output);
  if (saved > 0) return `−${saved}%`;
  if (saved < 0) return `+${Math.abs(saved)}%`;
  return "0%";
}

export function formatScale(scale: number) {
  return `${scale < 1 ? scale.toFixed(1) : Math.round(scale)}%`;
}

export function outputExtension(type: string, originalName: string) {
  if (type === "image/jpeg") return "jpg";
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  return originalName.split(".").pop()?.toLowerCase() || "png";
}

export function mimeFromName(name: string) {
  const extension = name.split(".").pop()?.toLowerCase();
  if (extension === "jpg" || extension === "jpeg" || extension === "jfif") return "image/jpeg";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  if (extension === "avif") return "image/avif";
  if (extension === "gif") return "image/gif";
  return "application/octet-stream";
}

export const FORBIDDEN_FILENAME_CHARS = '<>:"/\\|?*';

function sanitizeFileName(value: string) {
  return Array.from(value, (character) =>
    FORBIDDEN_FILENAME_CHARS.includes(character) || character.charCodeAt(0) < 32 ? "-" : character,
  ).join("");
}

/**
 * 支持 {name} {suffix} {date} {time} {datetime} {size} {width} {height} {ext}。
 *
 * {ext} 自带前导点。这是相对 PicLite 的一处有意修正：原实现把它展开为不带点的
 * "png"，于是 {name}{ext} 会产出 "photopng"。这里同时容忍模板中已写好的点，
 * 所以 {name}.{ext} 与 {name}{ext} 都能得到 "photo.png"。
 *
 * 模板完全不含 {ext} 时自动补扩展名，避免产出无后缀文件。
 */
export function outputName(
  item: NamingInput,
  suffix = "-liteimg",
  template = "{name}{suffix}",
) {
  const base = item.name.replace(/\.[^.]+$/, "");
  const extension = outputExtension(item.outputType || item.type, item.name);
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join("-");
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join("-");

  const normalized = template.trim().replace(/\.?\{ext\}/g, "{ext}") || "{name}{suffix}";
  const value = normalized
    .replaceAll("{name}", base)
    .replaceAll("{suffix}", suffix)
    .replaceAll("{date}", date)
    .replaceAll("{time}", time)
    .replaceAll("{datetime}", `${date}_${time}`)
    .replaceAll("{size}", String(item.outputBytes || item.originalBytes))
    .replaceAll("{width}", String(item.outputWidth || item.width))
    .replaceAll("{height}", String(item.outputHeight || item.height))
    .replaceAll("{ext}", `.${extension}`);

  return sanitizeFileName(normalized.includes("{ext}") ? value : `${value}.${extension}`);
}

/** 把用户输入的后缀规整为以 - 或 _ 开头、且不含非法字符的形式。 */
export function cleanSuffix(value: string, fallback = "-liteimg") {
  const safe = sanitizeFileName(value.trim()).replace(/\.+$/g, "");
  if (!safe) return fallback;
  return safe.startsWith("-") || safe.startsWith("_") ? safe : `-${safe}`;
}

export function formatForLabel(format: OutputFormat) {
  return format === "keep" ? "原格式" : format.split("/")[1].toUpperCase();
}
