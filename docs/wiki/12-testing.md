# 12 · 测试与质量保障

## 12.1 测试分层

| 层 | 工具 | 命令 | 覆盖 |
| --- | --- | --- | --- |
| 纯函数策略 | `node --test` | `npm run web:test` | `app/compression-policy.ts` |
| 服务端渲染产物 | `node --test` | `npm run web:test` | `dist/server/index.js` 输出 HTML |
| 桌面前端逻辑 | `node --test --experimental-strip-types` | `npm run desktop:test` | `desktop/operation-feedback.ts`、`desktop/clop-store.ts` |
| 渲染器可构建 | Vite build | `npm run desktop:test` | `desktop-dist` 产物 |
| Rust 单元 | `cargo test` | `npm run desktop:test` | `src-tauri/src/lib.rs` 的 `#[cfg(test)] mod tests` |
| Lint | ESLint 9 | `npm run lint` | 全仓库（忽略构建产物） |
| 手动冒烟 | CDP 脚本 | 手工执行 `tests/cdp-smoke.mjs` | 浏览器端真实压缩链路 |

`npm test` = `web:test` + `desktop:test`。

## 12.2 前端测试用例

### `tests/compression-policy.test.mjs`
| 用例 | 断言 |
| --- | --- |
| WebView 编码器回退检测 | `isRequestedMimeType("image/png","image/webp") === false`；`image/jpg` 归一为 `image/jpeg` |
| 智能模式候选 | `smartCandidateOutputFormats("keep") === ["keep","image/webp"]`；显式 PNG 只有一个候选 |
| 保真门槛（balanced） | 4710 → 4587 字节视为**不值得**（门槛 256 B） |
| 有意义节省 | 100000 → 94999 值得；→ 95001 不值得（5%） |
| 更小体积模式 | 100000 → 97999 值得；→ 98001 不值得（2%） |

### `tests/rendered-html.test.mjs`
直接 import `dist/server/index.js` 并调用 `worker.fetch()`（注入桩 `ASSETS` / `waitUntil` / `passThroughOnException`），断言返回 200 且 HTML 中含：
`<title>PicLite 图轻`、`压缩工作台`、`文件夹监测`、`导入文件夹`、`目标文件大小`、`本地处理，图片不上传`、`画质 / 编码质量`、`等比例尺寸`、`继续减半`；并**不**含 `codex-preview` / `Your site is taking shape`（防止部署到模板占位页）。

> 因此 `web:test` 会先执行 `npm run build`。

### `tests/operation-feedback.test.mjs`
| 用例 | 断言 |
| --- | --- |
| 复制成功 | 依次产生 `["copy", path]` 与 `["notice","复制成功","success"]`，返回 `true` |
| 复制失败 | 抛出后返回 `false`，并产生 `["Copy failed: clipboard unavailable","error"]`（不静默） |

### `tests/watch-settings.test.mjs`
用内存 `Map` 桩替换 `localStorage` / `window` / `CustomEvent`：
| 用例 | 断言 |
| --- | --- |
| 旧 `watchFolders` 迁移 | 两个旧目录 → 两个独立 profile；`format: webp` → `image/webp`；`showFloatingResult` 默认 false；改 profile[0] 的 quality 不影响 profile[1]；显式保存空数组后仍为空（不被重新生成） |
| Windows 剪贴板一次性修复 | Windows UA 下 `clipboardOptimiser:false` 被改为 `true` 并写回两个键；之后用户手动关闭则**保持** false |

## 12.3 Rust 单元测试（`src-tauri/src/lib.rs`，约 45 个 `#[test]`）

按主题分组：

| 主题 | 代表用例 |
| --- | --- |
| 解码与 EXIF | `native_static_decode_applies_exif_orientation_once` |
| 智能择优 | `automatic_first_pass_measures_all_opaque_formats`、`automatic_first_pass_preserves_transparency`、`automatic_first_pass_rejects_cosmetic_savings`、`keep_format_presets_get_progressively_smaller_for_static_formats`、`real_product_artwork_uses_the_super_compression_ladder` |
| 质量阶梯 | `guarded_quality_steps_are_unique_and_descending` |
| 无损/高质量模式 | `lossless_priority_keeps_its_requested_high_quality_setting`、`lossless_priority_reduces_a_high_quality_jpeg_without_resizing`、`lossless_priority_honours_an_explicit_resize` |
| WebP | `webp_quality_controls_lossy_output_size`、`workbench_native_webp_modes_encode_real_webp_and_change_the_result` |
| 动图 | `animated_gif_converts_to_animated_webp_with_timing`、`animated_webp_compression_preserves_frames_timing_loop_and_dimensions`、`animated_webp_rejects_static_output_formats`、`animated_webp_visible_watermark_preserves_animation`、`gif_visible_watermark_keeps_multiple_frames`、`blind_animation_watermark_changes_rgb_without_touching_alpha` |
| 重命名 | `rename_template_expands_size_dimensions_and_extension`、`batch_rename_extracts_codes_from_different_nested_folder_depths`、`rename_words_initials_and_parent_boundary`、`rename_words_support_custom_connectors_for_names_and_captures` |
| 监控 | `independent_watch_rules_conflicts_and_generated_outputs`、`watch_and_batch_share_ancestor_naming_with_mixed_files`、`concurrent_watcher_outputs_never_overwrite_each_other`、`watcher_floating_result_is_opt_in`、`jfif_decode_encode_and_watch_target_constraints` |
| 剪贴板 | `protected_clipboard_image_path_falls_back_to_bitmap_data`、`document_file_list_does_not_fall_back_to_its_thumbnail`、`readable_clipboard_image_keeps_native_file_ingress`、`clipboard_fingerprint_detects_changed_pixels_without_png_encoding`、`windows_dib_header_is_converted_to_a_decodable_bmp`、`clipboard_sequence_change_delivers_identical_and_initial_windows_images` |
| 文件导入 | `file_ingress_accepts_images_and_rejects_documents`、`folder_import_collects_supported_images_recursively_in_stable_order`、`image_entry_import_reports_total_and_incremental_progress` |
| 上传 | `upload_key_removes_parent_segments_and_unsafe_file_characters`、`public_url_encodes_unicode_without_losing_path_segments` |
| 系统/偏好 | `taskbar_dock_preference_is_backward_compatible`、`windows_extended_paths_are_presented_without_device_prefixes`、`update_versions_compare_numerically`、`creator_links_are_allowed_without_opening_unrelated_sites`、`selected_collection_font_face_stays_parseable` |
| 水印 | `native_image_watermark_composites_before_encoding` |

## 12.4 Lint

`eslint.config.mjs`（flat config）：
- `eslint-config-next` + `typescript-eslint` + `eslint-plugin-react-hooks` + `@eslint/js`
- 忽略：`dist`、`.next`、`desktop-dist`、`pages-dist`、`release`、`src-tauri/target`
- 命令：`npm run lint`

## 12.5 手动冒烟（`tests/cdp-smoke.mjs`）

未纳入 `npm test`，需手工执行：通过 Chrome DevTools Protocol 打开页面、注入由 `gifenc` 生成的动图 GIF、跑通浏览器端压缩链路并截图到 `/private/tmp/piclite-v03-test.png`。
用于验证 WebCodecs/`ImageDecoder` 路径与真实 GIF 编码结果。

## 12.6 质量约定（从代码与测试推断）

1. **策略变更必须有单测**：压缩策略改动需同步 `compression-policy.test.mjs` 与 Rust 侧对应用例。
2. **渲染文案即契约**：`rendered-html.test.mjs` 锁定了关键 UI 文案，改文案需同步测试。
3. **失败必须可见**：`operation-feedback.test.mjs` 保证任何复制失败都会通知用户。
4. **迁移不可回归**：`watch-settings.test.mjs` 覆盖旧键迁移与一次性修复的「只修一次」语义。
5. **发布前**：`npm run lint` + `npm test` 全绿（详见 [10-运行、构建与部署](10-build-run-deploy.md) 的发布清单）。
