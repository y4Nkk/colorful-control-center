import { useEffect, useId, useRef, useState } from "react";
import { applyWindowsPowerPlan, readWindowsPowerPlans, type WindowsPowerPlan } from "../../api/client";
import { Button } from "../Button";
import { ConfigurationAction } from "../ConfigurationAction";
import { Loading } from "../Loading";
import { Radio } from "../Radio";
import { Surface } from "../Surface";
import { GroupCard } from "../GroupCard";
import { useDeviceSettings } from "./useDeviceSettings";

const TITLE = "Windows 电源计划";
const PICKER = "选择计划";
const ACTIVE = "当前启用";
const PENDING = "待应用";
const planName = (plan: WindowsPowerPlan) => plan.name.trim() || plan.id;
type Draft = { revision: string; id: string } | "stale" | null;

function useWindowsPlanProfile(active: boolean, revision: number, onPlanChanged: () => void) {
  const state = useDeviceSettings(readWindowsPowerPlans, active, revision, 5000);
  const { loaded, refresh } = state;
  const activeId = state.profile?.activeId ?? null;
  const lastRead = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!active || !loaded || lastRead.current === activeId) return;
    const previous = lastRead.current;
    lastRead.current = activeId;
    if (previous !== undefined) onPlanChanged();
  }, [active, activeId, loaded, onPlanChanged]);
  useEffect(() => {
    if (!active) return;
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [active, refresh]);
  return state;
}

function PlanCard({ plan, name, active, pending, checked, disabled, group, onChoose }: {
  plan: WindowsPowerPlan; name: string; active: boolean; pending: boolean;
  checked: boolean; disabled: boolean; group: string; onChoose: (id: string) => void;
}) {
  return <Surface as="label" variant="inset" className="ccc-windows-plan">
    <Radio appearance="overlay" name={group} checked={checked} disabled={disabled} onChange={() => onChoose(plan.id)} />
    <span className="ccc-windows-plan-body">
      <span className="ccc-settings-label">{name}</span>
      {pending && <span className="ccc-control-caption" role="status">{PENDING}</span>}
    </span>
    {active && <svg className="ccc-windows-plan-mark" viewBox="0 0 24 24" fill="none"
      role="img" aria-label={ACTIVE} focusable="false">
      <path d="m5 12 4 4L19 6"
        stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>}
  </Surface>;
}

export function WindowsPowerPlans({ active, revision, onPlanChanged }: {
  active: boolean; revision: number; onPlanChanged: () => void;
}) {
  const { profile, busy, loaded, error, run, reread } = useWindowsPlanProfile(active, revision, onPlanChanged);
  const group = useId();
  const [draft, setDraft] = useState<Draft>(null);
  const selection = draft === "stale" ? null : draft;
  const stale = selection !== null && selection.revision !== profile?.revision;
  if (stale) setDraft("stale");
  const plans = profile?.plans ?? [];
  const current = plans.find(plan => plan.id === profile?.activeId);
  const target = !stale && selection ? plans.find(plan => plan.id === selection.id) : undefined;
  const locked = !active || busy || !profile || !!profile.blockedReason;
  const nameCounts = new Map<string, number>();
  for (const plan of plans) {
    const name = planName(plan);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  const label = (plan: WindowsPowerPlan) => (nameCounts.get(planName(plan)) ?? 0) > 1
    ? `${planName(plan)} · ${plan.id}` : planName(plan);
  const choose = (id: string) => setDraft(profile && id !== current?.id ? { revision: profile.revision, id } : null);

  const apply = async (id: string) => {
    if (!profile || locked) return;
    await run(async () => {
      await applyWindowsPowerPlan(profile.revision, id);
      setDraft(null);
    }, "Windows 电源计划已切换");
  };

  return <GroupCard title={TITLE}
    actions={<Button icon="refresh" variant="ghost" size="icon-compact" aria-label={`重新读取 ${TITLE}`} disabled={busy}
      onClick={() => { setDraft(null); reread(); }} />}>
    {!loaded ? <Loading label="正在读取电源计划…" /> : profile && plans.length > 0 && <fieldset className="ccc-windows-plan-options" aria-label={PICKER}>
      <legend className="ccc-settings-label">{current ? <>当前计划 <strong>{planName(current)}</strong></> : PICKER}</legend>
      {plans.map(plan => <PlanCard key={plan.id} plan={plan} name={label(plan)} group={group}
        active={plan.id === current?.id} pending={plan.id === target?.id}
        checked={plan.id === (target?.id ?? current?.id)} disabled={locked || plans.length < 2} onChoose={choose} />)}
    </fieldset>}
    {profile && target && <ConfigurationAction label={TITLE} applyLabel="应用电源计划" revision={profile.revision}
      disabled={locked} onConfirm={() => apply(target.id)} />}
    {profile && !profile.blockedReason && plans.length === 1 && <p className="ccc-control-caption">Windows 目前只提供一个电源计划。</p>}
    {profile && !profile.blockedReason && plans.length === 0 && <p className="ccc-control-caption">Windows 未提供可切换的电源计划。</p>}
    {profile?.blockedReason && <p className="ccc-control-caption">{profile.blockedReason}</p>}
    {error && <p className="ccc-control-error" role="alert">{error}</p>}
    {!error && profile && draft === "stale" && <p className="ccc-control-caption" role="status">电源计划已变化，请重新选择。</p>}
  </GroupCard>;
}
