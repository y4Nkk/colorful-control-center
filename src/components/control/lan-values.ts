import type { LanField } from "../../api/client";
export const LAN_FIELDS: Record<LanField, string> = {
  selectiveSuspend: "网卡按需休眠", deviceSleepOnDisconnect: "断开连接时休眠",
  wakeOnMagicPacket: "魔术包唤醒", wakeOnPattern: "匹配网络数据时唤醒",
  arpOffload: "地址解析卸载", nsOffload: "邻居发现卸载",
  d0PacketCoalescing: "合并网络数据包", rsnRekeyOffload: "无线密钥更新卸载",
};
export const lanState = (value: boolean) => value ? "开启" : "关闭";
