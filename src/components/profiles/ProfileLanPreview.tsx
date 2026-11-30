import { LAN_POLICY_LABEL, type LanField, type ProfileSettings } from "../../api/client";
import { FactList, FactStatus } from "../FactList";
import { GroupCard } from "../GroupCard";
import { LAN_FIELDS, lanState } from "../control/lan-values";

export function ProfileLanPreview({ settings }: { settings: ProfileSettings }) {
  const devices = settings.lanPolicy?.devices;
  if (!devices?.length) return null;
  return <GroupCard title={LAN_POLICY_LABEL} icon="network" level="h3" className="ccc-profile-device"
    description="应用变更时需要系统授权，涉及的网卡会短暂断开。">
    {devices.map(device => <FactList key={device.identity.instance} label={device.name} compact facts={[
      { label: "网卡", value: device.name },
      ...Object.entries(device.values).map(([field, value]) => ({
        label: LAN_FIELDS[field as LanField], value: <FactStatus>{lanState(value)}</FactStatus>,
      })),
    ]} />)}
  </GroupCard>;
}
