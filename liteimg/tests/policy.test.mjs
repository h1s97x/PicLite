import test from "node:test";
import assert from "node:assert/strict";
import {
  isRequestedMimeType,
  isSmartCompressionWorthwhile,
  minimumSmartSavingsBytes,
  normalizeMimeType,
  smartCandidateOutputFormats,
} from "../src/core/policy.ts";

test("编码器回退格式能被识别，image/jpg 归一为 image/jpeg", () => {
  assert.equal(isRequestedMimeType("image/png", "image/webp"), false);
  assert.equal(isRequestedMimeType("image/webp", "image/webp"), true);
  assert.equal(isRequestedMimeType("image/JPG", "image/jpeg"), true);
  assert.equal(normalizeMimeType("IMAGE/PNG"), "image/png");
});

test("智能模式候选：keep 扩展 WebP，显式格式是硬约束", () => {
  assert.deepEqual(smartCandidateOutputFormats("keep"), ["keep", "image/webp"]);
  assert.deepEqual(smartCandidateOutputFormats("image/png"), ["image/png"]);
  assert.deepEqual(smartCandidateOutputFormats("image/jpeg"), ["image/jpeg"]);
});

test("保真门槛：balanced 需要 5% 且不低于 256 字节", () => {
  assert.equal(minimumSmartSavingsBytes(1000, "balanced"), 256);
  assert.equal(minimumSmartSavingsBytes(100000, "balanced"), 5000);
  // 小图由下限兜底，避免只省几十字节就重编码。
  assert.equal(minimumSmartSavingsBytes(4710, "balanced"), 256);
  assert.equal(isSmartCompressionWorthwhile(4710, 4587, "balanced"), false);
});

test("有意义节省判定（balanced）", () => {
  assert.equal(isSmartCompressionWorthwhile(100000, 94999, "balanced"), true);
  assert.equal(isSmartCompressionWorthwhile(100000, 95001, "balanced"), false);
});

test("更小体积模式门槛放宽到 2%", () => {
  assert.equal(minimumSmartSavingsBytes(100000, "small"), 2000);
  assert.equal(isSmartCompressionWorthwhile(100000, 97999, "small"), true);
  assert.equal(isSmartCompressionWorthwhile(100000, 98001, "small"), false);
});

test("结果更大或原图非法时一律不值得", () => {
  assert.equal(isSmartCompressionWorthwhile(1000, 1001, "small"), false);
  assert.equal(isSmartCompressionWorthwhile(0, 100, "small"), false);
});
