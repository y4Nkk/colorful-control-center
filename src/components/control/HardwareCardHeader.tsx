import type { ReactNode } from "react";
import { formatParameter } from "../../lib/format-parameters";
import { HardwareArtwork, type HardwareKind } from "./HardwareArtwork";
import { TelemetryBackdrop } from "./TelemetryBackdrop";

type StageReading = { label: string; value: number | null; unit: "W" | "%"; status?: string };

function HardwareStageReading({ label, value, unit, status }: StageReading) {
  const reading = value != null && Number.isFinite(value) && value >= 0 ? value : null;
  const ratio = unit === "%";
  const meter = ratio && reading !== null;
  const [whole, fraction] = reading === null ? [status ?? "—"] : formatParameter(reading, "", ratio ? 0 : 1).split(".");
  return <output className="ccc-hardware-watermark ccc-mono"
    data-missing-status={reading === null && status ? "" : undefined}
    role={ratio ? meter ? "meter" : "img" : undefined}
    aria-label={ratio && !meter ? `${label}：暂无读数` : label}
    aria-valuemin={meter ? 0 : undefined} aria-valuemax={meter ? 100 : undefined}
    aria-valuenow={meter ? reading : undefined} aria-valuetext={meter ? `${whole}%` : undefined}>
    <span>{whole}</span>
    {fraction !== undefined && <span className="ccc-watermark-fraction">.{fraction}</span>}
    {reading !== null && <span className="ccc-watermark-unit"> {unit}</span>}
  </output>;
}

export function HardwareCardHeader({ kind, title, model, reading, children }: {
  kind: HardwareKind; title: string; model?: string; reading?: StageReading; children: ReactNode;
}) {
  return <header className="ccc-hardware-identity" data-kind={kind}>
    {kind !== "storage" && <TelemetryBackdrop />}
    {reading && <HardwareStageReading {...reading} />}
    <div className="ccc-hardware-description">
      <h3>{title}</h3>
      {model && <p>{model}</p>}
    </div>
    {kind !== "storage" && <div className="ccc-hardware-emblem"><HardwareArtwork kind={kind} /></div>}
    <div className="ccc-hardware-action">{children}</div>
  </header>;
}
