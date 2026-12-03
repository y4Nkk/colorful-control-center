import { useState } from "react";
import { ColorSwatch } from "../ColorSwatch";
import { SettingRow } from "../GroupCard";
import { SegmentedControl } from "../SegmentedControl";
import { Select } from "../Select";
import type { PerkeyPattern, RgbColor } from "../../api/client";
import { hexOf } from "../../lib/color";
import { WAVE_DIRECTIONS, SNAKE_DIRECTIONS } from "../../lib/perkey-pattern";
import { LightingColorEditor } from "./LightingColorEditor";

type EditorProps = {
  pattern: PerkeyPattern; current: PerkeyPattern; advanced: boolean; disabled: boolean;
  onApply: (value: PerkeyPattern) => void;
};

export function PerkeyPatternEditor({ pattern, current, advanced, disabled, onApply }: EditorProps) {
  const p = pattern;
  if (p.kind === "static" || current.kind !== p.kind) return null;
  const customizable = advanced || !["wave", "snake", "random", "scan"].includes(p.kind);
  const custom = "color" in p ? p.color !== null : p.colors !== null;
  const toggle = (enabled: boolean) => {
    if (current.kind === "scan") onApply({ ...current, colors: enabled ? [{ r: 0, g: 100, b: 255 }, { r: 255, g: 80, b: 0 }] : null });
    else if (current.kind !== "fn") onApply({ ...current, color: enabled ? { r: 0, g: 100, b: 255 } : null });
  };
  return <div className="ccc-perkey-options">
    {current.kind === "ripple" && <SettingRow label="按键响应方式">
      <Select label="按键响应方式" size="compact" value={current.reactive ? "reactive" : "ripple"} disabled={disabled}
        options={[{ value: "ripple", label: "扩散涟漪" }, { value: "reactive", label: "单键响应" }]}
        onChange={value => onApply({ ...current, reactive: value === "reactive" })} />
    </SettingRow>}
    {customizable && p.kind !== "fn" && <SettingRow label="动态配色">
      <Select label="动态配色" size="compact" value={custom ? "custom" : "rainbow"} disabled={disabled}
        options={[{ value: "rainbow", label: "多彩" }, { value: "custom", label: p.kind === "scan" ? "自定义双色" : "自定义颜色" }]}
        onChange={value => toggle(value === "custom")} />
    </SettingRow>}
    {(current.kind === "wave" || current.kind === "snake") && advanced && <SettingRow label="灯效方向">
      <Select label="灯效方向" size="compact" value={String(current.direction)} disabled={disabled}
        options={(current.kind === "wave" ? WAVE_DIRECTIONS : SNAKE_DIRECTIONS).map((label, i) => ({ value: String(i), label }))}
        onChange={value => onApply({ ...current, direction: Number(value) })} />
    </SettingRow>}
  </div>;
}

export function PerkeyPatternColors({ pattern, current, disabled, onChange }: Pick<EditorProps, "pattern" | "current" | "disabled"> & {
  onChange: (value: PerkeyPattern) => void;
}) {
  if (pattern.kind !== current.kind) return null;
  if (pattern.kind === "scan" && pattern.colors) return <PerkeyScanColors colors={pattern.colors} disabled={disabled}
    onChange={colors => onChange({ ...pattern, colors })} />;
  if ("color" in pattern && pattern.color) return <>
    <LightingColorEditor label="灯效颜色" color={pattern.color} disabled={disabled} onChange={color => onChange({ ...pattern, color })} />
    <p className="ccc-control-caption">自定义灯效颜色需为非黑色。</p>
  </>;
  return <p className="ccc-control-caption">此灯效使用预设配色。</p>;
}

const SCAN_LABELS = ["扫描颜色 1", "扫描颜色 2"] as const;

function PerkeyScanColors({ colors, disabled, onChange }: {
  colors: [RgbColor, RgbColor]; disabled: boolean; onChange: (colors: [RgbColor, RgbColor]) => void;
}) {
  const [selected, setSelected] = useState<0 | 1>(0);
  return <>
    <SegmentedControl label="扫描配色" value={String(selected)} disabled={disabled} onChange={value => setSelected(value === "0" ? 0 : 1)}
      options={SCAN_LABELS.map((label, index) => ({ value: String(index), tooltip: hexOf(colors[index]).toUpperCase(),
        label: <span className="ccc-lighting-color-target"><ColorSwatch color={colors[index]} />{label}</span> }))} />
    <LightingColorEditor label={SCAN_LABELS[selected]} color={colors[selected]} disabled={disabled}
      onChange={color => onChange(selected === 0 ? [color, colors[1]] : [colors[0], color])} />
    <p className="ccc-control-caption">双色不能同时为黑色。</p>
  </>;
}
