import { Surface } from "../Surface";
import type { CpuPackagePower, HardwareCapacity, HardwareSnapshot, SystemInventory } from "../../api/client";
import { HardwareCardHeader } from "./HardwareCardHeader";
import { CapacityOverview } from "./CapacityOverview";
import { CpuParameters, GpuParameters } from "./HardwareParameters";
import { ProcessorReadings } from "./ProcessorReadings";

const CPU_POWER_STATUS = {
  sampling: "功耗采样中",
  notReported: "功耗未上报",
  readFailed: "功耗读取失败",
  unavailable: "暂无功耗读数",
} satisfies Record<Exclude<CpuPackagePower["kind"], "measured">, string>;

export function HardwareReadings({ live, samples, inventory, memoryCapacity, readingsCurrent }: {
  live: HardwareSnapshot | null; samples: readonly HardwareSnapshot[];
  inventory: SystemInventory | null; memoryCapacity: HardwareCapacity | null; readingsCurrent: boolean;
}) {
  const cpuIdentity = inventory?.cpu;
  const cpuPower = readingsCurrent && live ? live.cpuPackagePower : { kind: "unavailable" } as const;
  const cpuReading = cpuPower.kind === "measured"
    ? { value: cpuPower.watts }
    : { value: null, status: CPU_POWER_STATUS[cpuPower.kind] };
  return <div className="ccc-module-grid">
    <div className="ccc-module-grid" data-module-layout="readings">
      <Surface as="section" variant="card" className="ccc-sensor-group" data-palette="overview-cpu" aria-label="CPU 运行读数">
        <HardwareCardHeader kind="cpu" title="CPU" model={cpuIdentity?.name ?? "处理器型号未识别"}
          reading={{ label: "封装功耗", unit: "W", ...cpuReading }}>
          <CpuParameters cpu={cpuIdentity} live={live} />
        </HardwareCardHeader>
        <ProcessorReadings part="CPU" live={live} samples={samples} readingsCurrent={readingsCurrent} />
      </Surface>
      <Surface as="section" variant="card" className="ccc-sensor-group" data-palette="overview-gpu" aria-label="GPU 运行读数">
        <HardwareCardHeader kind="gpu" title="GPU" model={live?.nvidia?.name || "显卡型号未识别"}
          reading={{ label: "当前功耗", value: readingsCurrent ? live?.nvidia?.powerDrawW ?? null : null, unit: "W" }}>
          <GpuParameters live={live} readingsCurrent={readingsCurrent} />
        </HardwareCardHeader>
        <ProcessorReadings part="GPU" live={live} samples={samples} readingsCurrent={readingsCurrent} />
      </Surface>
    </div>
    <CapacityOverview inventory={inventory} memoryCapacity={memoryCapacity}
      reportedClockMhz={live?.oemMemory?.reportedClockMhz ?? null} referenceClockMhz={live?.oemMemory?.referenceClockMhz ?? null} />
  </div>;
}
