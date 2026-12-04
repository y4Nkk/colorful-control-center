import { useId, useState, type ReactNode } from "react";
import { CUSTOM_FAN_MODE, FAN_MODES, FAN_MODE_NOISELESS, NOISELESS_FAN_LABEL, PERFORMANCE_OPTION_LABELS,
  fanModeLabel, type FanModeRequest, type FanProfile } from "../../api/client";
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

type Pending = { request: FanModeRequest } | { choice: CoolingChoice; revision: string };

export function CoolingStrategy({ model, profile, active, curveAction }: {
  model: CoolingControl; profile: FanProfile | null; active: boolean; curveAction: ReactNode;
}) {
  const [pending, setPending] = useState<Pending | null>(null);
  const options = model.options.value;
  const custom = profile?.currentMode === CUSTOM_FAN_MODE;
  const software = !!profile?.software;
  const modes = FAN_MODES.filter(mode => profile?.availableModes.includes(mode.id));
  const control = !profile ? null : !model.readValid ? "状态未读取" : software ? "软件接管"
    : profile.selectedMode !== profile.currentMode ? `固件当前报告${fanModeLabel(profile.currentMode)}档`
    : modes.some(mode => mode.id === profile.selectedMode) ? null : fanModeLabel(profile.currentMode);
  const disabled = !model.readValid || !!profile?.blockedReason;
  const customBlock = profile?.customBlockedReason === profile?.curveReadError ? null : profile?.customBlockedReason;
  const optionsDisabled = !!model.options.error;
  const choiceBlocked = (choice: CoolingChoice) => !options || optionsDisabled || choiceDisabled(options, choice, custom, software || disabled);
  const quietChoice = options && optionChoice(options, "quietMode", true, custom);
  const quietLinked = !!quietChoice && !optionsDisabled && (options?.turboActive || custom && !!options?.quietFan) && !software;
  const quietDisabled = quietLinked && quietChoice && choiceBlocked(quietChoice);
  const canConfirm = pending && active && ("request" in pending
    ? profile && !disabled && pending.request.expectedRevision === profile.modeRevision &&
      (pending.request.mode !== CUSTOM_FAN_MODE || !profile.customBlockedReason && pending.request.customRevision === profile.custom?.revision)
    : options?.revision === pending.revision && !choiceBlocked(pending.choice));
  if (pending && !canConfirm) setPending(null);
  const choose = (choice: CoolingChoice) => {
    if (!options || model.busy || choiceBlocked(choice)) return;
    if (choice.confirm) setPending({ revision: options.revision, choice });
    else void model.apply(options.revision, choice.change);
  };
  const selectMode = (mode: number) => {
    if (mode === FAN_MODE_NOISELESS && quietLinked && quietChoice) choose(quietChoice);
    else {
      if (!profile?.modeRevision) return;
      const request = { mode, expectedRevision: profile.modeRevision, customRevision: mode === CUSTOM_FAN_MODE ? profile.custom?.revision ?? null : null };
      if (software) setPending({ request });
      else void model.setMode(request);
    }
  };
  const confirm = () => {
    if (!pending || !canConfirm || model.busy) return;
    setPending(null);
    if ("request" in pending) void model.setMode(pending.request);
    else void model.apply(pending.revision, pending.choice.change);
  };
  return <Surface as="section" variant="inset" className="ccc-cooling-strategy" aria-label="整机策略">
    {control && <p className="ccc-control-caption" role="status" aria-label="当前控制">{control}</p>}
    {profile && <div className="ccc-cooling-controls">
      <SettingRow className="ccc-cooling-mode" label="风扇模式" detail={(software && !disabled || customBlock) && <>
        {software && !disabled && <p className="ccc-control-caption">选择「自动」可停止当前的软件风扇曲线。</p>}
        {customBlock && <p className="ccc-control-caption">{customBlock}</p>}
      </>} field={
        <SegmentedControl label="风扇模式" balancedWrap value={software ? "" : String(profile.selectedMode)} disabled={disabled || !profile.modeRevision}
          busy={model.busy} onChange={value => selectMode(Number(value))}
          onReselect={value => { if (Number(value) === CUSTOM_FAN_MODE && profile.custom?.pending) selectMode(CUSTOM_FAN_MODE); }}
          options={modes.map(mode => ({
            value: String(mode.id), label: mode.label,
            tooltip: mode.id === CUSTOM_FAN_MODE && profile.custom?.pending ? "应用已保存的自定义曲线" : undefined,
            disabled: mode.id === CUSTOM_FAN_MODE && (!profile.custom || !!profile.customBlockedReason) ||
              mode.id === FAN_MODE_NOISELESS && !!quietDisabled,
          }))} />
      } />
      <FanOffset profile={profile} disabled={disabled} busy={model.busy} onCommit={model.setOffset} />
    </div>}
    {profile?.blockedReason && <p className="ccc-control-caption">{profile.blockedReason}</p>}
    {(options || curveAction) && <div className="ccc-cooling-footer">
      {options && <CoolingOptions options={options} busy={model.busy} disallowed={choiceBlocked}
        custom={custom} software={software} onChoice={choose} />}
      {curveAction && <div className="ccc-setting-control">{curveAction}</div>}
    </div>}
    {pending && canConfirm && <CoolingConfirmation pending={pending} custom={custom}
      busy={model.busy} onCancel={() => setPending(null)} onConfirm={confirm} />}
  </Surface>;
}

function FanOffset({ profile, disabled, busy, onCommit }: {
  profile: FanProfile; disabled: boolean; busy: boolean; onCommit: (value: number) => void | Promise<void>;
}) {
  const source = JSON.stringify([profile.currentMode, profile.offsetSlot, profile.offsetPct]);
  const offset = useFanEdit(source, profile.offsetPct ?? 0, onCommit);
  const description = useId();
  const detail = profile.offsetBlockedReason;
  const current = profile.offsetPct;
  const showDetail = detail && detail !== profile.blockedReason;
  return <div className="ccc-cooling-field">
    <ScaleSlider label="加速偏移" unit="%" min={0} max={100} magnetInterval={10} current={profile.offsetPct ?? 0} draft={offset.value}
      describedBy={showDetail ? description : undefined}
      unavailable={profile.offsetPct === null} disabled={disabled || profile.offsetBlockedReason !== null} busy={busy}
      onChange={value => offset.update(() => value)} onCommit={value => offset.commit(() => value)} onCancel={offset.cancel} />
    {showDetail && <p id={description} className="ccc-control-caption">{detail}</p>}
    {profile.offsetNeedsSave && !detail && current !== null && <Button variant="secondary" size="compact"
      disabled={disabled || busy} onClick={() => void onCommit(current)}>保存当前偏移</Button>}
  </div>;
}

function CoolingConfirmation({ pending, custom, busy, onCancel, onConfirm }: {
  pending: Pending; custom: boolean; busy: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const choice = "choice" in pending ? pending.choice : null;
  const change = choice?.change;
  const target = choice?.fanTarget === "quiet" ? NOISELESS_FAN_LABEL : choice?.fanTarget === "auto" ? "自动" : null;
  return <Dialog title="确认散热策略" width="narrow" open onClose={onCancel} actions={<>
    <Button variant="secondary" onClick={onCancel}>取消</Button>
    <Button disabled={busy} onClick={onConfirm}>确认应用</Button>
  </>}>
    {"request" in pending && <p>切换到「{fanModeLabel(pending.request.mode)}」会停止当前的软件风扇曲线。</p>}
    {target && <p>{custom ? "从自定义固件风扇曲线切换到" : "风扇切换到"}「{target}」。</p>}
    {change && (["turboFan", "dtt"] as const).map(key => change.values[key] !== null &&
      <p key={key}>{PERFORMANCE_OPTION_LABELS[key]} · {performanceState(change.values[key])}</p>)}
    {change?.quietFan === "entertainmentOn" && <p>记住娱乐档的寂静偏好。</p>}
    {change?.quietFan === "entertainmentOff" && <p>关闭娱乐档的寂静偏好。</p>}
  </Dialog>;
}
