# Agent Note: Windows 电源与设备策略

Status: implemented

## 问题

系统已有电源计划和网卡公开接口，页面仍以原厂能力声明作为使用条件。设备缺少厂商协议时，平台电源和电池校准缺少独立的 Windows 读数与操作引导。

## 决定

- 电源设置从电池主卡起步。充电保护与电池校准摘要并列，完整的电池报告随校准指引打开。主卡统一显示系统电量与供电状态，平台电源仅呈现适配器档位、关机深度节能和相关异常。
- Windows 计划与供电切换成对，Windows 定时节能与电池节能计划成对。共用的规则读取与保存事务继续由同一个组件持有。档案应用显示四个已保存的触发目标，既有启动与自动档案编辑和确认流程收进同一个弹窗。接口休眠与网卡策略并列，网卡卡片只显示关键读数，支持的完整字段在原有编辑器内呈现。窄窗保留阅读顺序并逐卡排列。
- 档案显示试用优先占用交互，等待确认或恢复时收起并禁用规则弹窗。已选草稿由卡片持有，启动档案的执行结果直接显示在卡片上。

- 外设接口按需休眠以 Windows 电源计划 GUID 为事实源。页面修改当前计划，档案按明确 GUID 存储。分电源来源检查设置权限，写后回读并仅重载仍活动的目标计划。原值先于写入持久化。移除 OEM 能力和推荐值。
- 「Windows 电源计划」把系统计划全部平铺为选择卡片，共用 Surface 卡片与覆盖式 Radio。计划区显示当前计划名称，启用项用绿色勾线标识（读屏名称为「当前启用」），待应用以文字标注。点选建立草稿，经「应用电源计划」确认后回读。只有一个计划时卡片禁用。
- 外设接口按需休眠卡片在读数区显示活动计划，插电与电池状态平分可用宽度，窄卡逐行对齐标签与状态。读数区随并排卡片高度伸展，更改与恢复集中在底部操作区。权限和读取问题继续在卡内反馈。
- 「更改外设休眠设置」在共享模态弹窗中编辑两种供电设置并预览差异。取消或活动计划修订变化时丢弃草稿，应用后回读卡片状态。
- 网络电源策略绑定 Windows 实际枚举的物理网卡与驱动支持的标准属性。复用现有预览、授权和恢复事务，移除 OEM 能力和关机唤醒注册表补丁。设备与字段验证贯穿读、写、恢复和档案。
- 网卡电源字段以实际作用命名。编辑、变更预览、恢复和档案使用同一前端字段名称，弹窗保留 Wake-on-LAN、ARP Offload 和 NS Offload 等术语并就地解释开关作用。
- 供电切换与定时节能使用已存在的 Windows 电源计划。复用供电与唤醒通知线程和电源计划写入入口，单个调度器决定 Windows 计划目标，定时规则退出时仅恢复本应用仍持有的值。原厂充电、性能和风扇档案的设备操作保留各自能力边界。
- 原厂适配器档位、关机深度节能和自动校准在设备提供对应能力时呈现。普通 Windows 设备可在电池主卡查看读数，在「校准指引」查看报告和对比校准前后的满充容量。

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
