const MW_PER_W = 1000;

export interface PowerAllocation {
  readonly gpuId: string;
  readonly totalMw: number;
}

export interface AllocationRange extends PowerAllocation {
  readonly minCpuW: number;
  readonly maxCpuW: number;
  readonly minGpuMw: number;
  readonly maxGpuMw: number;
}

interface GpuBounds {
  id: string;
  minMw: number | null;
  maxMw: number | null;
}

function validGpuMw(value: number | null): value is number {
  return value !== null && Number.isSafeInteger(value) && value > 0 && value < 0xffffffff;
}

export function lockAllocation(pl1W: number, gpuMw: number, gpuId: string): PowerAllocation | null {
  if (!gpuId.trim() || !Number.isSafeInteger(pl1W) || pl1W <= 0 || !validGpuMw(gpuMw)) return null;
  const totalMw = pl1W * MW_PER_W + gpuMw;
  return Number.isSafeInteger(totalMw) ? { gpuId, totalMw } : null;
}

export function allocationRange(lock: PowerAllocation, gpu: GpuBounds | null,
  cpuMinW: number, cpuMaxW: number): AllocationRange | null {
  if (!gpu || gpu.id !== lock.gpuId || !validGpuMw(gpu.minMw) || !validGpuMw(gpu.maxMw)
    || gpu.minMw > gpu.maxMw || !Number.isSafeInteger(lock.totalMw) || lock.totalMw <= 0
    || !Number.isFinite(cpuMinW) || !Number.isFinite(cpuMaxW) || cpuMinW <= 0) return null;

  const minCpuW = Math.ceil(Math.max(cpuMinW, (lock.totalMw - gpu.maxMw) / MW_PER_W));
  const maxCpuW = Math.floor(Math.min(cpuMaxW, (lock.totalMw - gpu.minMw) / MW_PER_W));
  if (minCpuW > maxCpuW) return null;

  // GPU 的两个端点直接取 CPU 网格的补数，保留锁定时的毫瓦余数。
  const minGpuMw = lock.totalMw - maxCpuW * MW_PER_W;
  const maxGpuMw = lock.totalMw - minCpuW * MW_PER_W;
  return { ...lock, minCpuW, maxCpuW, minGpuMw, maxGpuMw };
}

export function moveAllocation(range: AllocationRange, side: "cpu" | "gpu", value: number):
  { pl1W: number; gpuMw: number } | null {
  if (!Number.isFinite(value)) return null;
  if (side === "cpu") {
    const pl1W = Math.floor(Math.max(range.minCpuW, Math.min(range.maxCpuW, value)));
    return { pl1W, gpuMw: range.totalMw - pl1W * MW_PER_W };
  }
  const wantedMw = Math.max(range.minGpuMw, Math.min(range.maxGpuMw, value));
  const steps = Math.floor((wantedMw - range.minGpuMw) / MW_PER_W);
  const gpuMw = range.minGpuMw + steps * MW_PER_W;
  return { pl1W: (range.totalMw - gpuMw) / MW_PER_W, gpuMw };
}
