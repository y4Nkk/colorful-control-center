import { useState, type ReactNode } from "react";
import type { KeyboardEffect, KeyboardZones, RgbColor } from "../../api/client";
import { SettingRow } from "../GroupCard";
import { Slider } from "../Slider";
import { Switch } from "../Switch";
import { Tabs } from "../Tabs";
import { KeyboardLightingCard } from "./KeyboardLightingCard";
import { KeyboardLightingPreview } from "./KeyboardLightingPreview";
import { LightingColorEditor } from "./LightingColorEditor";
import { LightingModeChoices, LightingWorkbench } from "./LightingWorkbench";
import { EFFECTS, KEYBOARD_ZONE_NAMES, usesZoneColors } from "./useKeyboardLighting";

const MAX_BRIGHTNESS = 4;
const EFFECT_OPTIONS = EFFECTS.map(item => ({ value: item.id, label: item.label }));

export function KeyboardEffectEditor({ effect, setEffect, allColor, setAllColor, zones, setZones, toggleZone,
  brightness, setBrightness, unavailable, disabled: busy, dirty, actions, children }: {
  effect: KeyboardEffect | null; setEffect: (effect: KeyboardEffect) => void;
  allColor: RgbColor; setAllColor: (color: RgbColor) => void;
  zones: KeyboardZones; setZones: (zones: KeyboardZones) => void;
  toggleZone: (index: number, enabled: boolean) => void;
  brightness: number; setBrightness: (brightness: number) => Promise<void> | undefined;
  unavailable: boolean; disabled: boolean; dirty: boolean;
  actions: ReactNode; children: ReactNode;
}) {
  const [selected, setSelected] = useState(0);
  const [previewBrightness, setPreviewBrightness] = useState<number | null>(null);
  const disabled = busy || unavailable;
  const zoned = usesZoneColors(effect);
  const solid = effect === "solid";
  const updateZone = (index: number, color: RgbColor) => {
    const next: KeyboardZones = [...zones];
    next[index] = { ...next[index], color };
    setZones(next);
  };
  const commitBrightness = async (value: number) => {
    setPreviewBrightness(value);
    try { await setBrightness(value); }
    finally { setPreviewBrightness(null); }
  };
  const preview = zoned ? zones : zones.map(() => ({ enabled: true, color: solid ? allColor : null }));
  const previewLevel = previewBrightness ?? brightness;
  const effectName = EFFECT_OPTIONS.find(option => option.value === effect)?.label;
  const editing = dirty || previewBrightness !== null;
  const description = effectName ? `${effectName}${editing ? "草稿预览" : "灯效预览"}` : "键盘预览";
  return <KeyboardLightingCard title="键盘灯光" description={description}
    level={unavailable ? null : previewLevel} actions={actions} preview={<KeyboardLightingPreview zones={preview}
    brightness={unavailable ? null : previewLevel} maximum={MAX_BRIGHTNESS} breathing={effect === "breath"}
    selected={zoned ? selected : undefined} />}>
    <LightingWorkbench modes={<LightingModeChoices label="灯效" value={effect ?? ""} options={EFFECT_OPTIONS}
      disabled={disabled} onChange={value => setEffect(value as KeyboardEffect)} />}
      settings={<>
        <div className="ccc-lighting-brightness">
          <div><span>亮度</span><span className="ccc-mono">{unavailable ? "—" : previewLevel === 0 ? "关闭" : `${previewLevel} 级`}</span></div>
          <Slider aria-label="亮度" aria-valuetext={unavailable ? "未上报" : previewLevel === 0 ? "关闭" : `${previewLevel} 级`}
            min={0} max={MAX_BRIGHTNESS} value={previewLevel} busy={busy} disabled={unavailable || !effect}
            onChange={setPreviewBrightness} onCommit={value => void commitBrightness(value)} onCancel={() => setPreviewBrightness(null)} />
        </div>
        {zoned && <div className="ccc-lighting-zone-editor">
          <Tabs label="编辑灯区" value={selected} onChange={setSelected} disabled={disabled} tabs={KEYBOARD_ZONE_NAMES.map((name, index) => {
            const label = `${name}开关`;
            return { value: index, label: name, content: <SettingRow label={label}>
              <Switch label={label} checked={zones[index].enabled} disabled={disabled} onChange={enabled => toggleZone(index, enabled)} />
            </SettingRow> };
          })} />
        </div>}
        {!zoned && !solid && effect && <span className="ccc-control-caption">固件配色</span>}
      </>}
      colors={zoned ? <LightingColorEditor label={`${KEYBOARD_ZONE_NAMES[selected]}颜色`} color={zones[selected].color}
        disabled={disabled} onChange={color => updateZone(selected, color)} />
        : solid && <LightingColorEditor label="键盘颜色" color={allColor} disabled={disabled} onChange={setAllColor} />} />
    {children}
  </KeyboardLightingCard>;
}
