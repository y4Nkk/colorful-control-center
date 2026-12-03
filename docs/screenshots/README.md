# 3.0.0 界面截图

中英文 README 和官网使用同一组截图。桌面截图从 3.0.0 前端构建重新采集，使用隔离 Chromium 与模拟 IPC。CPU、GPU、风扇、档案和设备状态用于展示界面。请求限于本机回环地址。

| 图片 | 场景 |
| --- | --- |
| [概览](system-overview.png) | 当前模式、平台功耗、CPU 与 GPU 温度趋势 |
| [内存与存储](overview-capacity.png) | 内存容量与本地存储空间 |
| [性能](performance.png) | 原厂预设、CPU 与 GPU 调校和功耗分配 |
| [散热控制](fan-control.png) | 两路转速表盘、完整 RPM 和近 60 秒趋势 |
| [风扇曲线](fan-curve.png) | 深色曲线编辑器与点位输入 |
| [键盘与灯光](keyboard-lighting.png) | 灯区预览和键盘设置 |
| [电源设置](power.png) | 电池主卡、计划、节能时段、档案应用和设备节能 |
| [配置档案](profiles.png) | 三个内置档案和应用预览 |
| [设备配置](device-configuration.png) | 内屏、刷新率、显卡及输入设备 |
| [外设电量](peripheral-battery.png) | 鼠标、键盘和耳机的连接与电量 |
| [设置](settings.png) | 外观、窗口和托盘配置 |
| [安装向导](installer.png) | 3.0.0 安装确认页，以隔离安装夹具和示例目录渲染 |

## Capture notes

The Chinese desktop UI was captured from a 3.0.0 build. An isolated Chromium session renders simulated hardware and profile data over mock IPC. Requests stay on loopback.

[Mock IPC fixture](../../tools/ui-check/mock-ipc.mjs) · [Hardware validation checklist](../acceptance-checklist.md)
