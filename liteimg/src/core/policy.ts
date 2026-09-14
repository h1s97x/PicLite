/**
 * 智能择优策略：纯函数，无副作用、无 DOM、无网络。
 *
 * 这一层是移植自 PicLite 的核心资产 —— 所有"要不要压、压到什么格式"的
 * 业务判断都集中在这里，因此可以被 node --test 直接覆盖。
 * 编码执行在 core/encode/ 中，二者严格分离。
 */

export type SmartCompressionMode = "balanced" | "small";

/**
 * 智能模式下，"keep" 表示优先保留源容器，同时额外测量 WebP。
 * 显式指定 JPEG/PNG/WebP 则视为硬性输出约束，不再扩展候选。
 */
export function smartCandidateOutputFormats<T extends string>(requestedFormat: T): T[] {
  return requestedFormat === "keep"
    ? [requestedFormat, "image/webp" as T]
    : [requestedFormat];
}

/** image/jpg 是非标准写法，归一化后再比较，避免误判格式回退。 */
export function normalizeMimeType(value: string) {
  const lower = value.toLowerCase();
  return lower === "image/jpg" ? "image/jpeg" : lower;
}

/**
 * 浏览器可能把请求的 WebP 静默回退成 PNG。返回 false 时调用方必须抛错，
 * 而不是产出格式错误的结果。
 */
export function isRequestedMimeType(actualType: string, requestedType: string) {
  return normalizeMimeType(actualType) === normalizeMimeType(requestedType);
}

/**
 * 有损智能压缩必须省下足够多的字节才值得改变已解码像素。
 * 否则那些本来就优化过的图片，会为了几字节容器开销而丢失可见细节。
 */
export function minimumSmartSavingsBytes(originalBytes: number, mode: SmartCompressionMode) {
  const ratio = mode === "balanced" ? 0.05 : 0.02;
  const floor = mode === "balanced" ? 256 : 128;
  return Math.max(floor, Math.ceil(originalBytes * ratio));
}

export function isSmartCompressionWorthwhile(
  originalBytes: number,
  outputBytes: number,
  mode: SmartCompressionMode,
) {
  if (originalBytes <= 0 || outputBytes >= originalBytes) return false;
  return originalBytes - outputBytes >= minimumSmartSavingsBytes(originalBytes, mode);
}
