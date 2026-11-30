# 截图与演示数据

桌面界面截图取自 2026 年 11 月 27 日的 2.0.0 前端构建，Windows 安装向导截图取自 2026 年 11 月 30 日的隔离渲染。简体中文与英文 README 共用这些截图。 [中文展示](../../README.md#界面预览) · [English gallery](../../README.en.md#screenshots)

## 展示内容

| 图片 | 内容 |
| --- | --- |
| [system-overview.png](system-overview.png) | 娱乐模式渐变背景、CPU 与 GPU 读数和灰底温度趋势 |
| [overview-capacity.png](overview-capacity.png) | 内存使用率和灰底趋势图，三个不同占用档位的磁盘卷 |
| [performance.png](performance.png) | 当前预设、CPU 功耗与电压和 GPU 频率调校 |
| [fan-control.png](fan-control.png) | 自动档的整机策略、曲线编辑入口和两路转速表盘 |
| [fan-curve.png](fan-curve.png) | 深色主题下从寂静档打开的风扇曲线编辑器 |
| [keyboard-lighting.png](keyboard-lighting.png) | 键盘分区光效、色轮及三色背光预览 |
| [power.png](power.png) | Windows 电源计划、充电范围、节能计划和档案应用 |
| [profiles.png](profiles.png) | 内置与个人档案列表，安静办公的当前值和目标值 |
| [device-configuration.png](device-configuration.png) | 屏幕显示、自动刷新率、显卡模式与独显电源 |
| [settings.png](settings.png) | 主题、字体、缩放、动效、窗口和托盘设置 |
| [installer.png](installer.png) | 全幅背景、单列确认页、目标版本与模拟安装位置 |

## 数据来源

桌面界面使用 `npm run build` 生成的前端，在独立 Chromium 上下文中加载。温度、转速、内存、磁盘、电量、显示状态和档案都来自模拟 IPC。请求仅走本机回环地址，模拟状态保存在浏览器内存中。安装向导使用隔离渲染工具和模拟安装位置。 [模拟 IPC 夹具](../../tools/ui-check/mock-ipc.mjs) · [安装向导验证](../../tools/installer-check/check.ps1) · [真机验收清单](../acceptance-checklist.md)

## Capture notes

The screenshots show the Simplified Chinese interface. The desktop images come from the November 27, 2026 build of version 2.0.0. An isolated Chromium context reads simulated hardware and profiles over mock IPC. Requests stay on the local loopback origin, and demo state stays in browser memory. The Windows setup image comes from an isolated render on November 30, 2026 and uses a sample installation path. [Mock IPC fixture](../../tools/ui-check/mock-ipc.mjs) · [Installer checks](../../tools/installer-check/check.ps1) · [Hardware acceptance checklist](../acceptance-checklist.md)
