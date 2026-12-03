import { KeyboardLightingPreview } from "./KeyboardLightingPreview";

const whiteKeys = [{ color: { r: 255, g: 255, b: 255 }, enabled: true }];

export function KeyboardBacklightVisual({ level, maximum, enabled, label, showLevel }: {
  level: number | null; maximum: number; enabled: boolean | null; label: string; showLevel: boolean;
}) {
  const valid = level !== null && Number.isInteger(level) && level >= 0 && level <= maximum;
  const known = valid && enabled !== null;
  const retained = valid && enabled === false && level > 0 ? `保留 ${level} 级` : null;
  const value = !known ? "未读取" : enabled ? `${level} 级` : retained ? `已关闭 · ${retained}` : "已关闭";
  const readout = !known ? "—" : showLevel ? value : retained;
  return <div className="ccc-backlight-visual" role="img" aria-label={`${label}：${value}`}
    data-backlight-level={valid ? level : "unknown"} data-backlight-enabled={enabled ?? "unknown"}>
    <span className="ccc-control-caption">{label}</span>
    <KeyboardLightingPreview zones={whiteKeys} brightness={known ? enabled ? level : 0 : null} maximum={maximum} decorative />
    {readout && <strong className="ccc-mono">{readout}</strong>}
  </div>;
}
