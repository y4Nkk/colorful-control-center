import type { ReactNode } from "react";
import { useTuningReadings } from "../../app/useHardwareHistory";
import { DetailsDialog } from "../DetailsDialog";
import { HardwareArtwork } from "./HardwareArtwork";
import { TelemetryBackdrop } from "./TelemetryBackdrop";

type TuningKind = "cpu" | "gpu";
const labels = {
  cpu: { frequency: "实时活跃频率", power: "实时封装功耗" },
  gpu: { frequency: "实时核心频率", power: "实时功耗" },
};
const formats = {
  MHz: new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 }),
  W: new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 }),
};

interface TuningHardware {
  kind: TuningKind;
  active: boolean;
  hardwareName: string | null;
  gpuId?: string | null;
}

export function TuningPanelHeader({ kind, active, title, hardwareName, gpuId, detailsTitle, children }:
  TuningHardware & { title: string; detailsTitle: string; children: ReactNode }) {
  return <header className="ccc-tuning-stage" data-palette={`overview-${kind}`}>
    <TelemetryBackdrop />
    <div className="ccc-tuning-heading">
      <h2 className="ccc-panel-title">{title}</h2>
      <DetailsDialog title={detailsTitle}>{children}</DetailsDialog>
    </div>
    <div className="ccc-tuning-stage-copy">
      <p className="ccc-control-caption">{hardwareName?.trim() || "型号未读取"}</p>
      <TuningLiveReadings kind={kind} active={active} hardwareName={hardwareName} gpuId={gpuId} />
    </div>
    <div className="ccc-tuning-art"><HardwareArtwork kind={kind} /></div>
  </header>;
}

function TuningLiveReadings({ kind, active, hardwareName, gpuId = null }: TuningHardware) {
  const { frequencyMhz, powerW } = useTuningReadings(active, kind, hardwareName, gpuId);
  const { frequency, power } = labels[kind];
  return <div className="ccc-tuning-readings">
    <TuningLiveReading label={frequency} value={frequencyMhz} unit="MHz" />
    <TuningLiveReading label={power} value={powerW} unit="W" />
  </div>;
}

function TuningLiveReading({ label, value, unit }: { label: string; value: number | null; unit: keyof typeof formats }) {
  return <div className="ccc-tuning-reading" role="group" aria-label={label}>
    <span className="ccc-tuning-reading-label">{label}</span>
    <span className="ccc-tuning-reading-value ccc-mono">
      <strong>{value === null ? "—" : formats[unit].format(value)}</strong>
      {value !== null && <>{" "}<small>{unit}</small></>}
    </span>
  </div>;
}
