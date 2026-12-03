import { OEM_POWER_MODES } from "../../api/client";
import { Icon } from "../Icon";
import { presetModeArtwork } from "../control/ModeArtwork";
import { PresetArtwork, PresetBackdrop } from "../control/PresetArtwork";

function ModePanel({ label, mode, linked }: { label: string; mode: number | null | undefined; linked?: boolean }) {
  const artwork = presetModeArtwork(mode ?? undefined);
  return <div className="ccc-profile-mode" data-preset-palette={artwork?.palette} role="group" aria-label={label}>
    <PresetBackdrop mode={mode ?? undefined} />
    <div className="ccc-profile-mode-label">
      <span className="ccc-control-caption">{label}</span>
      {linked && <span className="ccc-control-caption">包含原厂模式联动</span>}
    </div>
    <strong>{mode == null ? "未读取" : OEM_POWER_MODES[mode] ?? "未知"}</strong>
    <PresetArtwork mode={mode ?? undefined} active={false} />
  </div>;
}

export function ProfileModeComparison({ before, target, linked }: { before: number | null | undefined; target: number; linked: boolean }) {
  return <div className="ccc-profile-mode-comparison" role="group" aria-label="原厂模式变化">
    <ModePanel label="当前原厂模式" mode={before} />
    <Icon name="arrow-right" className="ccc-profile-mode-arrow" />
    <ModePanel label="目标原厂模式" mode={target} linked={linked} />
  </div>;
}
