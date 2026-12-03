import { useId, useState } from "react";
import { applyLanPolicy, LAN_POLICY_LABEL, previewLanPolicy, readLanPolicy, restoreLanPolicy, type LanChange,
  type LanDevice, type LanField, type LanProfile, type LanRequest, type LanTargets } from "../../api/client";
import { Button } from "../Button";
import { ConfigurationAction } from "../ConfigurationAction";
import { DetailsDialog } from "../DetailsDialog";
import { Dialog } from "../Dialog";
import { FactList, FactStatus } from "../FactList";
import { GroupCard, SettingRow } from "../GroupCard";
import { Loading } from "../Loading";
import { Select } from "../Select";
import { Switch } from "../Switch";
import { LAN_FIELDS, lanState } from "./lan-values";
import { useDeviceSettings } from "./useDeviceSettings";

function supported(device: LanDevice) {
  return (Object.keys(LAN_FIELDS) as LanField[]).filter(field => typeof device.values[field] === "boolean");
}

type LanEditorProps = {
  device: LanDevice; revision: string; busy: boolean; submit: (request: LanRequest) => Promise<void>;
};

function LanEditor({ device, revision, busy, submit }: LanEditorProps) {
  const [draft, setDraft] = useState<LanTargets>({});
  const [review, setReview] = useState<LanChange[] | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const detailId = useId();
  const fields = supported(device);
  const request: LanRequest = { expectedRevision: revision, deviceId: device.identity.instance,
    values: Object.fromEntries(fields.filter(field => draft[field] !== undefined && draft[field] !== device.values[field])
      .map(field => [field, draft[field]])) };
  const preview = async () => {
    setPreviewing(true);
    setError(null);
    try { setReview(await previewLanPolicy(request)); }
    catch (error) { setError(String(error)); }
    finally { setPreviewing(false); }
  };
  return <div className="ccc-lan-editor">
    <p className="ccc-control-caption">{device.name}</p>
    {fields.map(field => {
      const { label, detail } = LAN_FIELDS[field];
      const description = `${detailId}-${field}`;
      return <SettingRow key={field} className="ccc-lan-row" label={label} detail={<span id={description}>{detail}</span>}>
        <Switch label={label} describedBy={description} checked={draft[field] ?? !!device.values[field]} disabled={busy || previewing}
          onChange={value => { setDraft({ ...draft, [field]: value }); setReview(null); setError(null); }} />
      </SettingRow>;
    })}
    {error && <p className="ccc-control-error" role="alert">{error}</p>}
    {review?.length ? <ConfigurationAction label={LAN_POLICY_LABEL} applyLabel="确认应用网卡设置"
      revision={revision} blocked={busy} onConfirm={() => submit(request)}>
      <p className="ccc-control-caption">应用时所选网卡会短暂断开。</p>
      <FactList layout="comparison" compact facts={review.map(({ field, before, target }) => ({
        label: LAN_FIELDS[field].label, current: lanState(before), value: lanState(target),
      }))} />
    </ConfigurationAction> : <div className="ccc-setting-control">
      <Button busy={previewing} disabled={busy || !Object.keys(request.values).length}
        onClick={() => void preview()}>预览网卡更改</Button>
    </div>}
  </div>;
}

function LanEditorDialog({ device, revision, busy, submit }: LanEditorProps) {
  const [open, setOpen] = useState(false);
  return <>
    <Button icon="edit" variant="secondary" size="compact" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      更改网卡设置
    </Button>
    <Dialog title="更改网卡电源设置" open={open} onClose={() => setOpen(false)}>
      <LanEditor key={revision + device.identity.instance} device={device} revision={revision} busy={busy} submit={submit} />
    </Dialog>
  </>;
}

function Recovery({ device, profile, busy, restore }: { device: LanDevice; profile: LanProfile; busy: boolean;
  restore: () => Promise<void> }) {
  const initial = profile.initial.find(value => value.identity.instance === device.identity.instance);
  if (!initial) return null;
  if (initial.identity.pnpId !== device.identity.pnpId || initial.identity.driver !== device.identity.driver ||
      Object.keys(initial.fields).some(field => device.values[field as LanField] === null)) {
    return <p className="ccc-control-caption">网卡或驱动能力已变化，初始设置暂不可恢复。</p>;
  }
  if (busy || profile.blockedReason) return null;
  return <SettingRow className="ccc-lan-row" label="初始设置">
    <ConfigurationAction label={LAN_POLICY_LABEL} restore revision={profile.revision} onConfirm={restore}>
      <p>恢复时所选网卡会短暂断开。</p>
      <FactList layout="comparison" compact facts={Object.entries(initial.fields).map(([field, value]) => ({
        label: LAN_FIELDS[field as LanField].label, current: lanState(!!device.values[field as LanField]), value: lanState(value),
      }))} />
    </ConfigurationAction>
  </SettingRow>;
}

export function LanPolicy({ active, revision }: { active: boolean; revision: number }) {
  const { profile, busy, error, run, reread } = useDeviceSettings(readLanPolicy, active, revision);
  const [deviceId, selectDevice] = useState("");
  const device = profile?.frame.devices.find(item => item.identity.instance === deviceId) ?? profile?.frame.devices[0];
  const fields = device ? supported(device) : [];
  const summary: LanField[] = fields.filter(field => field === "deviceSleepOnDisconnect" || field === "wakeOnMagicPacket");
  const current = [...summary, ...fields.filter(field => !summary.includes(field))].slice(0, 2);
  return <GroupCard title={LAN_POLICY_LABEL}
    actions={<Button icon="refresh" variant="ghost" size="icon-compact" aria-label={"重新读取" + LAN_POLICY_LABEL} disabled={busy} onClick={reread} />}>
    {error && <p className="ccc-control-error" role="alert">{error}</p>}
    {!profile && !error && <Loading label="正在读取网卡设置…" />}
    {profile?.blockedReason && <p className="ccc-control-caption">{profile.blockedReason}</p>}
    {profile?.lastError && <p className="ccc-control-error" role="alert">{profile.lastError}</p>}
    {profile && !device && <p className="ccc-control-caption">Windows 未报告可用的物理网卡。</p>}
    {profile && device && <>
      <SettingRow className="ccc-lan-row ccc-lan-adapter" label="网卡">
        <Select label="网卡" size="compact" options={profile.frame.devices.map(({ identity, name }) => ({ value: identity.instance, label: name }))}
          value={device.identity.instance} disabled={busy} onChange={selectDevice} />
      </SettingRow>
      {current.length > 0
        ? <FactList label="当前网卡电源管理" layout="cards" compact facts={current.map(field => ({
          label: field === "wakeOnMagicPacket" ? "网络唤醒" : LAN_FIELDS[field].label,
          value: <FactStatus enabled={device.values[field]} />,
        }))} />
        : <p className="ccc-control-caption">{device.readIssue ?? "当前驱动未提供可配置的电源管理设置。"}</p>}
      {fields.length > 0 && <div className="ccc-actions ccc-power-actions ccc-module-control-end">
        {profile.blockedReason ? <DetailsDialog title="查看网卡状态" icon={null}>
          <FactList compact facts={fields.map(field => ({
            label: LAN_FIELDS[field].label, value: <FactStatus enabled={device.values[field]} />,
          }))} />
        </DetailsDialog> : <LanEditorDialog device={device} revision={profile.revision} busy={busy}
          submit={request => run(() => applyLanPolicy(request), "网卡电源设置已回读")} />}
      </div>}
      <Recovery device={device} profile={profile} busy={busy}
        restore={() => run(() => restoreLanPolicy(profile.revision, device.identity.instance), "网卡电源设置已恢复")} />
    </>}
  </GroupCard>;
}
