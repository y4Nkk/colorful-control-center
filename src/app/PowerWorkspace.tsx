import { WorkspaceActivity } from "../components/Dialog";
import { Tabs } from "../components/Tabs";
import { BatterySettings } from "../components/control/BatterySettings";
import { StartupProfilePicker } from "../components/control/StartupProfilePicker";
import { PowerProfilePolicy } from "../components/control/PowerProfilePolicy";
import { SupplyModeSettings } from "../components/control/SupplyModeSettings";
import { PlatformPower } from "../components/control/PlatformPower";
import { UsbPowerPolicy } from "../components/control/UsbPowerPolicy";
import { LanPolicy } from "../components/control/LanPolicy";
import { WindowsPowerPlans } from "../components/control/WindowsPowerPlans";
import { WindowsPowerRules } from "../components/control/WindowsPowerRules";
import { GroupCard } from "../components/GroupCard";
import type { HardwareWorkspaceProps } from "./useControlModel";
import { ProfilesWorkspace } from "./ProfilesWorkspace";
import { POWER_AREAS, type PowerArea } from "./navigation";

export function PowerWorkspace({ active, model, area, requestedProfile, onAreaChange }: HardwareWorkspaceProps & {
  area: PowerArea; requestedProfile: { name: string } | null; onAreaChange: (area: PowerArea) => void;
}) {
  return <div className="ccc-control">
    <Tabs label="电源区域" value={area} onChange={onAreaChange} keepAlive tabs={POWER_AREAS.map(option => {
      const panelActive = active && option.value === area;
      return { ...option, content: <WorkspaceActivity.Provider value={panelActive}>
        {option.value === "settings" ? <PowerSettings active={panelActive} model={model} />
          : <ProfilesWorkspace active={panelActive} requestedProfile={requestedProfile} onOpenRules={() => onAreaChange("settings")} />}
      </WorkspaceActivity.Provider> };
    })} />
  </div>;
}

function PowerSettings({ active, model }: HardwareWorkspaceProps) {
  const { deviceRevision, revisions, refreshAll, refreshSystemPolicy } = model;
  return <div className="ccc-control" data-module-layout="power">
    <WindowsPowerPlans active={active} revision={revisions.mode} onPlanChanged={refreshSystemPolicy} />
    <BatterySettings active={active} revision={deviceRevision} onPolicyChanged={refreshSystemPolicy} />
    <WindowsPowerRules active={active} revision={revisions.mode} onChanged={refreshSystemPolicy} />
    <GroupCard title="档案应用" icon="profiles" className="ccc-power-profiles">
      <StartupProfilePicker active={active} />
      <PowerProfilePolicy active={active} revision={deviceRevision} />
    </GroupCard>
    <SupplyModeSettings active={active} revision={deviceRevision} onSettled={refreshAll} />
    <PlatformPower active={active} revision={revisions.mode} />
    <div className="ccc-module-grid" data-module-layout="adaptive">
      <UsbPowerPolicy active={active} revision={revisions.mode} />
      <LanPolicy active={active} revision={revisions.mode} />
    </div>
  </div>;
}
