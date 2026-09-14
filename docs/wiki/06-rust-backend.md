# 06 · Rust 后端（`src-tauri/`）

## 6.1 入口

`src-tauri/src/main.rs` 仅 5 行：`fn main() { piclite_lib::run(); }`。
`run()` 位于 `src-tauri/src/lib.rs:5895`，负责组装 Tauri 应用。

```5895:5942:src-tauri/src/lib.rs
pub fn run() {
    #[cfg(target_os = "windows")]
    if let Some(directory) = portable_directory() { ... }
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| { show_window(app, "main"); }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(DesktopState::default())
        .setup(|app| { create_tray(app); start_clipboard_monitor(app.handle().clone()); ... })
```

### 插件与顺序
`single_instance` **必须最先注册**——二次启动只恢复已有主窗口，不会再初始化托盘/剪贴板监听/WebView。

### 退出语义
- `RunEvent::ExitRequested`：若托盘可用且未标记 `quitting`，调用 `api.prevent_exit()`（即「关窗不退出」）。
- `RunEvent::Reopen`（macOS）：点击 Dock 图标恢复 `main` 窗口。
- `WindowEvent::CloseRequested`：`preferences` 允许销毁；其他窗口一律隐藏；macOS 上隐藏 `main` 时还会把激活策略切回 `Accessory`（Dock 图标消失）。
- `WindowEvent::Resized` / `Focused(false)`：当「不在任务栏/Dock 显示」开启时自动隐藏窗口。

## 6.2 `DesktopState` — 全局状态（`lib.rs:66`）

| 字段 | 类型 | 用途 |
| --- | --- | --- |
| `watcher` | `Mutex<Option<RecommendedWatcher>>` | `notify` 监控实例 |
| `watcher_settings` | `Mutex<Option<WatcherSettings>>` | 当前监控配置 |
| `folders` | `Mutex<SelectedFolders>` | 最近选择的 input/output/export 目录 |
| `source_files` | `Mutex<HashSet<PathBuf>>` | 已授权读取的源文件（防止任意路径读取） |
| `pending_corner_drop` | `Mutex<Vec<String>>` | 角落拖放暂存的待处理路径 |
| `pending_clipboard` | `Mutex<Option<PendingClipboard>>` | 悬浮窗尚未挂载时的剪贴板载荷 |
| `processing` | `Arc<Mutex<HashSet<PathBuf>>>` | 正在处理的监控文件（去重） |
| `quitting` | `AtomicBool` | 真正退出标记 |
| `tray_available` | `AtomicBool` | 托盘是否创建成功 |
| `minimize_to_tray` / `show_in_taskbar_dock` | `AtomicBool` | 最小化/任务栏显隐 |
| `clipboard_monitor_enabled` | `AtomicBool` | 剪贴板监听开关 |
| `clipboard_ignore_until_ms` | `AtomicU64` | PicLite 自己写入剪贴板后的静默期（避免回环压缩） |
| `shortcut_config_lock` | `Mutex<()>` | 快捷键重注册串行化 |
| `dropzone_positioned` | `AtomicBool` | 拖放窗只定位一次 |

## 6.3 Tauri 命令总表（51 条）

来源：`lib.rs:5990` 的 `tauri::generate_handler!`。

### 文件与选择
| 命令 | 行 | 说明 |
| --- | --- | --- |
| `select_folder` | 3325 | 打开目录选择（`kind: input/output/export`），记录到 `SelectedFolders` |
| `suggest_screenshot_folder` | 3356 | 推测系统截图目录（便于监控快速配置） |
| `select_images` | 3381 | 选图，返回 `{name,type,path,data(Base64)}` |
| `select_image_entries` | 3421 | 选图，返回**轻量条目**（含缩略图、原始字节、尺寸），不全量传原图 |
| `select_image_folder_entries` | 3443 | 递归导入整个文件夹（同样返回轻量条目） |
| `read_images_from_paths` | 2445 | 按路径读完整图（需先在 `source_files` 中授权或为图片文件） |
| `read_image_entries_from_paths` | 2453 | 按路径读轻量条目，带 `image-import:progress` 进度事件 |
| `export_images` | 5096 | 批量写盘（`mode: overwrite/same-folder/fixed-folder`） |

### 剪贴板
| 命令 | 行 | 说明 |
| --- | --- | --- |
| `read_clipboard_image` | 3783 | 读位图（Base64） |
| `read_clipboard_paths` | 3795 | 读图片文件路径 |
| `take_pending_clipboard` | 3093 | 取走悬浮窗挂载前暂存的载荷 |
| `copy_image_data` | 3934 | 写位图到剪贴板 |
| `copy_compressed_data` | 3945 | 写压缩结果（写文件 + 复制文件引用），返回路径 |
| `cache_image_data` | 3971 | 仅落盘缓存，返回路径 |
| `copy_image_path` | 3990 | 复制文件引用（macOS/Windows/Linux 各自实现） |
| `copy_text` | 4010 | 复制文本 |

### 压缩
| 命令 | 行 | 说明 |
| --- | --- | --- |
| `quick_compress_paths` | 2466 | 批量压缩路径（悬浮窗主路径） |
| `compress_image_data` | 2670 | 压缩字节（数组形式） |
| `compress_image_base64` | 2722 | 压缩 Base64（**前端主要使用**，避免百万级 JSON 数组） |
| `compress_image_with_watermark_base64` | 2734 | 带图片水印的静态压缩 |
| `compress_animation_data` | 2555 | 动图压缩 |
| `compress_animation_base64` | 2802 | 动图压缩（Base64） |
| `compress_animation_with_watermark_base64` | 2814 | 动图带水印压缩 |

### 监控
| 命令 | 行 | 说明 |
| --- | --- | --- |
| `validate_watcher` | 5252 | 只校验规则不启动（目录重叠、输出循环、正则合法性） |
| `start_watcher` | 5268 | 启动 `notify` 监控（多 profile） |
| `stop_watcher` | 5376 | 停止并清空设置 |
| `get_watcher_state` | 5402 | 返回 `{active, settings}` |

### 批量重命名
| 命令 | 行 | 说明 |
| --- | --- | --- |
| `preview_batch_rename` | 897 | 生成重命名计划（不落盘） |
| `apply_batch_rename` | 902 | 执行重命名（两阶段避免覆盖） |

### 上传
| 命令 | 行 | 说明 |
| --- | --- | --- |
| `upload_image` | 5089 | 上传（内部 `spawn_blocking` → `upload_image_sync`） |
| `load_upload_profile` / `save_upload_profile` | 4381 / 4393 | 图床配置读写（原生配置目录） |

### 配置与字体
| 命令 | 行 | 说明 |
| --- | --- | --- |
| `load_app_profile` / `save_app_profile` | 4274 / 4286 | 完整 UI 配置（设置、预设、字体、桌面偏好） |
| `load_imported_fonts` / `save_imported_font` | 4326 / 4344 | 导入字体持久化 |
| `list_system_fonts` | 4127 | 扫描系统字体目录 |
| `read_system_font` | 4244 | 读取字体文件（含 TTC face 提取） |

### 窗口与系统
| 命令 | 行 | 说明 |
| --- | --- | --- |
| `show_main_window` / `show_gallery_window` | 3042 / 3048 | 显示主窗口 / 图库窗口 |
| `show_preferences_window` | 3104 | 打开设置（懒创建 + 指定分区） |
| `show_dropzone_window` | 3129 | 显示拖放窗 |
| `configure_dropzone_window` / `resize_dropzone_window` | 3138 / 3149 | 拖放窗尺寸 |
| `submit_corner_drop` / `take_pending_corner_drop` | 3056 / 3084 | 角落拖放通道 |
| `hide_current_window` | — | 隐藏当前窗口 |
| `quit_application` | 3161 | 置 `quitting` 后真正退出 |
| `update_desktop_preferences` | 2827 | 同步最小化到托盘 / 任务栏 / 剪贴板监听开关 |
| `set_tray_theme` | 5598 | 托盘图标深浅色 |
| `configure_global_shortcuts` | 2867 | 注册/注销全局快捷键 |
| `cleanup_optimised_files` | 3023 | 按后缀 + 时间清理历史产物 |
| `reveal_path` / `open_image` | 4412 / 4446 | 在文件管理器显示 / 用默认程序打开 |
| `check_for_updates` | 5644 | 请求 GitHub Releases API |
| `fetch_plugin_source` | 5674 | 拉取插件页面（限 8 MB、仅 HTTP(S)） |
| `open_external_url` | 5747 | 打开外链（白名单校验） |

## 6.4 窗口管理

| 函数 | 行 | 说明 |
| --- | --- | --- |
| `show_window(app, label)` | 2196 | 显示并聚焦；不存在则按 label 创建 |
| `ensure_preferences_window` | 2220 | 懒创建 `preferences`（销毁后重建） |
| `ensure_dropzone_window` | 2264 | 懒创建 `dropzone` |
| `show_dropzone_ready` | 2289 | 确保拖放窗就绪，返回是否新建 |
| `position_dropzone` | 2310 | 依据 `floatingCorner` 定位 |
| `resize_and_position_dropzone` | 2325 | 改尺寸并重定位 |
| `keep_dropzone_on_screen` | 2334 | 多显示器下保证在可视区域 |
| `configure_dropzone_dimensions` | 2360 | 配置尺寸并持久化 |
| `ensure_dropzone_positioned` | 2373 | 首次定位（`dropzone_positioned`） |
| `resize_dropzone_around_center` | 2385 | 以中心为锚点缩放 |

## 6.5 托盘（`create_tray`，`lib.rs:5416`）

- 菜单项：显示主窗口、压缩剪贴板、显示拖放区、图库、设置、暂停自动化、检查更新、退出。
- 点击事件通过 `tray:action` 事件发给前端（`onTrayAction`）。
- `apply_tray_icon_theme(app, dark)` 依据系统主题切换 `tray-light.png` / `tray-dark.png`。
- 创建失败时 `tray_available = false`，此时关闭窗口会真正退出（避免无法退出的应用）。

## 6.6 剪贴板监听（`start_clipboard_monitor`，`lib.rs:5779`）

独立线程，650 ms 轮询：

1. 读 `clipboard_monitor_enabled`；关闭时清空状态并 200 ms 快轮询（便于快速响应开关）。
2. **change token 优化**：macOS 用 `NSPasteboard.changeCount`，Windows 用 `GetClipboardSequenceNumber`，未变化直接跳过——避免重复解码大位图导致 20–30% CPU。
3. 优先读文件路径（`clipboard_file_image_paths`），为空再读位图（`clipboard_bitmap`）。
4. 指纹去重：`paths:...` 或位图指纹（`clipboard_bitmap_fingerprint`）。
5. `ignore_until_ms` 内不投递（PicLite 自己写剪贴板后的静默期，由 `suppress_next_clipboard_observation` 设置）。
6. 投递：悬浮窗不存在 → 存入 `pending_clipboard` 并 `ensure_dropzone_window()`；存在 → `emit("clipboard:image" / "clipboard:paths")`。

平台特化：
- **Windows**：`windows_clipboard_dib_image()` 解析 CF_DIB/CF_DIBV5（`dib_to_bmp_bytes` 补 BMP 头），并用 `windows-sys` 读序列号。
- **macOS**：`objc2-app-kit` 读 `NSPasteboard` changeCount。
- **其他**：`arboard` 通用路径。

## 6.7 上传实现

| 函数 | 行 | 协议/要点 |
| --- | --- | --- |
| `upload_webdav` | 4551 | `reqwest` PUT + Basic/Digest，创建远端目录（MKCOL） |
| `upload_s3_compatible` | 4600 | AWS SigV4（`hmac` + `sha2` + `chrono`），支持 path-style / virtual-hosted，覆盖 S3 与 R2 |
| `upload_oss` | 4720 | 阿里云 OSS 签名（含 `x-oss-*` 头） |
| `upload_ftp` | 4832 | 裸 `TcpStream` 实现：PASV、STOR、逐行读响应（`ftp_read_response`） |
| `upload_sftp` | 4944 | `ssh2`（vendored-openssl），含 known_hosts 校验（`CheckResult`）与私钥/密码认证 |
| `upload_image_sync` | 5065 | 分派到具体 provider，返回 `{url, remote_path}` |

公共工具：`encoded_object_key`（NON_ALPHANUMERIC 百分号编码）、`remote_object_key`、`endpoint_url`（校验 scheme）、`joined_public_url`、`sha256_hex`、`hmac_sha256`。

## 6.8 更新检查与外链

- `check_for_updates()`：10 s 超时请求 `api.github.com/repos/amiaoapp/PicLite/releases/latest`，用 `version_is_newer`（逐段数字比较）判断是否更新。
- `fetch_plugin_source(url)`：15 s 超时，8 MB 上限，要求 UTF-8。
- `open_external_url(url)`：`allowed_external_url()` 白名单（HTTPS + 指定 host）后用平台命令打开（`open` / `rundll32` / `xdg-open`）。

## 6.9 release profile

```toml
[profile.release]
panic = "abort"
codegen-units = 1
lto = true
opt-level = "s"
strip = true
```

优先体积与启动速度；`panic = "abort"` 意味着 Rust 侧 panic 会直接终止进程。

## 6.10 单元测试（`#[cfg(test)] mod tests`）

与 `npm run desktop:test` 的 `cargo test` 对应。已覆盖：EXIF 方向一次性纠正、桌面偏好向后兼容、Windows 扩展路径展示、重命名模板展开、自动首轮对所有不透明格式测量等（详见 [12-测试与质量保障](12-testing.md)）。
