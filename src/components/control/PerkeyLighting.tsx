import { Loading } from "../Loading";
import { Switch } from "../Switch";
import { Tooltip } from "../Tooltip";
import { ConfigurationAction } from "../ConfigurationAction";
import { hexOf } from "../../lib/color";
import { ScaleSlider } from "./ScaleSlider";
import { PerkeyColors, PerkeyKeycaps, PerkeyKeycapTools, usePerkeyKeycapEditor } from "./PerkeyKeycaps";
import { PerkeyPatternColors, PerkeyPatternEditor } from "./PerkeyPatternEditor";
import { PerkeyPatternArtwork } from "./PerkeyPatternArtwork";
import { KeyboardLightingCard } from "./KeyboardLightingCard";
import { LightingModeChoices, LightingWorkbench } from "./LightingWorkbench";
import { PERKEY_NAMES, perkeySummary } from "../../lib/perkey-pattern";
import type { usePerkeyLighting } from "./usePerkeyLighting";
import type { PerkeyPattern, PerkeyProfile, PerkeyValues } from "../../api/client";

type PerkeyModel = ReturnType<typeof usePerkeyLighting>;

export function PerkeyLighting({ model }: { model: PerkeyModel }) {
  const { profile, draft, busy } = model;
  const keys = usePerkeyKeycapEditor(draft?.pattern.kind === "static" ? profile?.device ?? null : null);
  const level = draft?.enabled ? draft.brightness : 0;
  return <KeyboardLightingCard title="逐键 RGB" level={profile && draft ? level : undefined}
    description={profile && draft && <>{PERKEY_NAMES[draft.pattern.kind]} · <span>{model.dirty ? "草稿预览" : "键盘预览"}</span></>}
    preview={profile && draft && (draft.pattern.kind === "static" ? <PerkeyKeycaps colors={draft.pattern.colors}
      layout={keys.layout} selected={keys.selected} matrix={keys.matrix} select={keys.select} level={level} disabled={busy} />
      : <PerkeyPatternArtwork device={profile.device} values={draft} />)}
    actions={profile && <Switch label="逐键灯光开关" checked={profile.current.enabled} disabled={busy}
      onChange={enabled => void model.change({ enabled })} />}>
    {model.error && <p className="ccc-control-error" role="alert">{model.error}</p>}
    {profile?.reactiveError && <p className="ccc-control-error" role="alert">{profile.reactiveError}</p>}
    {profile && draft ? <PerkeyControls profile={profile} draft={draft} model={model} keys={keys} />
      : !model.error && <Loading label="正在读取…" />}
  </KeyboardLightingCard>;
}

function PerkeyControls({ profile, draft, model, keys }: {
  profile: PerkeyProfile; draft: PerkeyValues; model: PerkeyModel; keys: ReturnType<typeof usePerkeyKeycapEditor>;
}) {
  const { current } = profile;
  const { pattern } = draft;
  const disabled = model.busy;
  const eventPattern = ["ripple", "fn", "fade"].includes(pattern.kind);
  const patternProps = { pattern, current: current.pattern, disabled };
  const editPattern = (pattern: PerkeyPattern) => model.setDraft({ ...draft, pattern });
  const changeMode = (kind: string) => {
    const preset = profile.presets.find(item => item.kind === kind);
    if (preset && current.pattern.kind !== kind) void model.change({ pattern: preset });
  };
  const before = perkeySummary(current), after = perkeySummary(draft);
  return <>
    <LightingWorkbench modes={<LightingModeChoices label="逐键灯效" value={pattern.kind} disabled={disabled}
      options={profile.presets.map(preset => ({ value: preset.kind, label: PERKEY_NAMES[preset.kind] }))} onChange={changeMode} />}
      settings={<>
        <ScaleSlider label="逐键亮度" unit="级" min={0} max={4} current={current.brightness} draft={draft.brightness} disabled={disabled}
          onChange={brightness => model.setDraft({ ...draft, brightness })} />
        {pattern.kind !== "static" && pattern.kind !== "fn" && <ScaleSlider label="灯效速度" unit="档" min={1} max={3}
          current={current.speed + 1} draft={draft.speed + 1} disabled={disabled} onChange={speed => model.setDraft({ ...draft, speed: speed - 1 })} />}
        {pattern.kind === "static" ? <PerkeyKeycapTools editor={keys} count={pattern.colors.length} disabled={disabled} />
          : <PerkeyPatternEditor {...patternProps} advanced={profile.device.newEffects} onApply={pattern => void model.change({ pattern })} />}
        {eventPattern && profile.reactiveRunning && <p className="ccc-control-caption" role="status">按键响应运行中</p>}
      </>}
      colors={pattern.kind === "static" ? <PerkeyColors colors={pattern.colors} editor={keys} disabled={disabled}
        onChange={colors => editPattern({ kind: "static", colors })} /> : <PerkeyPatternColors {...patternProps} onChange={editPattern} />} />
    <ConfigurationAction label="逐键 RGB" applyLabel="应用逐键灯效参数" revision={JSON.stringify(model.request)}
      disabled={disabled || !model.dirty || !model.request} onConfirm={model.apply}>
      {before !== after && <p>{before} → {after}</p>}
      <PerkeyColorPreview current={current.pattern} target={pattern} />
      {eventPattern && <p className="ccc-control-caption">按键响应在应用运行时生效。</p>}
    </ConfigurationAction>
    <ConfigurationAction label="逐键 RGB" revision={profile.revision} restore disabled={disabled || !profile.canRestore}
      onConfirm={model.restore}><p>恢复首次修改前的灯效、亮度、速度与逐键颜色。</p></ConfigurationAction>
  </>;
}

function PerkeyColorPreview({ current, target }: { current: PerkeyPattern; target: PerkeyPattern }) {
  if (target.kind !== "static") return target.kind === "scan" && target.colors
    ? <p>扫描色 · {target.colors.map(hexOf).join(" / ")}</p> : null;
  const colors = target.colors.map(hexOf);
  const changed = colors.map((color, index) => current.kind !== "static" || !current.colors[index] || color !== hexOf(current.colors[index]));
  return <div className="ccc-perkey-color-preview">
    <p>{changed.filter(Boolean).length} 个灯位的颜色将更新</p>
    <svg viewBox={`0 0 200 ${Math.ceil(colors.length / 20) * 10}`} role="img" aria-label="逐键灯位目标颜色">
      {colors.map((color, index) => <Tooltip key={index} content={color}>
        <rect x={index % 20 * 10} y={Math.floor(index / 20) * 10}
          width="8" height="8" rx="2" fill={color} opacity={changed[index] ? 1 : .28} />
      </Tooltip>)}
    </svg>
  </div>;
}
