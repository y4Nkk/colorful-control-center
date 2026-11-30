import { useState } from "react";
import { applyUsbPolicy, readUsbPolicy, restoreUsbPolicy, USB_POLICY_LABEL, type UsbProfile, type UsbTargets } from "../../api/client";
import { Button } from "../Button";
import { ConfigurationAction } from "../ConfigurationAction";
import { FactList, FactStatus } from "../FactList";
import { GroupCard, SettingRow } from "../GroupCard";
import { Loading } from "../Loading";
import { Select } from "../Select";
import { useDeviceSettings } from "./useDeviceSettings";

const sources = [
  { field: "ac", label: "插电时", icon: "plug", block: "acBlockedReason" },
  { field: "dc", label: "电池供电时", icon: "battery", block: "dcBlockedReason" },
] as const;
const options = [{ value: "on", label: "开启" }, { value: "off", label: "关闭" }];
const text = (value: boolean | null) => value === null ? "未知" : value ? "开启" : "关闭";
const option = (value: boolean | null) => value === null ? "" : value ? "on" : "off";

function UsbFacts({ values }: { values: UsbTargets }) {
  return <FactList label="活动计划的外设接口休眠状态" compact facts={sources.map(({ field, label, icon }) => {
    const enabled = values[field];
    return { label, icon, value: <FactStatus tone={enabled === null ? "warning" : enabled ? "success" : "neutral"}>{text(enabled)}</FactStatus> };
  })} />;
}

function UsbEditor({ profile, busy, onApply, onClose }: {
  profile: UsbProfile; busy: boolean; onApply: (values: UsbTargets) => Promise<void>; onClose: () => void;
}) {
  const [draft, setDraft] = useState<UsbTargets>({ ac: null, dc: null });
  const changes = sources.filter(({ field, block }) => draft[field] !== null && !profile[block]);
  return <>
    {sources.map(({ field, label, block }) => <SettingRow key={field} label={label} detail={profile[block]}>
      <Select label={label + "的" + USB_POLICY_LABEL} value={option(draft[field] ?? profile.activeValues[field])}
        options={options} disabled={busy || !!profile[block]} placeholder="未知" onChange={value => {
          const enabled = value === "on";
          setDraft(current => ({ ...current, [field]: enabled === profile.activeValues[field] ? null : enabled }));
        }} />
    </SettingRow>)}
    <ConfigurationAction label={USB_POLICY_LABEL} revision={profile.revision} applyLabel="应用外设休眠设置"
      blocked={busy || !changes.length} onConfirm={() => onApply({
        ac: profile.acBlockedReason ? null : draft.ac, dc: profile.dcBlockedReason ? null : draft.dc,
      })}
      secondaryActions={<Button variant="ghost" disabled={busy} onClick={onClose}>取消编辑</Button>}>
      {changes.length > 0 && <FactList layout="comparison" facts={changes.map(({ field, label }) => ({
        label, current: text(profile.activeValues[field]), value: text(draft[field]),
      }))} />}
    </ConfigurationAction>
  </>;
}

export function UsbPowerPolicy({ active, revision }: { active: boolean; revision: number }) {
  const { profile, busy, error, run, reread } = useDeviceSettings(readUsbPolicy, active, revision);
  const [editing, setEditing] = useState<string | null>(null);
  const editable = !!profile && (!profile.acBlockedReason || !profile.dcBlockedReason);
  return <GroupCard title={USB_POLICY_LABEL} icon="usb" description={profile && "活动计划 · " + profile.planName}
    actions={<Button icon="refresh" variant="ghost" size="icon-compact" aria-label={"重新读取" + USB_POLICY_LABEL}
      disabled={busy} onClick={reread} />}>
    {error && <p className="ccc-control-error" role="alert">{error}</p>}
    {!profile ? !error && <Loading label="正在读取…" /> : <>
      <UsbFacts values={profile.activeValues} />
      {profile.revision === editing && editable ? <UsbEditor key={profile.revision} profile={profile} busy={busy}
        onClose={() => setEditing(null)} onApply={async values => {
          await run(() => applyUsbPolicy(profile.revision, values), "外设接口休眠设置已回读");
        }} /> : <>
        {Array.from(new Set([profile.acBlockedReason, profile.dcBlockedReason].filter(Boolean))).map(reason =>
          <p key={reason} className="ccc-control-caption">{reason}</p>)}
        {editable && <div className="ccc-setting-control"><Button variant="secondary" size="compact"
          disabled={busy} onClick={() => setEditing(profile.revision)}>更改外设休眠设置</Button></div>}
      </>}
      {profile.restoreBlockedReason && <p className="ccc-control-caption">{profile.restoreBlockedReason}</p>}
      <ConfigurationAction label={USB_POLICY_LABEL} revision={profile.revision} restore
        disabled={busy || !profile.initial.length || !!profile.restoreBlockedReason}
        onConfirm={() => run(() => restoreUsbPolicy(profile.revision), "外设接口休眠设置已恢复")}>
        <FactList compact facts={profile.initial.map(({ name, values }) => ({
          label: name, value: sources.filter(({ field }) => values[field] !== null)
            .map(({ field, label }) => label + " · " + text(values[field])).join("、"),
        }))} />
      </ConfigurationAction>
    </>}
  </GroupCard>;
}
