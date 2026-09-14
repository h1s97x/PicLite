import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanSuffix,
  formatBytes,
  formatScale,
  mimeFromName,
  outputExtension,
  outputName,
  savedPercent,
  sizeChangeLabel,
} from "../src/core/format.ts";

const baseItem = {
  name: "photo.png",
  type: "image/png",
  originalBytes: 2048,
  width: 800,
  height: 600,
};

test("体积展示在小数位上保持可读", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1023), "1023 B");
  assert.equal(formatBytes(1024), "1.00 KB");
  assert.equal(formatBytes(10240), "10.0 KB");
  assert.equal(formatBytes(1048576), "1.00 MB");
});

test("节省比例与正负号", () => {
  assert.equal(savedPercent(1000, 400), 60);
  assert.equal(savedPercent(0, 400), 0);
  assert.equal(sizeChangeLabel(1000, 400), "−60%");
  assert.equal(sizeChangeLabel(1000, 1500), "+50%");
  assert.equal(sizeChangeLabel(1000, 1000), "0%");
});

test("缩放比例展示：小于 1 时保留一位小数", () => {
  assert.equal(formatScale(100), "100%");
  assert.equal(formatScale(0.5), "0.5%");
  assert.equal(formatScale(12.34), "12%");
});

test("扩展名与 MIME 推导", () => {
  assert.equal(outputExtension("image/jpeg", "a.png"), "jpg");
  assert.equal(outputExtension("image/webp", "a.png"), "webp");
  assert.equal(outputExtension("application/octet-stream", "a.GIF"), "gif");
  assert.equal(mimeFromName("a.jfif"), "image/jpeg");
  assert.equal(mimeFromName("a.tiff"), "application/octet-stream");
});

test("命名模板展开并自动补扩展名", () => {
  assert.equal(outputName(baseItem, "-liteimg"), "photo-liteimg.png");
  assert.equal(outputName(baseItem, "-x", "{name}_small{ext}"), "photo_small.png");
  assert.equal(outputName(baseItem, "-x", "{name}-{width}x{height}{ext}"), "photo-800x600.png");
  assert.equal(outputName(baseItem, "-x", "{name}-{size}{ext}"), "photo-2048.png");
});

test("{ext} 自带前导点，且容忍模板里已写好的点", () => {
  assert.equal(outputName(baseItem, "-x", "{name}{ext}"), "photo.png");
  assert.equal(outputName(baseItem, "-x", "{name}.{ext}"), "photo.png");
  assert.equal(outputName(baseItem, "-x", "{name}"), "photo.png");
});

test("命名模板中的日期占位符展开为日期格式", () => {
  const name = outputName(baseItem, "-x", "{datetime}{ext}");
  assert.match(name, /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.png$/);
});

test("非法文件名字符被替换", () => {
  assert.equal(outputName({ ...baseItem, name: 'a<b>c:d.png' }, "-x"), "a-b-c-d-x.png");
  // 后缀本身也走同一套清理，避免用户输入把路径带出去。
  assert.equal(outputName({ ...baseItem, name: "plain.png" }, "-a/b"), "plain-a-b.png");
});

test("后缀规整：非空、去尾部点、自动补前导连字符", () => {
  assert.equal(cleanSuffix("mini"), "-mini");
  assert.equal(cleanSuffix("_mini"), "_mini");
  assert.equal(cleanSuffix("  "), "-liteimg");
  assert.equal(cleanSuffix("a/b"), "-a-b");
});
