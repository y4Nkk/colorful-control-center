import overview from "../../docs/screenshots/system-overview.png";
import cooling from "../../docs/screenshots/fan-curve.png";
import performance from "../../docs/screenshots/performance.png";
import lighting from "../../docs/screenshots/keyboard-lighting.png";
import power from "../../docs/screenshots/power.png";
import profiles from "../../docs/screenshots/profiles.png";
import devices from "../../docs/screenshots/device-configuration.png";
import batteries from "../../docs/screenshots/peripheral-battery.png";
import settings from "../../docs/screenshots/settings.png";
import { version } from "../../package.json";

export const name = "Colorful Control Center";
export { version };
export const repository = "https://github.com/y4Nkk/colorful-control-center";
export const links = {
  download: `${repository}/releases/latest`,
  checksum: `${repository}/releases/latest/download/SHA256SUMS.txt`,
  releaseNotes: `${repository}/blob/v${version}/CHANGELOG.md`,
  gettingStarted: `${repository}/blob/v${version}/docs/getting-started.md`,
  docs: `${repository}#文档`,
  support: `${repository}/blob/main/docs/acceptance-checklist.md`,
  feedback: `${repository}/issues/new/choose`,
  license: `${repository}/blob/main/LICENSE`,
};

export type Language = "zh-CN" | "en";
type Localized = { [key in Language]: string };

export const overviewShot = {
  image: overview, height: 820,
  alt: { "zh-CN": "概览中的性能模式，下方是 CPU 和 GPU 的实时功耗与温度趋势", en: "Overview in Performance mode with CPU and GPU power readings and temperature trends" },
};

export const views = [
  {
    id: "cooling", image: cooling, height: 960,
    title: { "zh-CN": "风扇曲线", en: "Fan curves" },
    description: { "zh-CN": "查看各路风扇转速，编辑温度对应的风扇强度。曲线先保存到本机，选用自定义模式时再写入受支持的固件。", en: "See live fan speeds and edit fan output at specific temperatures. Save a curve locally and select Custom mode to apply it on supported firmware." },
    alt: { "zh-CN": "深色风扇曲线编辑器，显示 CPU 与 GPU 转速和曲线点位", en: "Dark fan curve editor with CPU and GPU fan speeds and editable curve points" },
  },
  {
    id: "overview", ...overviewShot,
    title: { "zh-CN": "硬件监控", en: "Monitoring" },
    description: { "zh-CN": "并排查看 CPU 和 GPU 的温度、频率与利用率，回看近 5 分钟趋势，并检查风扇、内存和磁盘占用。", en: "Compare CPU and GPU temperature, frequency, and utilization. Review five-minute trends and check fans, memory, and disk usage." },
  },
  {
    id: "performance", image: performance, height: 1991,
    title: { "zh-CN": "性能调校", en: "Performance" },
    description: { "zh-CN": "查看预设、CPU 功耗与电压、GPU 频率和风扇转速。设备支持时可分配插电功耗。", en: "See presets, CPU power and voltage, GPU clocks, and fan speeds. Allocate power on supported hardware while plugged in." },
    alt: { "zh-CN": "性能与散热页的预设、CPU 与 GPU 调校和功耗分配", en: "Performance workspace with presets, CPU and GPU tuning, and power allocation" },
  },
  {
    id: "lighting", image: lighting, height: 1740,
    title: { "zh-CN": "键盘灯光", en: "Keyboard lighting" },
    description: { "zh-CN": "调整支持的分区或逐键 RGB、亮度和闲置关灯，在键盘示意图中预览灯区配色。", en: "Adjust supported zone or per-key RGB, brightness, and idle shutoff, with a keyboard preview of your lighting colors." },
    alt: { "zh-CN": "色轮及采用蓝、紫、粉三色的键盘背光预览", en: "Color wheel and keyboard preview with blue, purple, and pink backlighting" },
  },
  {
    id: "power", image: power, height: 1744,
    title: { "zh-CN": "电源与电池", en: "Power and battery" },
    description: { "zh-CN": "查看电量与充电状态，切换 Windows 电源计划，并在受支持的设备上配置充电范围和节能时段。", en: "Check charge status, switch Windows power plans, and configure charging ranges and energy-saving schedules on supported devices." },
    alt: { "zh-CN": "电池与充电主卡，下方显示电源计划、定时节能和档案应用", en: "Battery and charging at the top, followed by Windows plans, schedules, and profile rules" },
  },
  {
    id: "profiles", image: profiles, height: 1480,
    title: { "zh-CN": "配置档案", en: "Profiles" },
    description: { "zh-CN": "保存、导入或导出常用设置，应用前比较当前值与目标值。也可设置启动、插电、电池供电或唤醒规则。", en: "Save, import, or export settings, then compare current and target values before applying. Assign profiles to startup, AC, battery, or wake events." },
    alt: { "zh-CN": "内置与个人档案列表，以及安静办公档案的设置差异", en: "Built-in and personal profiles alongside the changes in the Quiet Office profile" },
  },
  {
    id: "devices", image: devices, height: 1484,
    title: { "zh-CN": "设备配置", en: "Device setup" },
    description: { "zh-CN": "管理内置屏幕的刷新率、主屏方向和设备支持的显卡模式。刷新率和屏幕方向更改可先试用 15 秒。", en: "Manage refresh rate, primary display orientation, and supported graphics modes. Try refresh-rate and orientation changes for 15 seconds." },
    alt: { "zh-CN": "内置屏幕、自动刷新率、显卡模式与输入设备设置", en: "Internal display, automatic refresh rate, graphics modes, and input controls" },
  },
  {
    id: "batteries", image: batteries, height: 650,
    title: { "zh-CN": "外设电量", en: "Peripheral batteries" },
    description: { "zh-CN": "查看受支持的蓝牙、2.4G 接收器和 USB 外设电量，识别充电与低电量状态。", en: "Check battery levels on supported Bluetooth, 2.4 GHz receiver, and USB peripherals, including charging and low-battery status." },
    alt: { "zh-CN": "鼠标电量 76%，USB 键盘正在充电，蓝牙耳机提示低电量", en: "A mouse at 76%, a USB keyboard charging, and a Bluetooth headset with a low-battery notice" },
  },
  {
    id: "settings", image: settings, height: 1060,
    title: { "zh-CN": "外观与托盘", en: "Appearance and tray" },
    description: { "zh-CN": "设置主题、界面缩放和窗口行为，从托盘快速切换受支持的模式、风扇设置或档案。", en: "Set your theme, interface scale, and window behavior. Use the tray to switch supported modes, fan settings, or profiles." },
    alt: { "zh-CN": "设置中的浅色、跟随系统和深色主题预览及窗口与托盘选项", en: "Light, system, and dark theme previews alongside window and tray preferences" },
  },
] satisfies { id: string; image: string; height: number; title: Localized; description: Localized; alt: Localized }[];

export const copy = {
  "zh-CN": {
    skip: "跳到主要内容", nav: "网站导航", otherLanguage: "EN", languageLabel: "Read in English",
    dark: "切换到深色主题", light: "切换到浅色主题",
    platform: "首个正式版 · Windows x64",
    tagline: "七彩虹游戏本的非官方控制台",
    description: "查看硬件实时状态，调整散热、性能、键盘灯光和充电设置，把常用组合保存为档案。",
    download: "下载 Windows x64", source: "GitHub 源码", demo: "桌面界面 · 模拟数据",
    showcase: "功能预览", previewTitle: "功能预览", original: "查看原图", galleryLabel: "选择工作区",
    compatibility: "设备支持", supportTitle: "先确认你的机型",
    hardware: "项目面向采用蓝天或联宝模具的七彩虹游戏本。开发基准机为将星 X15 AT 23，搭载 Intel Core i5-13500HX 和 GeForce RTX 4060 Laptop GPU。",
    capabilities: "可用功能随设备型号、固件和驱动变化。原厂控制需要对应的 InsydeDCHU 组件和驱动，部分 CPU 实时调校需要 PawnIO。",
    supportLink: "查看设备验收清单",
    install: "下载安装", installTitle: "在 Windows 上使用",
    installDetails: "从 GitHub Releases 下载最新稳定版的 x64 安装包。安装向导需要 .NET Framework 4.8.1，并可按需联网准备 WebView2。",
    verify: "SHA-256 校验文件", releaseNotes: "首发说明", gettingStarted: "安装与升级指南",
    installerPreview: "3.0.0 Windows 安装向导，显示示例安装位置和安装按钮",
    docs: "项目文档", feedback: "问题反馈", license: "GPL-3.0 许可证",
  },
  en: {
    skip: "Skip to content", nav: "Site navigation", otherLanguage: "简中", languageLabel: "切换到简体中文",
    dark: "Switch to dark theme", light: "Switch to light theme",
    platform: "First stable release · Windows x64",
    tagline: "An unofficial control center for Colorful gaming laptops",
    description: "Monitor your hardware, tune cooling and performance, set keyboard lighting and charging limits, and save your settings as profiles.",
    download: "Download for Windows x64", source: "Source on GitHub", demo: "Desktop preview · Simulated data",
    showcase: "Features", previewTitle: "Explore the workspaces", original: "View full-size image", galleryLabel: "Choose a workspace",
    compatibility: "Compatibility", supportTitle: "Check your laptop model",
    hardware: "Designed for Colorful gaming laptops based on Clevo or LCFC chassis. The reference laptop is the Colorful 将星 X15 AT 23 with an Intel Core i5-13500HX and a GeForce RTX 4060 Laptop GPU.",
    capabilities: "Available controls depend on the model, firmware, and drivers. OEM controls use matching InsydeDCHU components and drivers. Some live CPU tuning requires PawnIO.",
    supportLink: "View hardware acceptance checklist",
    install: "Download", installTitle: "Get started on Windows",
    installDetails: "Download the latest stable x64 installer from GitHub Releases. Setup requires .NET Framework 4.8.1 and can prepare WebView2 online if needed.",
    verify: "SHA-256 checksums", releaseNotes: "Release notes", gettingStarted: "Installation and upgrades (Chinese)",
    installerPreview: "The 3.0.0 Windows installer with an example destination and the Install button",
    docs: "Documentation", feedback: "Report an issue", license: "GPL-3.0 License",
  },
};
