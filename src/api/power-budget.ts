import { invoke } from "./client";
import type { PlatformPower } from "./hardware";

export interface BudgetCpuLimits {
  pl1W: number;
  pl2W: number;
}

export interface PowerBudgetRequest {
  cpu: BudgetCpuLimits | null;
  averageTargetW: number | null;
  gpuLimitMw: number | null;
}

export interface BudgetGpu {
  id: string;
  name: string;
  requestedMw: number | null;
  minMw: number | null;
  maxMw: number | null;
  enforcedMw: number | null;
}

export interface PowerBudgetView {
  acOnline: boolean | null;
  mode: number | null;
  cpu: BudgetCpuLimits | null;
  cpuIssue: string | null;
  cpuAccessDenied: boolean;
  gpu: BudgetGpu | null;
  gpuIssue: string | null;
  gpuAccessDenied: boolean;
  platform: PlatformPower;
  status: {
    sessionId: number | null;
    active: PowerBudgetRequest | null;
    stage: "idle" | "running" | "unreachable" | "recovery";
    detail: string | null;
    averageW: number | null;
    appliedCpu: BudgetCpuLimits | null;
    ownsPl1: boolean;
    ownsPl2: boolean;
  };
}

export interface PowerBudgetPreview {
  token: number;
  mode: number;
  cpuBefore: BudgetCpuLimits | null;
  gpuBeforeMw: number | null;
  gpuId: string | null;
  gpuName: string | null;
  request: PowerBudgetRequest;
}

export const readPowerBudget = () => invoke<PowerBudgetView>("read_power_budget");
export const previewPowerBudget = (request: PowerBudgetRequest) =>
  invoke<PowerBudgetPreview>("preview_power_budget", { request });
export const startPowerBudget = (token: number) => invoke<void>("start_power_budget", { token });
export const stopPowerBudget = (sessionId: number) => invoke<void>("stop_power_budget", { sessionId });
