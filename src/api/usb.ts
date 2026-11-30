import { invoke } from "./client";
export const USB_POLICY_LABEL = "外设接口按需休眠";
export interface UsbTargets { ac: boolean | null; dc: boolean | null }
export interface UsbPlan extends UsbTargets { id: string }
export interface UsbPolicyTarget { plans: UsbPlan[] }
export interface UsbProfile {
  revision: string; planName: string; activeValues: UsbTargets;
  acBlockedReason: string | null; dcBlockedReason: string | null;
  initial: { id: string; name: string; values: UsbTargets }[];
  restoreBlockedReason: string | null;
}
export const readUsbPolicy = (): Promise<UsbProfile> => invoke("read_usb_policy");
export const applyUsbPolicy = (expectedRevision: string, values: UsbTargets): Promise<void> =>
  invoke("apply_usb_policy", { request: { expectedRevision, values } });
export const restoreUsbPolicy = (expectedRevision: string): Promise<void> =>
  invoke("restore_usb_policy", { expectedRevision });
