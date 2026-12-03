import type { MultiZoneValues, RgbColor } from "../../api/client";
import { hexOf } from "../../lib/color";
import { ColorSwatch } from "../ColorSwatch";
import { SettingRow } from "../GroupCard";
import { SegmentedControl } from "../SegmentedControl";
import { Switch } from "../Switch";
import { LightingColorEditor } from "./LightingColorEditor";
import { LightingModeChoices, LightingWorkbench } from "./LightingWorkbench";
import { ScaleSlider } from "./ScaleSlider";
import { MULTI_ZONE_MODES } from "./multizone-values";

export function MultiZoneEditor({ current, draft, disabled, colorTarget, onColorTarget, onChange, onApply }: {
  current: MultiZoneValues; draft: MultiZoneValues; disabled: boolean; colorTarget: string;
  onColorTarget: (target: string) => void; onChange: (draft: MultiZoneValues) => void; onApply: (patch: Partial<MultiZoneValues>) => void;
}) {
  const update = (patch: Partial<MultiZoneValues>) => onChange({ ...draft, ...patch });
  return <LightingWorkbench modes={<LightingModeChoices label="多区键盘模式" value={String(current.mode)} options={MULTI_ZONE_MODES}
    disabled={disabled} onChange={mode => onApply({ mode: Number(mode) })} />}
    settings={<>
      <SettingRow label="分区灯光"><Switch label="多区键盘灯开关" checked={current.enabled} disabled={disabled}
        onChange={enabled => onApply({ enabled })} /></SettingRow>
      <ScaleSlider label="多区亮度" unit="级" min={1} max={4} current={current.brightness} draft={draft.brightness}
        disabled={disabled} onChange={brightness => update({ brightness })} />
      <ScaleSlider label="多区速度" unit="级" min={1} max={3} current={current.speed} draft={draft.speed}
        disabled={disabled || draft.mode === 1} onChange={speed => update({ speed })} />
    </>}
    colors={draft.mode === 1 ? <MultiZoneColorEditor draft={draft} disabled={disabled} target={colorTarget} onTarget={onColorTarget} onChange={update} />
      : <p className="ccc-control-caption">此灯效使用固件配色。切换到静态分区后可编辑颜色预设。</p>} />;
}

function MultiZoneColorEditor({ draft, disabled, target, onTarget, onChange }: {
  draft: MultiZoneValues; disabled: boolean; target: string; onTarget: (value: string) => void; onChange: (patch: Partial<MultiZoneValues>) => void;
}) {
  const options = draft.zones.map((color, index) => ({
    value: String(index), label: `第${index + 1}区`, color,
    update: (color: RgbColor) => {
      const zones = [...draft.zones] as MultiZoneValues["zones"];
      zones[index] = color;
      onChange({ zones });
    },
  }));
  if (draft.lightBar) options.push({ value: "lightBar", label: "灯条区", color: draft.lightBar, update: lightBar => onChange({ lightBar }) });
  if (draft.cover) options.push({ value: "cover", label: "顶盖区", color: draft.cover, update: cover => onChange({ cover }) });
  const selected = options.find(item => item.value === target) ?? options[0];
  return <>
    <SegmentedControl label="编辑多区灯区" value={selected.value} disabled={disabled} onChange={onTarget} balancedWrap
      options={options.map(item => ({ value: item.value, tooltip: hexOf(item.color).toUpperCase(),
        label: <span className="ccc-lighting-color-target"><ColorSwatch color={item.color} />{item.label}</span> }))} />
    <LightingColorEditor label={`${selected.label}颜色`} color={selected.color} disabled={disabled} onChange={selected.update} />
  </>;
}
