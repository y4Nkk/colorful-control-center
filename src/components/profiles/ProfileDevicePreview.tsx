import { Icon } from "../Icon";
import type { ProfileSettings } from "../../api/client";
import { Surface } from "../Surface";
import { LightBarPreview } from "../control/LightBarEditor";
import { lightBarSummary } from "../control/lightbar-values";
import { ProfileKeyboardPreview } from "./ProfileKeyboardPreview";
import { ProfilePerkeyPreview } from "./ProfilePerkeyPreview";
import { ProfileKeymapPreview } from "./ProfileKeymapPreview";
import { ProfilePlatformPreview } from "./ProfilePlatformPreview";
import { ProfileBatteryPreview } from "./ProfileBatteryPreview";
import { ProfilePerformancePreview } from "./ProfilePerformancePreview";
import { ProfileLanPreview } from "./ProfileLanPreview";

export function ProfileDevicePreview({ settings }: { settings: ProfileSettings }) {
  return <>
    <ProfilePerformancePreview settings={settings} />
    <ProfileBatteryPreview settings={settings} />
    <ProfilePlatformPreview settings={settings} />
    <ProfileLanPreview settings={settings} />
    <ProfileKeyboardPreview settings={settings} />
    {settings.perkeyLighting && <ProfilePerkeyPreview target={settings.perkeyLighting} />}
    {settings.keymap && <ProfileKeymapPreview target={settings.keymap} />}
    {settings.lightBar && <Surface as="section" variant="group" className="ccc-profile-device" aria-label="档案独立灯条">
      <div className="ccc-profile-values"><h3 className="ccc-icon-title"><Icon name="lighting" />独立灯条</h3><p className="ccc-control-caption">{lightBarSummary(settings.lightBar)}</p>
      </div>
      <LightBarPreview draft={settings.lightBar} />
    </Surface>}
  </>;
}
