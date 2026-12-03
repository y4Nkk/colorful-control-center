# Agent Note: 设备配置的内屏亮度调节

Status: implemented

## 问题

「设备配置 → 屏幕显示」提供显示器与刷新率选择，以及翻转主屏。原厂热键和低电量策略虽读取内屏亮度，其写入针对 Windows 电源计划，不能作为普通的亮度滑杆。

## 决定

- 显示卡片沿用显示器选择，只有身份可核对且 Windows 提供亮度档位的活动内屏可以调节。外接显示器按微软指引使用自身菜单。任意外接屏的 DDC/CI 控制需要逐台硬件验证。
- 从 `WmiMonitorBrightness` 读取实况和离散档位。复制显示按物理 PnP 身份找到唯一内屏，自动刷新率仍要求独享显示源。滑杆释放或键盘操作完成时提交，以该面板的 `WmiSetBrightness` 调节，发送前重新核对实读前态与档位，成功后回读。手动调节不写入软件配置、配置档案或 Windows 电源计划字段。
- WMI 的 `Timeout` 及 `ReturnValue` 按 CIM `uint32` 的 `VT_I4` 表示传输。WMI 调用在全局硬件写锁外运行，IPC 和退出等待有 4 秒期限。已提交的 WMI 请求保持显示操作互斥直到停止报告未决，截止后只等待完成状态。自动刷新率保留尚未处理的工作。
- 方法明确拒绝且同一物理面板仍处于本次目标档位时才恢复。补偿发送前再核对该档位。方法准备失败、无法确认调用结果或外部亮度已经改变时均不发出补偿写入。
- 半同步 `ExecMethod` 以 `GetCallStatus` 的完成状态为准，微软文档写明它是该方法唯一返回信息的调用，调用成功时可以没有输出对象。完成状态成功而输出对象缺失按已执行处理，由回读确认；只有 `GetResultObject` 返回失败状态才报「读取 Windows 亮度写入结果失败」。
- 界面只显示三句结果说明：读取失败「无法读取内屏亮度」，调节失败「亮度没有调整成功」，写入被拒且恢复原亮度失败「亮度没有调整成功，恢复原亮度失败」。命令层以 `[display-brightness]` 把完整原因写入应用日志，界面不再显示状态码、WMI 术语和 `Caused by` 链。失败后这句提示保留到下一次调节成功，读取失败在下一次读取成功时清除。

文档依据：[Windows 亮度调节](https://support.microsoft.com/en-us/windows/hardware/display-graphics/change-display-brightness-and-color-in-windows) · [WMI 亮度读数与档位](https://learn.microsoft.com/en-us/windows/win32/wmicoreprov/wmimonitorbrightness) · [WmiSetBrightness](https://learn.microsoft.com/en-us/windows/win32/wmicoreprov/wmisetbrightness-method-in-class-wmimonitorbrightnessmethods) · [WMI 数值映射](https://learn.microsoft.com/en-us/windows/win32/wmisdk/numbers) · [WMI 完成状态](https://learn.microsoft.com/en-us/windows/win32/api/wbemcli/nf-wbemcli-iwbemcallresult-getcallstatus) · [WMI 输出对象](https://learn.microsoft.com/en-us/windows/win32/api/wbemcli/nf-wbemcli-iwbemcallresult-getresultobject) · [SetupAPI 显示设备接口](https://learn.microsoft.com/en-us/windows/win32/api/setupapi/nf-setupapi-setupdigetdeviceinterfacedetailw) · [外接显示器 DDC/CI 验证限制](https://learn.microsoft.com/en-us/windows/win32/api/highlevelmonitorconfigurationapi/nf-highlevelmonitorconfigurationapi-getmonitorcapabilities)

## 影响与验证

应用前端构建和 `cargo check` 通过。81 项显示相关 Rust 测试覆盖亮度事务、显示输出互斥、自动刷新工作延后和复制拓扑。38 项隔离浏览器检查通过，覆盖滑杆拖动与键盘、外接屏、错误回读、显示试用抢先进入及档案回归。

本机 Windows 11 只读探针使用生产面板定位、WMI 读取和方法预检代码，确认 0–100 的 101 个档位，且 WMI 接受写入方法的参数。

2026-12-02 真机拖动滑杆时报出「Windows 未返回亮度写入结果: 操作成功完成。 (0x00000000)」。该文案只能出自这一条路径：完成状态成功，但 `GetResultObject` 没有给出输出对象，`windows` 0.62.2 的绑定把「成功状态加空指针」包装成错误码为 S_OK 的错误。现已按上一节规则处理。改动后的真机写入未由代理验证，待拖动滑杆确认。

2026-12-02 报错呈现改为三句提示后：`cargo check`、`cargo build`、`npm run build` 通过；亮度域 Rust 测试 9 项通过，其中新增一项区分恢复失败与其余失败；`display.spec.mjs` 在独立端口运行 4 项通过。命令层的日志写入和提示选择没有自动化测试覆盖；界面只对「亮度没有调整成功」有检查，另两句未覆盖；真机也未验证。读取持续失败时每次轮询都会写一条警告日志。

## 备选方案

沿用原厂亮度策略会同时修改活动计划的 AC/DC 保存值。任意外接屏 DDC/CI 写入缺少实物验证。采用 Windows 内置屏亮度接口。
