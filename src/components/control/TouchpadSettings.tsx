import { applyTouchpad, readTouchpad } from "../../api/client";
import { Button } from "../Button";
import { DetailsDialog } from "../DetailsDialog";
import { FactList, FactStatus } from "../FactList";
import { Icon } from "../Icon";
import { Loading } from "../Loading";
import { OemConflictAction } from "../OemConflictAction";
import { SegmentedControl } from "../SegmentedControl";
import { GroupCard } from "../GroupCard";
import { InputDeviceVisual } from "./InputDeviceVisual";
import { useDeviceSettings } from "./useDeviceSettings";

const stateText = (enabled: boolean | null) => enabled === null ? "未知" : enabled ? "已启用" : "已关闭";
const savedText = (saved: number) => saved > 1 ? "未识别" : stateText(saved !== 0);
const options = [{ value: "true", label: "启用" }, { value: "false", label: "关闭", tooltip: "关闭后可使用键盘或外接鼠标" }];

export function TouchpadSettings({ active, revision }: { active: boolean; revision: number }) {
  const { profile, loaded, busy, error, run, reread } = useDeviceSettings(readTouchpad, active, revision, 5000);
  const current = profile?.current;
  const canChange = current?.enabled != null && !profile?.blockedReason;
  const value = current && current.enabled !== null && current.saved === Number(current.enabled) ? String(current.enabled) : "";
  const summary = value ? null : current?.enabled == null ? "系统状态未知" : `系统${stateText(current.enabled)}`;
  const change = (next: string) => {
    if (!profile || !canChange || next === value) return;
    const request = { expectedRevision: profile.revision, enabled: next === "true" };
    void run(() => applyTouchpad(request), "触摸板设置已应用");
  };
  return <GroupCard title="触摸板" icon="touchpad" aria-busy={busy || undefined}
    description={!loaded ? <Loading embedded label="正在读取触摸板状态…" /> : summary}
    actions={<>
      <DetailsDialog title="触摸板详情" label="详情">
        {current && <FactList compact facts={[
          { label: "Windows 当前状态", icon: "touchpad", value: <FactStatus>{stateText(current.enabled)}</FactStatus> },
          { label: "电脑保存的设置", icon: "save",
            value: <FactStatus tone={current.saved > 1 ? "warning" : "neutral"}>{savedText(current.saved)}</FactStatus> },
        ]} />}
        {profile?.blockedReason && <p className="ccc-control-caption">{profile.blockedReason}</p>}
        {error && <p className="ccc-control-error"><Icon name="error" size={16} />{error}</p>}
      </DetailsDialog>
      <Button icon="refresh" variant="ghost" size="icon-compact" aria-label="重新读取触摸板" disabled={busy} onClick={reread} />
    </>}>
    {profile?.blockedReason && <p className="ccc-control-caption">{profile.blockedReason}</p>}
    <OemConflictAction issues={[error, profile?.blockedReason]} disabled={busy} onClosed={reread} />
    {error && <p role="alert" className="ccc-control-error">{error}</p>}
    <div className="ccc-device-status ccc-module-control-end">
      <InputDeviceVisual kind="touchpad" />
      <div className="ccc-setting-control">
        <SegmentedControl label="触摸板" value={value} options={options} disabled={busy || !canChange} onChange={change} />
      </div>
    </div>
  </GroupCard>;
}
