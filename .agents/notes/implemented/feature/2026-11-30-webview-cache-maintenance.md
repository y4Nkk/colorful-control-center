# Agent Note: WebView2 磁盘缓存自清理

Status: implemented

## 问题

应用长时间运行时，WebView2 的可重建磁盘缓存会累积。设置页缺少查看和清理缓存的入口。

## 决定

- 主窗口创建后从 WebView2 读取当前配置目录，在后台统计 `Cache` 与 `Code Cache`。启动后立即检查，随后每 5 分钟复查。占用超过 64 MiB 时调用 WebView2 的磁盘缓存接口。[WebView2 Profile2](https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2profile2)
- 「设置 → 运行与诊断 → 清理缓存」在共享弹窗中读取占用和阈值。确认后根据 WebView2 回调反馈结果。软件偏好读取失败时，仍可打开缓存清理入口。
- 自动与手动维护共用执行门禁。回调持有门禁直到完成或被 WebView2 释放。缓存维护检查退出状态，回调等待独立于硬件退出收尾。

## 影响与验证

- 清理掩码限定为本应用 WebView2 配置的磁盘缓存。容量统计跳过重解析点，目录读取在阻塞任务中执行。
- `webview_cache::tests` 覆盖目录统计。标记为忽略的原生用例使用隐藏窗口、独立配置和本机临时 HTTP 服务，可显式运行。 `webview-cache.spec.mjs` 使用模拟 IPC 覆盖占用、确认、取消、完成和失败反馈。
- 完整前端构建和构建产物上的两项缓存交互测试通过。同版本 Tauri 和 WebView2 的独立原生测试验证了阈值两侧的清理行为与并发门禁。超过阈值的隔离缓存从 72.8 MiB 降至 0.78 MiB。重新导航后，测试 Cookie 与本地存储仍可读取。

## 备选方案

直接删除运行中的 WebView2 数据目录会绕过引擎并遇到文件锁。采用引擎提供的磁盘缓存接口。
