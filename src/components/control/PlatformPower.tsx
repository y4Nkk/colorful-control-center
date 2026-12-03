import { applyPdLevel, readPlatformPower, restorePdLevel } from "../../api/client";
import { Button } from "../Button";
import { ConfigurationAction } from "../ConfigurationAction";
import { OemConflictAction } from "../OemConflictAction";
import { Select } from "../Select";
import { GroupCard, SettingRow } from "../GroupCard";
import { FactList, FactStatus } from "../FactList";
import { useDeviceSettings } from "./useDeviceSettings";
import { PD_LEVEL_LABEL, pdLevelText as levelText } from "./platform-values";
import { PowerSourceVisual } from "./PowerSourceVisual";

const DEEP_S5_LABEL = "关机深度节能";

export function PlatformPower({ active, revision }: { active: boolean; revision: number }) {
  const { profile, busy, error, run, reread } = useDeviceSettings(readPlatformPower, active, revision, 5000);
  const pd = profile?.powerDelivery;
  if (!error && !pd && profile?.deepS5 == null && !profile?.warnings.length) return null;
  const chooseLevel = (level: number) => {
    if (!pd?.currentValid || pd.blockedReason || level === pd.currentLevel || !pd.availableLevels.includes(level)) return;
    void run(() => applyPdLevel(pd.revision, level), `${PD_LEVEL_LABEL}已更新`);
  };
  return <GroupCard title="平台电源" icon="plug"
    actions={<Button icon="refresh" variant="ghost" size="icon-compact" aria-label="重新读取平台电源" disabled={busy} onClick={reread} />}>
    {error && <p className="ccc-control-error" role="alert">{error}</p>}
    <OemConflictAction issues={[pd?.blockedReason, pd?.restoreBlockedReason, error]} disabled={busy} onClosed={reread} />
    {profile && <>
      {profile.warnings.map(warning => <p key={warning} className="ccc-control-caption">{warning}</p>)}
      {pd && <div className="ccc-platform-pd">
        <div className="ccc-platform-current">
          <PowerSourceVisual source="adapter" watts={pd.adapterWatts} label="适配器报告功率" />
        </div>
        <div className="ccc-display-controls">
          <SettingRow label={PD_LEVEL_LABEL} detail={(pd.blockedReason || pd.restoreBlockedReason || !pd.currentValid) && <>
            {pd.blockedReason && <p className="ccc-control-caption">{pd.blockedReason}</p>}
            {pd.restoreBlockedReason && <p className="ccc-control-caption">{pd.restoreBlockedReason}</p>}
            {!pd.currentValid && <p className="ccc-control-caption">当前等级不在候选中，暂不能应用新设置；已有初始快照仍可恢复。</p>}
          </>}>
            <Select label={PD_LEVEL_LABEL} value={pd.currentValid ? String(pd.currentLevel) : ""} disabled={busy || !!pd.blockedReason || !pd.currentValid}
              placeholder="档位未知" options={pd.availableLevels.map(value => ({ value: String(value), label: levelText(value, pd.zeroBased) }))}
              onChange={value => chooseLevel(Number(value))} />
          </SettingRow>
          <ConfigurationAction label={PD_LEVEL_LABEL} revision={pd.revision} restore disabled={busy || !pd.initial || !!pd.restoreBlockedReason || !!pd.blockedReason}
            onConfirm={() => run(() => restorePdLevel(pd.revision), `${PD_LEVEL_LABEL}已恢复初始设置`)}>
            {pd.initial && <p>恢复至{levelText(pd.initial.value, pd.initial.zeroBased)}。</p>}
          </ConfigurationAction>
        </div>
      </div>}
      {profile.deepS5 !== null && <FactList compact layout="settings" facts={[
        { label: DEEP_S5_LABEL, value: <FactStatus enabled={profile.deepS5}>{profile.deepS5 ? "已启用" : "未启用"}</FactStatus> },
      ]} />}
    </>}
  </GroupCard>;
}
