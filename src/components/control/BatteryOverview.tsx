import type { BatteryProfile } from "../../api/client";
import { BatteryArtwork } from "./BatteryArtwork";
import { GroupHeading } from "../GroupCard";
import { Loading } from "../Loading";

export const BATTERY_TITLE = "电池与充电";

export function batteryPercent(power: BatteryProfile["power"] | undefined) {
  const percent = power?.present === true ? power.percent : null;
  return percent !== null && Number.isFinite(percent) && percent >= 0 && percent <= 100 ? percent : null;
}

export function BatteryOverview({ profile, loaded }: { profile: BatteryProfile | null; loaded: boolean }) {
  const power = profile?.power;
  const acOnline = power?.acOnline;
  const present = power?.present === true;
  const reading = batteryPercent(power);
  const charging = present ? power.charging : null;
  const full = acOnline === true && reading === 100 && charging === false;
  const supply = acOnline === true ? "外接电源" : acOnline === false ? "电池供电" : present ? "供电未知" : null;
  const protection = profile?.charge?.current;
  const chargeStatus = !present || acOnline === false ? null
    : charging === null ? "充电状态未知"
    : charging ? "正在充电"
    : full ? "已充满"
    : acOnline === true && protection?.enabled && reading !== null && reading > protection.start ? "充电保护生效，暂不充电"
    : "未在充电";
  const status = [supply, chargeStatus].filter(Boolean).join(" · ");
  const seconds = present && acOnline === false ? power.remainingSeconds : null;
  const remaining = seconds !== null && Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds / 60) : null;
  const unavailable = power === null ? profile?.powerUnavailableReason ?? "暂无电量读数" : "暂无电量读数";

  return <section className="ccc-battery-overview" aria-label="当前电池读数">
    <div className="ccc-battery-readout">
      <GroupHeading title={BATTERY_TITLE} />
      {!loaded ? <Loading label="正在读取电池状态…" />
        : reading === null && <strong className="ccc-battery-unavailable">{power?.present === false ? "未检测到电池" : unavailable}</strong>}
      {status && <p className="ccc-control-caption">{status}</p>}
      {remaining !== null && <p className="ccc-control-caption">预计剩余 {remaining} 分钟</p>}
    </div>
    {loaded && <BatteryArtwork percent={reading} charging={charging} stage />}
    {reading !== null && <div className="ccc-battery-level-value ccc-mono" role="meter" aria-label="当前电量"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={reading} aria-valuetext={`${reading}%`}>
      <span aria-hidden="true">{reading}<small>%</small></span>
    </div>}
  </section>;
}
