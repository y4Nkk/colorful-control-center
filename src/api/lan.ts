import { invoke } from "./client";
export const LAN_POLICY_LABEL = "网络驱动策略";
export type LanField = "arpOffload" | "d0PacketCoalescing" | "selectiveSuspend" | "deviceSleepOnDisconnect" |
  "nsOffload" | "rsnRekeyOffload" | "wakeOnMagicPacket" | "wakeOnPattern";
export interface LanIdentity { instance: string; pnpId: string; driver: string }
export type LanTargets = Partial<Record<LanField, boolean>>;
export interface LanDevice { identity: LanIdentity; name: string; values: Record<LanField, boolean | null>; readIssue: string | null }
export interface LanProfile {
  revision: string; frame: { devices: LanDevice[] };
  initial: { identity: LanIdentity; fields: LanTargets }[];
  lastError: string | null; blockedReason: string | null;
}
export interface LanRequest { expectedRevision: string; deviceId: string; values: LanTargets }
export interface LanChange { field: LanField; before: boolean; target: boolean }
export interface LanPolicyTarget { devices: { identity: LanIdentity; name: string; values: LanTargets }[] }
export const readLanPolicy = () => invoke<LanProfile>("read_lan_policy");
export const previewLanPolicy = (request: LanRequest) => invoke<LanChange[]>("preview_lan_policy", { request });
export const applyLanPolicy = (request: LanRequest) => invoke<void>("apply_lan_policy", { request });
export const restoreLanPolicy = (expectedRevision: string, deviceId: string) =>
  invoke<void>("restore_lan_policy", { expectedRevision, deviceId });
