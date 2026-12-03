import type { LanField } from "../../api/client";
export const LAN_FIELDS: Record<LanField, { label: string; detail: string }> = {
  selectiveSuspend: {
    label: "网卡按需休眠",
    detail: "网卡空闲时进入低功耗状态。",
  },
  deviceSleepOnDisconnect: {
    label: "网卡断线休眠",
    detail: "网络连接断开时让网卡省电，重新连接后恢复。",
  },
  wakeOnMagicPacket: {
    label: "网络唤醒（Wake-on-LAN）",
    detail: "其他设备可发送专用唤醒包（Magic Packet），唤醒睡眠中的电脑。",
  },
  wakeOnPattern: {
    label: "按数据包规则唤醒（Pattern Match）",
    detail: "网卡收到符合唤醒规则的普通网络数据包时，可以唤醒电脑。",
  },
  arpOffload: {
    label: "IPv4 地址应答（ARP Offload）",
    detail: "电脑睡眠时，网卡代为回答其他设备对本机 IPv4 地址的查询。",
  },
  nsOffload: {
    label: "IPv6 地址应答（NS Offload）",
    detail: "电脑睡眠时，网卡代为回答其他设备对本机 IPv6 地址的查询。",
  },
  d0PacketCoalescing: {
    label: "数据包合并（Packet Coalescing）",
    detail: "网卡将部分广播和组播数据包攒到一起再交给系统，减少打断处理器的次数。",
  },
  rsnRekeyOffload: {
    label: "睡眠时更新 Wi-Fi 密钥（GTK）",
    detail: "电脑睡眠时，由无线网卡更新连接所用的组密钥。",
  },
};
export const lanState = (value: boolean) => value ? "开启" : "关闭";
