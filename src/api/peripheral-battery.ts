import { invoke } from "./client";

export interface PeripheralBatteryDevice {
  id: string;
  name: string;
  connection: "bluetooth" | "receiver" | "usb";
  battery: { status: "measured"; percent: number; charging: boolean | null }
    | { status: "unavailable"; reason: string };
}

export interface PeripheralBatterySnapshot {
  devices: PeripheralBatteryDevice[];
  warnings: string[];
}

export const readPeripheralBatteries = () => invoke<PeripheralBatterySnapshot>("read_peripheral_batteries");
