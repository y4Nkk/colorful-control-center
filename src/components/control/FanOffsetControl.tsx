import { useId, useState } from "react";
import { FAN_MODE_AUTO, FAN_MODE_FULL_SPEED, FAN_MODES, fanModeLabel, type FanOffsetResult, type FanProfile } from "../../api/client";
import { Button } from "../Button";
import { Dialog } from "../Dialog";
import { ScaleSlider } from "./ScaleSlider";
import type { CoolingControl } from "./useCoolingControl";
import { useFanEdit } from "./useFanEdit";

type Attempt = {
  result: FanOffsetResult;
  source: string;
  target: number;
};

function offsetSource(profile: FanProfile) {
  return JSON.stringify([profile.modeRevision, profile.currentMode, profile.offsetSlot, profile.offsetPct]);
}

export function FanOffsetControl({ profile, active, disabled, busy, onCommit }: {
  profile: FanProfile; active: boolean; disabled: boolean; busy: boolean; onCommit: CoolingControl["setOffset"];
}) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [switchTo, setSwitchTo] = useState<number | null>(null);
  const [measuring, setMeasuring] = useState(false);
  if (!active && attempt) setAttempt(null);
  const source = offsetSource(profile);
  const description = useId();
  const current = profile.offsetPct;
  const detail = profile.offsetBlockedReason;
  const showDetail = detail && detail !== profile.blockedReason;
  const submit = async (target: number, mode: number | null) => {
    if (current === null || mode !== null && !profile.modeRevision) return;
    setAttempt(null);
    setSwitchTo(null);
    setMeasuring(target > current);
    try {
      const change = mode !== null && profile.modeRevision ? { mode, expectedRevision: profile.modeRevision, customRevision: null } : null;
      const readback = await onCommit(target, change);
      if (!readback?.fan) return;
      const { result, fan } = readback;
      const applied = result.kind === "applied";
      const selected = applied ? mode ?? profile.selectedMode : profile.selectedMode;
      const pct = applied && mode !== FAN_MODE_FULL_SPEED ? target : current;
      if (fan.offsetSlot === profile.offsetSlot && fan.offsetPct === pct && fan.selectedMode === selected) {
        setAttempt({ result, target, source: offsetSource(fan) });
      }
    } finally { setMeasuring(false); }
  };
  const offset = useFanEdit(source, current ?? 0, target => submit(target, null));
  const feedback = active && attempt?.source === source ? attempt : null;
  const alternatives = feedback?.result.kind === "unreached" && feedback.result.canTryMode && !disabled && !detail && profile.modeRevision
    ? FAN_MODES.filter(({ id }) => (id === FAN_MODE_AUTO || id === FAN_MODE_FULL_SPEED) && id !== profile.selectedMode && profile.availableModes.includes(id)) : [];
  if (switchTo !== null && !alternatives.some(mode => mode.id === switchTo)) setSwitchTo(null);
  return <div className="ccc-cooling-field">
    <ScaleSlider label="加速偏移" unit="%" min={0} max={100} magnetInterval={10} current={current ?? 0} draft={offset.value}
      describedBy={showDetail ? description : undefined} unavailable={current === null} disabled={disabled || detail !== null} busy={busy}
      onChange={value => offset.update(() => value)} onCommit={value => offset.commit(() => value)} onCancel={offset.cancel} />
    {showDetail && <p id={description} className="ccc-control-caption">{detail}</p>}
    {measuring && <p role="status" className="ccc-control-caption">正在核对各路风扇的实际转速，可能需要 1 分钟。全部达标后会提前结束。</p>}
    {feedback && <p role="status" className="ccc-control-caption">{feedback.result.message}</p>}
    {alternatives.map(mode => <Button key={mode.id} size="compact" variant="secondary" disabled={busy}
      onClick={() => setSwitchTo(mode.id)}>尝试{mode.label}档</Button>)}
    {profile.offsetNeedsSave && !detail && current !== null && <Button variant="secondary" size="compact"
      disabled={disabled || busy} onClick={() => void submit(current, null)}>保存当前偏移</Button>}
    {switchTo !== null && feedback && <Dialog open title="确认切档提速" width="narrow" onClose={() => setSwitchTo(null)} actions={<>
      <Button variant="secondary" onClick={() => setSwitchTo(null)}>取消</Button>
      <Button disabled={busy} onClick={() => void submit(feedback.target, switchTo)}>切换并验证转速</Button>
    </>}>
      <p>从「{fanModeLabel(profile.selectedMode)}」切换到「{fanModeLabel(switchTo)}」，
        {switchTo === FAN_MODE_FULL_SPEED ? "风扇将以全速运行。" : `同时设置 ${feedback.target}% 偏移。`}
        以切换前的实测转速为基准核对本次目标，未达标时恢复原档位和偏移。</p>
    </Dialog>}
  </div>;
}
