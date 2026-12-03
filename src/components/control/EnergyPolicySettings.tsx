import { Icon } from "../Icon";
import { Loading } from "../Loading";
import { applyEnergyPolicy, ENERGY_POLICY_LABEL, restoreEnergyPolicy } from "../../api/client";
import { energyError } from "../../lib/energy-policy";
import { Button } from "../Button";
import { ConfigurationAction } from "../ConfigurationAction";
import { FactStatus } from "../FactList";
import { DetailsDialog } from "../DetailsDialog";
import { GroupCard, SettingRow } from "../GroupCard";
import { Switch } from "../Switch";
import { EnergyPolicyEditor } from "./EnergyPolicyEditor";
import { EnergyTimeline } from "./EnergyTimeline";
import { useEnergyPolicy } from "./useEnergyPolicy";

export function EnergyPolicySettings({ active, revision, locked, onChanged, onBusy }: { active: boolean; revision: number; locked: boolean; onChanged: () => void; onBusy: (busy: boolean) => void }) {
  const model = useEnergyPolicy(active, revision, onChanged, onBusy);
  const { profile, current, draft, dirty } = model, busy = locked || model.busy;
  const invalid = profile && draft ? energyError(draft, profile) : null;
  const disabled = busy || !profile?.canWrite || !!profile.recoveryRequired;
  const activationIssue = profile && current && !current.enabled ? energyError({ ...current, enabled: true }, profile) : null;
  const toggle = (enabled: boolean) => {
    if (!profile || !current || disabled || current.enabled === enabled || enabled && activationIssue) return;
    void model.run(() => applyEnergyPolicy(profile.revision, { ...current, enabled }), { preserveDraft: true });
  };
  if (model.loaded && !profile && !model.error) return null;
  return <GroupCard title={ENERGY_POLICY_LABEL} className="ccc-power-schedule"
    actions={<>
      {current && <FactStatus tone={current.enabled ? "success" : "neutral"}>{current.enabled ? "已启用" : "未启用"}</FactStatus>}
      <Button icon="refresh" variant="ghost" size="icon-compact" aria-label="重新读取节能计划" disabled={busy} onClick={model.reread} />
    </>}>
    {(model.error || profile?.error) && <p className="ccc-control-error" role="alert">{model.error || profile?.error}</p>}
    {!profile || !draft ? !model.error && <Loading label="正在读取电池节能计划…" /> : <>
      <SettingRow className="ccc-power-schedule-status" label="按时段使用电池">
        <Switch label="启用节能计划" checked={current?.enabled ?? false} disabled={disabled || !!activationIssue} onChange={toggle} />
      </SettingRow>
      {activationIssue && <p className="ccc-control-caption">{activationIssue}</p>}
      {(dirty || profile.saved) && <div className="ccc-power-timeline" data-inactive={!current?.enabled || undefined}>
        <EnergyTimeline slots={draft.slots} label={dirty ? "待应用时段" : "已保存时段"} palette="energy-schedule" />
      </div>}
      {invalid && <p className="ccc-control-error">{invalid}</p>}
      {profile.recoveryRequired && <p className="ccc-control-error">上次操作尚需恢复，请先恢复节能初始。</p>}
      <div className="ccc-actions ccc-power-actions ccc-module-control-end">
        <DetailsDialog title="编辑节能时段" icon="edit" editor wide>
          <EnergyPolicyEditor draft={draft} profile={profile} disabled={disabled} onChange={model.setDraft} onAutomaticChange={model.changeAutomatic} />
          {invalid && <p className="ccc-control-error"><Icon name="error" size={16} />{invalid}</p>}
          <ConfigurationAction revision={JSON.stringify([profile.revision, draft])} label={ENERGY_POLICY_LABEL}
            applyLabel="保存节能时段" disabled={disabled || !!invalid || !dirty}
            onConfirm={() => model.run(() => applyEnergyPolicy(profile.revision, draft))} />
        </DetailsDialog>
        <ConfigurationAction revision={profile.revision} label={ENERGY_POLICY_LABEL} restore disabled={busy || !profile.canWrite || !profile.canRestore}
          onConfirm={() => model.run(() => restoreEnergyPolicy(profile.revision))}>
          <p>{profile.hasInitialPlan ? "还原首次接管前的节能计划。" : "清除本应用设置的节能时段。"}</p>
          <p>恢复初始充电 · {profile.initialCharge.enabled ? `${profile.initialCharge.start}–${profile.initialCharge.stop}%` : "充至满电"}</p>
        </ConfigurationAction>
      </div>
    </>}
  </GroupCard>;
}
