import { applyMicrophones, readMicrophones, type MicrophoneSnapshot } from "../../api/client";
import { Button } from "../Button";
import { DetailsDialog } from "../DetailsDialog";
import { FactList, FactStatus, type Fact } from "../FactList";
import { Icon } from "../Icon";
import { Loading } from "../Loading";
import { OemConflictAction } from "../OemConflictAction";
import { SegmentedControl } from "../SegmentedControl";
import { GroupCard } from "../GroupCard";
import { InputDeviceVisual } from "./InputDeviceVisual";
import { useDeviceSettings } from "./useDeviceSettings";

const stateText = (muted: boolean) => muted ? "已静音" : "未静音";
const savedText = (saved: number) => saved > 1 ? "未识别" : stateText(saved !== 0);
const options = [{ value: "true", label: "全部静音" }, { value: "false", label: "取消静音" }];
const TITLE = "麦克风静音";

function microphoneFacts(snapshot: MicrophoneSnapshot): Fact[] {
  return [
    ...snapshot.endpoints.map<Fact>((endpoint, index) => ({
      label: endpoint.name || `麦克风 ${index + 1}`, icon: "microphone",
      value: <FactStatus>{stateText(endpoint.muted)}</FactStatus>,
    })),
    { label: "电脑保存的静音设置", icon: "save",
      value: <FactStatus tone={snapshot.saved > 1 ? "warning" : "neutral"}>{savedText(snapshot.saved)}</FactStatus> },
  ];
}

export function MicrophoneSettings({ active, revision }: { active: boolean; revision: number }) {
  const { profile, loaded, busy, error, run, reread } = useDeviceSettings(readMicrophones, active, revision, 5000);
  const current = profile?.current;
  const endpoints = current?.endpoints ?? [];
  const mutedCount = endpoints.filter(endpoint => endpoint.muted).length;
  const canChange = endpoints.length > 0 && !profile?.blockedReason;
  const value = current && endpoints.length > 0 && current.saved <= 1
    && mutedCount === (current.saved === 1 ? endpoints.length : 0) ? String(current.saved === 1) : "";
  const summary = value ? null : !current ? "状态未知" : !endpoints.length ? "无活动麦克风"
    : mutedCount === 0 ? "未静音" : mutedCount === endpoints.length ? "全部静音" : "部分静音";
  const change = (next: string) => {
    if (!profile || !canChange || next === value) return;
    const request = { expectedRevision: profile.revision, muted: next === "true" };
    void run(() => applyMicrophones(request), "麦克风设置已应用");
  };
  return <GroupCard title={TITLE} icon="microphone" aria-busy={busy || undefined}
    description={!loaded ? <Loading embedded label="正在读取麦克风状态…" />
      : [summary, endpoints.length > 0 ? `${endpoints.length} 个设备` : null].filter(Boolean).join(" · ") || undefined}
    actions={<>
      <DetailsDialog title="麦克风详情" label="详情">
        {current && <FactList compact facts={microphoneFacts(current)} />}
        {profile?.blockedReason && <p className="ccc-control-caption">{profile.blockedReason}</p>}
        {error && <p className="ccc-control-error"><Icon name="error" size={16} />{error}</p>}
      </DetailsDialog>
      <Button icon="refresh" variant="ghost" size="icon-compact" aria-label="重新读取麦克风" disabled={busy} onClick={reread} />
    </>}>
    {profile?.blockedReason && <p className="ccc-control-caption">{profile.blockedReason}</p>}
    <OemConflictAction issues={[error, profile?.blockedReason]} disabled={busy} onClosed={reread} />
    {error && <p role="alert" className="ccc-control-error">{error}</p>}
    <div className="ccc-device-status ccc-module-control-end">
      <InputDeviceVisual kind="microphone" />
      <div className="ccc-setting-control">
        <SegmentedControl label={TITLE} value={value} options={options} disabled={busy || !canChange} onChange={change} />
      </div>
    </div>
  </GroupCard>;
}
