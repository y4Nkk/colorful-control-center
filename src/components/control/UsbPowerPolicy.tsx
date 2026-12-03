import { useState } from "react";
import { applyUsbPolicy, readUsbPolicy, restoreUsbPolicy, USB_POLICY_LABEL, type UsbProfile, type UsbTargets } from "../../api/client";
import { Button } from "../Button";
import { ConfigurationAction } from "../ConfigurationAction";
import { Dialog } from "../Dialog";
import { FactList } from "../FactList";
import { GroupCard, SettingRow } from "../GroupCard";
import { Icon } from "../Icon";
import { Loading } from "../Loading";
import { Select } from "../Select";
import { Surface } from "../Surface";
import { useDeviceSettings } from "./useDeviceSettings";

const sources = [
  { field: "ac", label: "插电时", icon: "plug", block: "acBlockedReason" },
  { field: "dc", label: "电池供电时", icon: "battery", block: "dcBlockedReason" },
] as const;
const options = [{ value: "on", label: "开启" }, { value: "off", label: "关闭" }];
const editLabel = "更改外设休眠设置";
const text = (value: boolean | null) => value === null ? "未知" : value ? "开启" : "关闭";
const option = (value: boolean | null) => value === null ? "" : value ? "on" : "off";

function UsbReadings({ profile }: { profile: UsbProfile }) {
  return <Surface variant="inset" className="ccc-usb-readings">
    <p className="ccc-usb-plan"><span>活动计划</span>{" "}<strong>{profile.planName}</strong></p>
    <dl className="ccc-usb-states" aria-label="活动计划的外设接口休眠状态">
      {sources.map(({ field, label, icon }) => {
        const enabled = profile.activeValues[field];
        return <div className="ccc-usb-state-row" key={field}>
          <dt className="ccc-usb-source" data-icon={icon}>
            <span className="ccc-usb-source-icon"><Icon name={icon} size={16} /></span>{label}
          </dt>
          <dd className="ccc-usb-state" data-enabled={enabled ?? "unknown"}>{text(enabled)}</dd>
        </div>;
      })}
    </dl>
  </Surface>;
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
  const restorable = !!profile && !busy && profile.initial.length > 0 && !profile.restoreBlockedReason;
  const blockedReasons = profile ? new Set([profile.acBlockedReason, profile.dcBlockedReason, profile.restoreBlockedReason]) : [];
  const editorOpen = editing !== null && editing === profile?.revision && editable && active;
  const closeEditor = () => setEditing(null);
  if (editing !== null && !editorOpen) setEditing(null);
  return <GroupCard title={USB_POLICY_LABEL} className="ccc-usb-policy"
    actions={<Button icon="refresh" variant="ghost" size="icon-compact" aria-label={"重新读取" + USB_POLICY_LABEL}
      disabled={busy} onClick={reread} />}>
    {error && !editorOpen && <p className="ccc-control-error" role="alert">{error}</p>}
    {!profile ? !error && <Loading label="正在读取…" /> : <>
      <UsbReadings profile={profile} />
      {Array.from(blockedReasons, reason => reason && <p key={reason} className="ccc-control-caption">{reason}</p>)}
      {(editable || restorable) && <div className="ccc-usb-actions ccc-module-control-end">
        {editable && <Button variant="secondary" size="compact" aria-haspopup="dialog"
          aria-disabled={busy || undefined} onClick={() => { if (!busy) setEditing(profile.revision); }}>{editLabel}</Button>}
        {restorable && <ConfigurationAction label={USB_POLICY_LABEL} revision={profile.revision} restore
          onConfirm={() => run(() => restoreUsbPolicy(profile.revision), "外设接口休眠设置已恢复")}>
          <FactList compact facts={profile.initial.map(({ name, values }) => ({
            label: name, value: sources.filter(({ field }) => values[field] !== null)
              .map(({ field, label }) => label + " · " + text(values[field])).join("、"),
          }))} />
        </ConfigurationAction>}
      </div>}
    </>}
    <Dialog title={editLabel} open={editorOpen} busy={busy} onClose={closeEditor}>
      {editorOpen && profile && <>
        <p className="ccc-control-caption">活动计划 · {profile.planName}</p>
        {error && <p className="ccc-control-error" role="alert"><Icon name="error" size={16} />{error}</p>}
        <UsbEditor profile={profile} busy={busy} onClose={closeEditor}
          onApply={values => run(() => applyUsbPolicy(profile.revision, values), "外设接口休眠设置已回读")} />
      </>}
    </Dialog>
  </GroupCard>;
}
