# Agent Note: 外设电量页面

Status: implemented

## 问题

控制中心需要在独立页面显示连接的无线外设电量。不同连接方式上报的字段不同，读取失败时需要保留设备身份及原因。

## 决定

- 主导航提供「外设电量」，复用分组卡片、按钮、加载状态和整机电池页的 `BatteryArtwork`。每次读数更新同步改变 SVG 填充、百分比和充电标记。读数未知时显示虚线电池空壳和原因。进入页面和重新可见时立即读取，活动期间每分钟刷新，也可以手动刷新。
- 原生使用 WinRT 发现已连接的蓝牙设备并读取 BLE 电池服务。经典蓝牙提供设备可见性。USB HID 按 Windows 设备容器归并，通过标准相对电荷、罗技 HID++ 2.0 或 Evision 查询采集。厂商查询匹配目标接口和响应，读数由设备上报。[Windows 蓝牙 GATT](https://learn.microsoft.com/en-us/windows/uwp/devices-sensors/gatt-client) · [USB HID 电量规范](https://www.usb.org/sites/default/files/pdcv10_0.pdf) · [HID++ 协议实现](https://github.com/torvalds/linux/blob/master/drivers/hid/hid-logitech-hidpp.c)
- 使用控制中心的 IPC、退出准入和工作区生命周期。采集结果保存在当前页面会话。无读数的设备显示原因，单个来源失败时保留其他来源的结果。

2026-12-01 外设以纯色列表展示。每行左侧显示设备名称、连接方式和状态，右侧并排显示电池图示和实测百分比。行间用细线分隔，设备名及原因可换行。未知电量保留设备及原因。刷新机制和采样语义沿用。

## 影响与验证

页面支持范围取决于设备和固件实际回报。前端构建、Rust 类型检查、7 项隔离浏览器用例及 2 项独立协议解析测试通过。Windows 只读探测返回空列表，连接设备的实际读数待验。

## 备选方案

单独运行外部应用会增加安装、进程管理和数据交换，本功能由控制中心实现。
