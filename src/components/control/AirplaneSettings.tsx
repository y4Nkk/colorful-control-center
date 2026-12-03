import { useId } from "react";
import { applyAirplane, readAirplane } from "../../api/client";
import { Button } from "../Button";
import { DetailsDialog } from "../DetailsDialog";
import { Loading } from "../Loading";
import { GroupCard } from "../GroupCard";
import { Switch } from "../Switch";
import { AirplaneArtwork } from "./AirplaneArtwork";
import { useDeviceSettings } from "./useDeviceSettings";

export function AirplaneSettings({ active, revision }: { active: boolean; revision: number }) {
  const { profile, loaded, busy, error, run, reread } = useDeviceSettings(readAirplane, active, revision, 5000);
  const current = profile?.current, expectedRevision = profile?.revision;
  const hintId = useId();
  const showWirelessHint = loaded && current?.enabled === false;
  const issues = Array.from(new Set([error, profile?.error].filter((issue): issue is string => !!issue)));
  const change = (enabled: boolean) => {
    if (!expectedRevision || !current || current.enabled === enabled) return;
    void run(() => applyAirplane({ expectedRevision, enabled }), "飞行模式已应用");
  };

  return <GroupCard title="飞行模式" aria-busy={busy || undefined}
    description={!loaded && <Loading embedded label="正在读取飞行模式…" />}
    actions={<>
      {issues.length > 0 && <DetailsDialog title="飞行模式诊断" label="详情">
        {!current && <p>要确认 Windows 当前的飞行模式，请关闭此弹窗，点「重新读取飞行模式」。</p>}
        {issues.map(issue => <p key={issue}>{issue}</p>)}
      </DetailsDialog>}
      <Button icon="refresh" variant="ghost" size="icon-compact" aria-label="重新读取飞行模式" disabled={busy} onClick={reread} />
    </>}>
    {issues.length > 0 && <p className="ccc-control-error" role="alert">{issues[0]}</p>}
    <div className="ccc-device-status ccc-module-control-end">
      <div className="ccc-device-status-preview">
        <AirplaneArtwork enabled={current?.enabled ?? null} />
        {showWirelessHint && <p id={hintId} className="ccc-control-caption ccc-device-status-info">开启后可能断开无线连接</p>}
        {loaded && !current && <output className="ccc-device-status-value" aria-label="当前飞行模式状态">状态未知</output>}
      </div>
      <div className="ccc-setting-control">
        <Switch label="飞行模式" describedBy={showWirelessHint ? hintId : undefined}
          checked={!!current?.enabled} disabled={busy || !current || !expectedRevision} onChange={change} />
      </div>
    </div>
  </GroupCard>;
}
