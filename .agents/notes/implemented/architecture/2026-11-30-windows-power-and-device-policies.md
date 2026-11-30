# Agent Note: Windows 电源与设备策略

Status: implemented

## 问题

系统已有电源计划和网卡公开接口，页面仍以原厂能力声明作为使用条件。设备缺少厂商协议时，平台电源和电池校准缺少独立的 Windows 读数与操作引导。

## 决定

- 外设接口按需休眠以 Windows 电源计划 GUID 为事实源。页面修改当前计划，档案按明确 GUID 存储。分电源来源检查设置权限，写后回读并仅重载仍活动的目标计划。原值先于写入持久化。移除 OEM 能力和推荐值。
- 网络电源策略绑定 Windows 实际枚举的物理网卡与驱动支持的标准属性。复用现有预览、授权和恢复事务，移除 OEM 能力和关机唤醒注册表补丁。设备与字段验证贯穿读、写、恢复和档案。
- 供电切换与定时节能使用已存在的 Windows 电源计划。复用供电与唤醒通知线程和电源计划写入入口，单个调度器决定 Windows 计划目标，定时规则退出时仅恢复本应用仍持有的值。原厂充电、性能和风扇档案的设备操作保留各自能力边界。
- 平台供电和电池健康独立显示 Windows 电源状态与系统报告。原厂适配器档位、关机深度节能和自动校准只在设备提供对应能力时呈现。无设备能力时提供实读数据和校准引导。

## 来源

- [Windows 电源计划](https://learn.microsoft.com/en-us/windows/win32/power/power-policy-settings) · [设置访问检查](https://learn.microsoft.com/en-us/windows/win32/api/powrprof/nf-powrprof-powersettingaccesscheck) · [保存直流电源设置](https://learn.microsoft.com/en-us/windows/win32/api/powersetting/nf-powersetting-powerwritedcvalueindex)
- [Windows 网卡电源管理](https://learn.microsoft.com/en-us/powershell/module/netadapter/set-netadapterpowermanagement) · [关机唤醒限制](https://learn.microsoft.com/en-us/troubleshoot/windows-client/setup-upgrade-and-drivers/wake-on-lan-feature)
- [网卡驱动报告的字段语义](https://learn.microsoft.com/en-us/windows/win32/fwp/wmi/netadaptercimprov/msft-netadapterpowermanagementsettingdata)
- [供电通知](https://learn.microsoft.com/en-us/windows/win32/power/power-setting-guids) · [电池报告](https://learn.microsoft.com/en-us/windows/apps/develop/devices-sensors/get-battery-info) · [电池驱动请求](https://learn.microsoft.com/en-us/windows/win32/api/batclass/nc-batclass-bclass_set_information_callback)

## 影响与验证

- 定时节能规则按本地星期与时间判定，跨午夜属于开始日。变更节能目标时保留上一次成功接管的计划，直到确认切换。时段结束或退出时，仅恢复仍在使用的自动计划。校准中及并行的自动档案或原厂供电模式禁止接管系统计划。
- 当前 USB 档案只接受计划 GUID，网卡档案只接受驱动标识与已支持的布尔字段。原厂网卡的历史恢复记录保存在原路径，现有代码使用新记录。
- Windows 只读探测成功读取自定义活动计划、电池设计及满充容量，并枚举到三张 Windows 标记为物理网卡的设备。网卡设置提供程序按接口描述未返回可读实例，按连接名查询返回 Windows 错误 31。
- 95 项隔离 Rust 用例、69 项模拟界面用例和网卡脚本夹具通过。脚本夹具覆盖按唯一接口描述读取、将实际返回的对象传给批量写入，以及驱动未启用电源管理的情况。

## 风险

- 网卡应用可能短时断网，Windows 或驱动可以限制读取与写入。真机网卡写入、外设休眠与实际供电通知需要各自的设备验收。

## 备选方案

- 使用原厂能力门槛或注册表补丁管理 Windows 设置会重复判断权限，选择系统接口。
