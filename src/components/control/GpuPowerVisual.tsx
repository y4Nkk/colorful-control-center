import { HardwareArtwork } from "./HardwareArtwork";

export function GpuPowerVisual({ label, enabled, automatic }: {
  label?: string; enabled: boolean | null; automatic: boolean | null;
}) {
  return <div className="ccc-gpu-power-visual" data-enabled={enabled === null ? "unknown" : enabled ? "on" : "off"}>
    <HardwareArtwork kind="gpu" />
    <div className="ccc-gpu-power-caption">
      {label && <span className="ccc-control-caption">{label}</span>}
      <strong className="ccc-gpu-power-state">{enabled === null ? "未知" : enabled ? "开启" : "关闭"}</strong>
      <span className="ccc-control-caption">自动关断 · <span className="ccc-gpu-automatic-state">{automatic === null ? "未知" : automatic ? "允许" : "关闭"}</span></span>
    </div>
  </div>;
}
