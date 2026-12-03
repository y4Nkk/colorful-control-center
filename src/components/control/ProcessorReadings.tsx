import { useCallback } from "react";
import type { HardwareSnapshot } from "../../api/client";
import { CPU_READING_MAX_AGE_MS, freshCpuReading } from "../../app/useHardwareHistory";
import { MetricReadout } from "./MetricReadout";
import { SensorTemperature } from "./SensorTemperature";

const HIGH_TEMPERATURE = 95;

function validFrequency(mhz: number | null | undefined): number | null {
  return mhz != null && Number.isFinite(mhz) && mhz >= 0 ? mhz : null;
}

const processors = {
  CPU: {
    fan: "cpu",
    temperature: (sample: HardwareSnapshot) => sample.fan.cpu.tempC,
    utilization: (sample: HardwareSnapshot) => freshCpuReading(sample)?.valuePct ?? null,
    frequency: (sample: HardwareSnapshot) => validFrequency(freshCpuReading(sample)?.clockMhz),
  },
  GPU: {
    fan: "gpu1",
    temperature: (sample: HardwareSnapshot) => sample.nvidia?.tempC ?? null,
    utilization: (sample: HardwareSnapshot) => sample.nvidia?.utilizationPct ?? null,
    frequency: (sample: HardwareSnapshot) => validFrequency(sample.nvidia?.graphicsClockMhz),
  },
} as const;

function recentCpuFrequency(live: HardwareSnapshot, samples: readonly HardwareSnapshot[]): number | null {
  if (!freshCpuReading(live)) return null;
  for (let index = samples.length - 1; index >= 0; index--) {
    const reading = freshCpuReading(samples[index]);
    if (!reading || live.sampledAtMs - reading.sampledAtMs > CPU_READING_MAX_AGE_MS) break;
    const frequency = validFrequency(reading.clockMhz);
    if (frequency !== null) return frequency;
  }
  return null;
}

function lastGpuUuid(samples: readonly HardwareSnapshot[]): string | undefined {
  for (let index = samples.length - 1; index >= 0; index--) {
    const gpu = samples[index].nvidia;
    if (gpu) return gpu.deviceUuid;
  }
}

export function ProcessorReadings({ part, live, samples, readingsCurrent }: {
  part: keyof typeof processors;
  live: HardwareSnapshot | null;
  samples: readonly HardwareSnapshot[];
  readingsCurrent: boolean;
}) {
  const processor = processors[part];
  const current = part === "GPU" && !readingsCurrent ? null : live;
  const temperature = current ? processor.temperature(current) : null;
  const measuredFrequency = current ? processor.frequency(current) : null;
  const frequency = measuredFrequency ?? (live && part === "CPU" && readingsCurrent ? recentCpuFrequency(live, samples) : null);
  const fan = current?.fan[processor.fan].dutyPct ?? null;
  const strength = fan != null && fan >= 0 && fan <= 100 ? fan : null;
  const usage = current ? processor.utilization(current) : null;
  const gpuUuid = part === "GPU" ? live?.nvidia?.deviceUuid ?? lastGpuUuid(samples) : undefined;
  const readTemperature = useCallback((sample: HardwareSnapshot) =>
    part === "GPU" && sample.nvidia?.deviceUuid !== gpuUuid ? null : processor.temperature(sample),
  [part, gpuUuid, processor]);

  return <>
    <div className="ccc-overview-metrics">
      <div className="ccc-processor-metrics">
        <MetricReadout compact label="当前温度" ariaLabel={`${part} 当前温度`} value={temperature} unit="°C"
          alertAt={HIGH_TEMPERATURE} />
        <MetricReadout compact label={part === "CPU" ? "活跃频率" : "当前频率"} value={frequency} unit="MHz" />
        <MetricReadout compact label="风扇强度" value={strength} unit="%" />
      </div>
    </div>
    <div className="ccc-overview-charts">
      <div className="ccc-overview-utilization">
        <MetricReadout ratioShape="arc" label="利用率" ariaLabel={`${part} 利用率`}
          value={usage} maximum={100} unit="%" />
      </div>
      <SensorTemperature label={part} samples={samples} read={readTemperature} />
    </div>
  </>;
}
