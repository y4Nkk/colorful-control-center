import { useBatteryPower, usePlatformPower } from "../../app/useHardwareHistory";
import { useAdministrator } from "../AdministratorHost";
import { Button } from "../Button";

function PowerAccess() {
  const { access, pending, request } = useAdministrator();
  if (access === "canElevate") {
    return <Button variant="secondary" size="compact" busy={pending} onClick={() => request()}>以管理员运行</Button>;
  }
  return <span className="ccc-preset-power-status">{access === "elevated" ? "功耗读数访问受限" : "需要管理员权限"}</span>;
}

function BatteryPower({ active }: { active: boolean }) {
  const power = useBatteryPower(active);
  if (power === null) return null;
  const label = power > 0 ? "电池充电功率" : power < 0 ? "电池放电功率" : "电池功率";
  return <span className="ccc-preset-battery-reading">{label} {Math.abs(power).toFixed(2)} W</span>;
}

export function PresetPowerReadings({ active }: { active: boolean }) {
  const reading = usePlatformPower(active);
  const watts = reading.kind === "measured" ? reading.watts.toFixed(2).split(".") : null;
  return <div className="ccc-preset-power">
    <div className="ccc-preset-platform-power" role="group" aria-label="整机平台功耗">
      <span className="ccc-preset-power-label" aria-hidden="true">整机平台功耗</span>
      {watts ? <div className="ccc-preset-power-reading ccc-mono">
        <span>{watts[0]}</span>
        <span className="ccc-preset-power-fraction">.{watts[1]}</span>
        <span className="ccc-preset-power-unit"> W</span>
      </div> : reading.kind === "accessDenied" ? <PowerAccess /> :
        <span className="ccc-preset-power-status">{reading.kind === "sampling" ? "采样中" : "暂无读数"}</span>}
    </div>
    <BatteryPower active={active} />
  </div>;
}
