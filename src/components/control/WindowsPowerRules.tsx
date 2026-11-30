import { useState } from "react";
import { readWindowsPowerRules, saveWindowsPowerRules, type WindowsPowerRules as Rules, type WindowsRulesView,
  type WindowsEnergySchedule } from "../../api/client";
import { Button } from "../Button";
import { ConfigurationAction } from "../ConfigurationAction";
import { DetailsDialog } from "../DetailsDialog";
import { FactList, FactStatus } from "../FactList";
import { GroupCard, SettingRow } from "../GroupCard";
import { Input } from "../Input";
import { Loading } from "../Loading";
import { Select } from "../Select";
import { useDeviceSettings } from "./useDeviceSettings";

const labels = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const triggers = [
  { id: "ac", title: "接入外接电源", icon: "plug" },
  { id: "battery", title: "切到电池供电", icon: "battery" },
  { id: "resume", title: "系统唤醒", icon: "power" },
] as const;
const emptySchedule: WindowsEnergySchedule = { plan: "", weekdays: [], startMinute: 18 * 60, endMinute: 23 * 60, batteryAtMost: null };
const clock = (minutes: number) => [Math.floor(minutes / 60), minutes % 60].map(value => String(value).padStart(2, "0")).join(":");
const readClock = (value: string) => value ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : NaN;
const planName = (view: WindowsRulesView, id: string) => view.plans.plans.find(plan => plan.id === id)?.name ?? id;
type Save = (rules: Rules) => Promise<void>;

function planOptions(view: WindowsRulesView) {
  return view.plans.plans.map(({ id, name }) => ({ value: id, label: name }));
}

function SourceRuleEditor({ view, busy, save }: { view: WindowsRulesView; busy: boolean; save: Save }) {
  const [draft, setDraft] = useState(() => ({ ac: view.rules.ac, battery: view.rules.battery, resume: view.rules.resume }));
  const options = [{ value: "", label: "保持当前计划" }, ...planOptions(view)];
  const dirty = triggers.some(({ id }) => draft[id] !== view.rules[id]);
  const introducesAction = triggers.some(({ id }) => draft[id] !== null && draft[id] !== view.rules[id]);
  const valid = triggers.every(({ id }) => !draft[id] || options.some(option => option.value === draft[id]));
  return <>
    {(view.conflict || view.plans.blockedReason) && <p className="ccc-control-caption">{view.conflict ?? view.plans.blockedReason}</p>}
    {triggers.map(({ id, title }) => <SettingRow label={title} key={id}>
      <Select label={title + "的电源计划"} value={draft[id] ?? ""} options={options} placeholder="保持当前计划"
        disabled={busy} onChange={value => setDraft({ ...draft, [id]: value || null })} />
    </SettingRow>)}
    <ConfigurationAction label="供电自动切换" applyLabel="保存供电规则" revision={view.revision}
      blocked={!dirty || !valid || busy || introducesAction && (!!view.conflict || !!view.plans.blockedReason)}
      onConfirm={() => save({ ...view.rules, ...draft })} />
  </>;
}

function ScheduleEditor({ view, busy, save }: { view: WindowsRulesView; busy: boolean; save: Save }) {
  const [draft, setDraft] = useState(() => view.rules.schedule ?? emptySchedule);
  const update = (patch: Partial<WindowsEnergySchedule>) => setDraft(current => ({ ...current, ...patch }));
  const options = planOptions(view);
  const valid = options.some(option => option.value === draft.plan) && draft.weekdays.length > 0 &&
    Number.isFinite(draft.startMinute) && Number.isFinite(draft.endMinute) && draft.startMinute !== draft.endMinute &&
    (draft.batteryAtMost === null || Number.isInteger(draft.batteryAtMost) && draft.batteryAtMost >= 1 && draft.batteryAtMost <= 100);
  return <>
    <p className="ccc-control-caption">时段条件满足时优先使用节能计划。时段结束后应用当前供电规则，或恢复时段前的计划。</p>
    <SettingRow label="时段内的电源计划">
      <Select label="时段内的电源计划" value={draft.plan} options={options} placeholder="选择计划"
        disabled={busy} onChange={plan => update({ plan })} />
    </SettingRow>
    <SettingRow label="重复日期">
      {labels.map((label, day) => <Button key={label} variant={draft.weekdays.includes(day) ? "primary" : "secondary"}
        aria-pressed={draft.weekdays.includes(day)} disabled={busy} size="compact" onClick={() => update({
          weekdays: draft.weekdays.includes(day) ? draft.weekdays.filter(value => value !== day) :
            [...draft.weekdays, day].sort((a, b) => a - b),
        })}>{label}</Button>)}
    </SettingRow>
    <SettingRow label="开始时间">
      <Input type="time" aria-label="开始时间" disabled={busy} value={Number.isFinite(draft.startMinute) ? clock(draft.startMinute) : ""}
        onChange={event => update({ startMinute: readClock(event.currentTarget.value) })} />
    </SettingRow>
    <SettingRow label="结束时间" detail={draft.endMinute < draft.startMinute && "次日结束"}>
      <Input type="time" aria-label="结束时间" disabled={busy} value={Number.isFinite(draft.endMinute) ? clock(draft.endMinute) : ""}
        onChange={event => update({ endMinute: readClock(event.currentTarget.value) })} />
    </SettingRow>
    <SettingRow label="电池电量上限（可选）" detail="填写百分比后，计划仅在电池供电且不高于该电量时启用。">
      <Input type="number" aria-label="定时节能电量上限" min={1} max={100} step={1} disabled={busy}
        value={draft.batteryAtMost ?? ""} onChange={event => update({
          batteryAtMost: event.currentTarget.value ? event.currentTarget.valueAsNumber : null,
        })} />
    </SettingRow>
    <ConfigurationAction label="Windows 定时节能" applyLabel="保存节能时段" revision={view.revision}
      blocked={!valid || busy || !!view.conflict || !!view.plans.blockedReason}
      onConfirm={() => save({ ...view.rules, schedule: draft })} />
  </>;
}

export function WindowsPowerRules({ active, revision, onChanged }: { active: boolean; revision: number; onChanged: () => void }) {
  const { profile, busy, error, run, reread } = useDeviceSettings(readWindowsPowerRules, active, revision, 5000);
  const save: Save = async rules => {
    if (profile) await run(async () => {
      await saveWindowsPowerRules(profile.revision, rules);
      onChanged();
    }, "Windows 电源规则已保存");
  };
  const schedule = profile?.rules.schedule;
  const issues = Array.from(new Set([error, profile?.issue, profile?.conflict, profile?.plans.blockedReason].filter(Boolean)));
  return <>
    <GroupCard title="Windows 定时节能" icon="sleep"
      actions={<Button icon="refresh" variant="ghost" size="icon-compact" aria-label="重新读取 Windows 电源规则" disabled={busy} onClick={reread} />}>
      {issues.map(issue => <p key={issue} className="ccc-control-caption" role="status">{issue}</p>)}
      {!profile && !error && <Loading label="正在读取 Windows 电源规则…" />}
      {profile && <>
        {schedule && <FactList compact facts={[
          { label: "计划", value: planName(profile, schedule.plan) },
          { label: "时段", value: schedule.weekdays.map(day => labels[day]).join("、") + " · " + clock(schedule.startMinute) + "–" + clock(schedule.endMinute) },
          ...(schedule.batteryAtMost === null ? [] : [{ label: "电池电量", value: schedule.batteryAtMost + "% 及以下" }]),
          { label: "规则状态", value: <FactStatus tone={profile.scheduled ? "success" : "neutral"}>{profile.scheduled ? "当前时段" : "等待条件"}</FactStatus> },
        ]} />}
        <div className="ccc-actions ccc-module-control-end">
          {schedule && <Button variant="secondary" disabled={busy}
            onClick={() => void save({ ...profile.rules, schedule: null })}>停用定时节能</Button>}
          <DetailsDialog title="设置 Windows 节能时段" label={schedule ? "编辑时段" : "设置时段"} icon="edit" editor wide>
            <ScheduleEditor key={profile.revision} view={profile} busy={busy} save={save} />
          </DetailsDialog>
        </div>
      </>}
    </GroupCard>
    <GroupCard title="供电自动切换" icon="plug">
      {profile && <>
        <FactList compact facts={triggers.filter(({ id }) => profile.rules[id] !== null).map(({ id, title, icon }) => ({
          label: title, icon, value: planName(profile, profile.rules[id]!),
        }))} />
        <div className="ccc-actions ccc-module-control-end">
          <DetailsDialog title="设置供电切换规则" label="设置供电规则" icon="edit" editor>
            <SourceRuleEditor key={profile.revision} view={profile} busy={busy} save={save} />
          </DetailsDialog>
        </div>
      </>}
    </GroupCard>
  </>;
}
