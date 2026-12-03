import { useId, useState, type ReactNode } from "react";
import { CUSTOM_FAN_MODE, FAN_MODES, FAN_MODE_NOISELESS, NOISELESS_FAN_LABEL, PERFORMANCE_OPTION_LABELS,
  fanModeLabel, type FanProfile } from "../../api/client";
import { Button } from "../Button";
import { Dialog } from "../Dialog";
import { SettingRow } from "../GroupCard";
import { SegmentedControl } from "../SegmentedControl";
import { Surface } from "../Surface";
import { CoolingOptions } from "./CoolingOptions";
import { choiceDisabled, optionChoice, type CoolingChoice } from "./cooling-choice";
import { performanceState } from "./format";
import { ScaleSlider } from "./ScaleSlider";
import type { CoolingControl } from "./useCoolingControl";
import { useFanEdit } from "./useFanEdit";

type Pending = { source: string } & ({ choice: CoolingChoice } | { mode: number } | { offset: number });

export function CoolingStrategy({ model, profile, active, revision, curveAction }: {
  model: CoolingControl; profile: FanProfile; active: boolean; revision: number; curveAction: ReactNode;
}) {
  const [pending, setPending] = useState<Pending | null>(null);
  const options = model.options.value;
  const custom = profile.currentMode === CUSTOM_FAN_MODE;
  const software = !!profile.software;
  const modes = FAN_MODES.filter(mode => profile.availableModes.includes(mode.id));
  const control = !model.readValid ? "状态未读取" : software ? "软件接管"
    : profile.selectedMode !== profile.currentMode ? `固件当前报告${fanModeLabel(profile.currentMode)}档`
    : modes.some(mode => mode.id === profile.selectedMode) ? null : fanModeLabel(profile.currentMode);
  const disabled = !model.readValid || !!profile.blockedReason;
  const optionsDisabled = disabled || !!model.options.error;
  const quietChoice = options && optionChoice(options, "quietMode", true, custom);
  const quietLinked = !!quietChoice && (options?.turboActive || custom && !!options?.quietFan) && !software;
  const quietDisabled = options === null || !!model.options.error ||
    !!(quietLinked && quietChoice && choiceDisabled(options, quietChoice, custom, software));
  const source = JSON.stringify([revision, profile, options?.revision, options?.blockedReason, optionsDisabled]);
  if (pending && (!active || pending.source !== source)) setPending(null);
  const choose = (choice: CoolingChoice) => {
    if (!options || optionsDisabled || model.busy || choiceDisabled(options, choice, custom, software)) return;
    if (choice.confirm) setPending({ source, choice });
    else void model.apply(options.revision, choice.change);
  };
  const selectMode = (mode: number) => {
    if (mode === FAN_MODE_NOISELESS && quietLinked && quietChoice) choose(quietChoice);
    else if (software) setPending({ source, mode });
    else void model.setMode(mode);
  };
  const selectOffset = (value: number) => {
    if (profile.currentMode === FAN_MODE_NOISELESS && profile.offsetPct !== null && value > profile.offsetPct) {
      setPending({ source, offset: value });
    } else {
      return model.setOffset(value, false);
    }
  };
  const confirm = (allowModeChange: boolean) => {
    if (!pending || pending.source !== source || model.busy) return;
    setPending(null);
    if ("offset" in pending) void model.setOffset(pending.offset, allowModeChange);
    else if ("mode" in pending) void model.setMode(pending.mode);
    else if (options) void model.apply(options.revision, pending.choice.change);
  };
  return <Surface as="section" variant="inset" className="ccc-cooling-strategy" aria-label="整机策略">
    {control && <p className="ccc-control-caption" role="status" aria-label="当前控制">{control}</p>}
    <div className="ccc-cooling-controls">
      <SettingRow className="ccc-cooling-mode" label="风扇模式" detail={(software && !disabled || profile.customBlockedReason) && <>
        {software && !disabled && <p className="ccc-control-caption">选择「自动」可停止当前的软件风扇曲线。</p>}
        {profile.customBlockedReason && <p className="ccc-control-caption">{profile.customBlockedReason}</p>}
      </>} field={
        <SegmentedControl label="风扇模式" balancedWrap value={software ? "" : String(profile.selectedMode)} disabled={disabled}
          busy={model.busy} onChange={value => selectMode(Number(value))}
          onReselect={value => { if (Number(value) === CUSTOM_FAN_MODE && profile.custom?.pending) selectMode(CUSTOM_FAN_MODE); }}
          options={modes.map(mode => ({
            value: String(mode.id), label: mode.label,
            tooltip: mode.id === CUSTOM_FAN_MODE && profile.custom?.pending ? "应用已保存的自定义曲线" : undefined,
            disabled: mode.id === CUSTOM_FAN_MODE && (!profile.custom || !!profile.customBlockedReason) ||
              mode.id === FAN_MODE_NOISELESS && quietDisabled,
          }))} />
      } />
      <FanOffset profile={profile} disabled={disabled} busy={model.busy} onCommit={selectOffset} />
    </div>
    {profile.blockedReason && <p className="ccc-control-caption">{profile.blockedReason}</p>}
    {(options || curveAction) && <div className="ccc-cooling-footer">
      {options && <CoolingOptions options={options} busy={model.busy} disabled={optionsDisabled}
        custom={custom} software={software} onChoice={choose} />}
      {curveAction && <div className="ccc-setting-control">{curveAction}</div>}
    </div>}
    {pending && active && pending.source === source && !disabled && <CoolingConfirmation pending={pending} custom={custom}
      busy={model.busy} onCancel={() => setPending(null)} onConfirm={confirm} />}
  </Surface>;
}

function FanOffset({ profile, disabled, busy, onCommit }: {
  profile: FanProfile; disabled: boolean; busy: boolean; onCommit: (value: number) => void | Promise<void>;
}) {
  const source = JSON.stringify([profile.currentMode, profile.offsetSlot, profile.offsetPct]);
  const offset = useFanEdit(source, profile.offsetPct ?? 0, onCommit);
  const description = useId();
  const detail = profile.offsetBlockedReason || (profile.currentMode === FAN_MODE_NOISELESS
    ? "调高偏移时会核对实际转速。" : null);
  const showDetail = detail && detail !== profile.blockedReason;
  return <div className="ccc-cooling-field">
    <ScaleSlider label="加速偏移" unit="%" min={0} max={100} magnetInterval={10} current={profile.offsetPct ?? 0} draft={offset.value}
      describedBy={showDetail ? description : undefined}
      unavailable={profile.offsetPct === null} disabled={disabled || profile.offsetBlockedReason !== null} busy={busy}
      onChange={value => offset.update(() => value)} onCommit={value => offset.commit(() => value)} onCancel={offset.cancel} />
    {showDetail && <p id={description} className="ccc-control-caption">{detail}</p>}
  </div>;
}

function CoolingConfirmation({ pending, custom, busy, onCancel, onConfirm }: {
  pending: Pending; custom: boolean; busy: boolean; onCancel: () => void; onConfirm: (allowModeChange: boolean) => void;
}) {
  if ("offset" in pending) return <Dialog title="确认寂静档提速" width="narrow" open onClose={onCancel} actions={<>
    <Button variant="secondary" onClick={onCancel}>取消</Button>
    <Button variant="secondary" disabled={busy} onClick={() => onConfirm(false)}>仅尝试寂静档</Button>
    <Button disabled={busy} onClick={() => onConfirm(true)}>允许切档提速</Button>
  </>}>
    <p>将偏移提高到 {pending.offset}%。先在寂静档核对转速。若无法提速，允许切档后会依次尝试自动和全速。</p>
  </Dialog>;
  const choice = "choice" in pending ? pending.choice : null;
  const change = choice?.change;
  const target = choice?.fanTarget === "quiet" ? NOISELESS_FAN_LABEL : choice?.fanTarget === "auto" ? "自动" : null;
  return <Dialog title="确认散热策略" width="narrow" open onClose={onCancel} actions={<>
    <Button variant="secondary" onClick={onCancel}>取消</Button>
    <Button disabled={busy} onClick={() => onConfirm(false)}>确认应用</Button>
  </>}>
    {"mode" in pending && <p>切换到「{fanModeLabel(pending.mode)}」会停止当前的软件风扇曲线。</p>}
    {target && <p>{custom ? "从自定义固件风扇曲线切换到" : "风扇切换到"}「{target}」。</p>}
    {change && (["turboFan", "dtt"] as const).map(key => change.values[key] !== null &&
      <p key={key}>{PERFORMANCE_OPTION_LABELS[key]} · {performanceState(change.values[key])}</p>)}
    {change?.quietFan === "entertainmentOn" && <p>记住娱乐档的寂静偏好。</p>}
    {change?.quietFan === "entertainmentOff" && <p>关闭娱乐档的寂静偏好。</p>}
  </Dialog>;
}
