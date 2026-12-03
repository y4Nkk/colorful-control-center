import { OEM_POWER_MODES, type BudgetGpu, type BudgetCpuLimits, type PowerBudgetView, type PowerBudgetRequest } from "../../api/client";
import { CPU_PL_MIN, CPU_PL_MAX } from "../control/usePowerControl";
import { allocationRange, lockAllocation, moveAllocation, type AllocationRange, type PowerAllocation } from "./power-budget-allocation";

export interface BudgetDraft {
  cpu: BudgetCpuLimits | null;
  average: string | null;
  averageScale: { min: number; max: number; initial: number } | null;
  gpu: { id: string; watts: string } | null;
  allocation: PowerAllocation | null;
}

export const emptyBudget: BudgetDraft = { cpu: null, average: "", averageScale: null, gpu: null, allocation: null };
export const budgetModeName = (mode: number) => OEM_POWER_MODES[mode] ?? "未知模式";
export const wattsFromMw = (value: number) => `${value / 1000} W`;

export type WritableGpu = BudgetGpu & { minMw: number; maxMw: number; requestedMw: number };

export function gpuHasRange(gpu: BudgetGpu | null | undefined): gpu is WritableGpu {
  if (!gpu?.id.trim() || gpu.minMw == null || gpu.maxMw == null || gpu.requestedMw == null) return false;
  return [gpu.minMw, gpu.maxMw, gpu.requestedMw].every(Number.isSafeInteger)
    && gpu.minMw > 0 && gpu.minMw < gpu.maxMw && gpu.maxMw < 0xffffffff
    && gpu.minMw <= gpu.requestedMw && gpu.requestedMw <= gpu.maxMw;
}

export function cpuDraftFrom(cpu: BudgetCpuLimits | null): BudgetCpuLimits | null {
  if (!cpu || !Number.isFinite(cpu.pl1W) || !Number.isFinite(cpu.pl2W) || cpu.pl1W <= 0 || cpu.pl1W > cpu.pl2W) return null;
  const editable = (watts: number) => Math.max(CPU_PL_MIN, Math.min(CPU_PL_MAX, Math.floor(watts)));
  return { pl1W: editable(cpu.pl1W), pl2W: editable(cpu.pl2W) };
}

export function milliwatts(input: string) {
  if (!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(input)) return null;
  const [whole, fraction = ""] = input.split(".");
  const value = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function draftAllocation(view: PowerBudgetView | null, draft: BudgetDraft) {
  const { cpu, gpu, allocation } = draft;
  if (!view || !cpu || !gpu || !cpuDraftFrom(view.cpu) || view.cpuIssue || view.cpuAccessDenied
    || !gpuHasRange(view.gpu) || view.gpuIssue || view.gpuAccessDenied || gpu.id !== view.gpu.id || connectionIssue(view)) return null;
  const gpuMw = milliwatts(gpu.watts);
  if (gpuMw === null || gpuMw < view.gpu.minMw || gpuMw > view.gpu.maxMw) return null;
  const value = lockAllocation(cpu.pl1W, gpuMw, gpu.id);
  if (!value || (allocation && (allocation.gpuId !== value.gpuId || allocation.totalMw !== value.totalMw))) return null;
  const range = allocationRange(allocation ?? value, view.gpu, CPU_PL_MIN, Math.min(CPU_PL_MAX, cpu.pl2W));
  return range && cpu.pl1W >= range.minCpuW && cpu.pl1W <= range.maxCpuW ? { value, range } : null;
}

export function changeBudgetLimit(draft: BudgetDraft, range: AllocationRange | null, side: "cpu" | "gpu", value: number): Partial<BudgetDraft> | null {
  const { cpu, gpu } = draft;
  if (draft.allocation) {
    const pair = range && moveAllocation(range, side, value);
    return pair && cpu && gpu ? { cpu: { ...cpu, pl1W: pair.pl1W }, gpu: { ...gpu, watts: String(pair.gpuMw / 1000) } } : null;
  }
  if (side === "cpu") return cpu ? { cpu: { pl1W: value, pl2W: Math.max(cpu.pl2W, value) } } : null;
  return gpu ? { gpu: { ...gpu, watts: String(value / 1000) } } : null;
}

export function initialAverageScale(view: PowerBudgetView) {
  const gpu = view.gpu;
  const deviceW = (view.cpu?.pl2W ?? 0) + (gpu?.maxMw ?? gpu?.enforcedMw ?? 0) / 1000;
  const measuredW = view.platform.kind === "measured" && !platformIssue(view) ? view.platform.watts : 0;
  const upperW = Math.max(1, measuredW, Number.isFinite(deviceW) ? deviceW : 0);
  const rounded = Math.ceil(upperW / 10) * 10;
  return { min: 0.1, max: Number.isFinite(rounded) ? rounded : upperW, initial: measuredW || 0.1 };
}

export function connectionIssue(view: PowerBudgetView) {
  if (view.acOnline === null) return "无法确认交流供电状态。";
  if (!view.acOnline) return "连接电源后可启用功耗分配。";
  if (view.mode === null || !OEM_POWER_MODES[view.mode]) return "无法确认当前原厂模式。";
  return null;
}

export function platformIssue(view: PowerBudgetView) {
  switch (view.platform.kind) {
    case "sampling": return "正在采样整机平台功耗。";
    case "accessDenied": return "读取整机平台功耗需要访问权限。";
    case "unavailable": return "此机型暂未提供整机平台功耗。";
    case "measured": return Number.isFinite(view.platform.watts) && view.platform.watts > 0 ? null : "整机平台功耗读数无效。";
  }
}

type DraftResult = { request: PowerBudgetRequest | null; issue: string | null };
export function reviewDraft(view: PowerBudgetView | null, draft: BudgetDraft): DraftResult {
  const invalid = (issue: string | null): DraftResult => ({ request: null, issue });
  if (!view || (!draft.cpu && !draft.gpu) || view.status.stage !== "idle") return invalid(null);
  const offline = connectionIssue(view);
  if (offline) return invalid(offline);
  if (draft.cpu && (!cpuDraftFrom(view.cpu) || view.cpuIssue || view.cpuAccessDenied)) return invalid(view.cpuIssue ?? "无法读取 CPU 即时上限。");
  if (draft.cpu && (draft.cpu.pl1W < CPU_PL_MIN || draft.cpu.pl2W > CPU_PL_MAX || draft.cpu.pl1W > draft.cpu.pl2W
    || !Number.isFinite(draft.cpu.pl1W) || !Number.isFinite(draft.cpu.pl2W)))
    return invalid(`CPU 上限须为 ${CPU_PL_MIN}–${CPU_PL_MAX} W，短时上限须大于或等于持续上限。`);
  if (draft.cpu && draft.average === null) return invalid("请输入有效的整机平均功耗目标。");
  const averageTargetW = draft.cpu && draft.average !== "" ? Number(draft.average) : null;
  if (averageTargetW !== null) {
    if (!Number.isFinite(averageTargetW) || averageTargetW <= 0) return invalid("整机平均目标须大于 0 W。");
    const issue = platformIssue(view);
    if (issue) return invalid(issue);
  }
  const gpuLimitMw = draft.gpu ? milliwatts(draft.gpu.watts) : null;
  if (draft.gpu) {
    const gpu = view.gpu;
    if (draft.gpu.id !== gpu?.id) return invalid("显卡已变化，请重新选择 GPU 功耗上限。");
    if (!gpuHasRange(gpu) || view.gpuIssue || view.gpuAccessDenied) return invalid(view.gpuIssue ?? "显卡当前无法设置独立功耗上限。");
    if (gpuLimitMw === null || gpuLimitMw < gpu.minMw || gpuLimitMw > gpu.maxMw)
      return invalid(`GPU 上限须在 ${wattsFromMw(gpu.minMw)} 至 ${wattsFromMw(gpu.maxMw)} 之间，最多三位小数。`);
  }
  if (draft.allocation && !draftAllocation(view, draft)) return invalid("当前设备范围已变化，请解除合计锁定后重新调整。");
  return { request: { cpu: draft.cpu, averageTargetW, gpuLimitMw }, issue: null };
}

export function reviewIdentity(view: PowerBudgetView | null, draft: BudgetDraft) {
  return JSON.stringify([draft, view?.acOnline, view?.mode, view?.status.sessionId,
    draft.cpu && [view?.cpu?.pl1W, view?.cpu?.pl2W, view?.cpuIssue, view?.cpuAccessDenied, draft.average && view?.platform.kind],
    draft.gpu && [view?.gpu?.id, view?.gpu?.requestedMw, view?.gpu?.minMw, view?.gpu?.maxMw, view?.gpuIssue, view?.gpuAccessDenied]]);
}
