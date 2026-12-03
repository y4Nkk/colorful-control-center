import { Icon } from "../Icon";
import { applyKeyboardLighting } from "../../api/client";
import { ConfigurationAction } from "../ConfigurationAction";
import { FactList } from "../FactList";
import { DetailsDialog } from "../DetailsDialog";
import { ScaleSlider } from "./ScaleSlider";
import { KeyboardEffectEditor } from "./KeyboardEffectEditor";
import { hexOf } from "../../lib/color";
import { KEYBOARD_ZONE_NAMES, usesZoneColors, type useKeyboardLighting } from "./useKeyboardLighting";
import { KeyboardBacklightVisual } from "./KeyboardBacklightVisual";
import { KeyboardLightingCard } from "./KeyboardLightingCard";
import { LightingWorkbench } from "./LightingWorkbench";

export function KeyboardLighting({ state }: { state: ReturnType<typeof useKeyboardLighting> }) {
  const { profile, family, brightness, effect, busy, error, request, run } = state;
  const unsupported = profile?.detectedFamily === "unknown" || profile?.detectedFamily === "none";
  const disabled = busy || !profile?.available || unsupported;
  const actions = <DetailsDialog title="键盘灯诊断" label="详情">
    {profile?.warnings.map(warning => <p key={warning} className="ccc-control-caption is-warn"><Icon name="warning" size={16} />{warning}</p>)}
    <p className="ccc-control-caption">键盘灯类型 {profile?.detectedType ?? "未知"}{profile?.detectionSource && ` · ${profile.detectionSource}`}</p>
    {profile?.unavailableReason && <p className="ccc-control-caption">{profile.unavailableReason}</p>}
  </DetailsDialog>;
  const notice = error && <p role="alert" className="ccc-control-error">{error}</p>;
  const current = profile?.current;
  const apply = <ConfigurationAction label="键盘灯光" applyLabel={family === "white" ? "应用键盘亮度" : "应用键盘配色"}
    revision={JSON.stringify([current, request])} disabled={disabled || !request || !state.dirty}
    onConfirm={() => request ? run(() => applyKeyboardLighting(request)) : undefined}>
    {family === "white" && <FactList compact facts={[
      { label: "亮度", value: `${current?.enabled ? `${current.brightnessLevel} 级` : "关闭"} → ${brightness > 0 ? `${brightness} 级` : "关闭"}` },
    ]} />}
    {family === "zoneRgb" && <KeyboardColorFacts effect={effect} allColor={state.allColor} zones={state.zones} />}
  </ConfigurationAction>;
  if (profile?.available && family === "zoneRgb") return <KeyboardEffectEditor actions={actions} effect={effect} setEffect={state.chooseEffect}
    allColor={state.allColor} setAllColor={state.setAllColor} zones={state.zones} setZones={state.setZones} toggleZone={state.toggleZone}
    brightness={brightness} unavailable={!current} setBrightness={state.chooseBrightness} disabled={disabled} dirty={state.dirty}>
    {notice}{apply}
  </KeyboardEffectEditor>;
  const white = profile?.available && family === "white";
  const whiteLevel = state.dirty ? brightness : current?.brightnessLevel ?? null;
  const whiteEnabled = state.dirty ? brightness > 0 : current?.enabled ?? null;
  return <KeyboardLightingCard title="键盘灯光" actions={actions} level={white ? whiteEnabled === false ? 0 : whiteLevel : undefined}
    preview={white && <KeyboardBacklightVisual label={state.dirty ? "目标亮度" : "当前保存亮度"} maximum={5} showLevel={false}
      level={whiteLevel} enabled={whiteEnabled} />}>
    {notice}
    {!profile?.available && profile?.unavailableReason && <p role="status" className="ccc-control-caption">{profile.unavailableReason}</p>}
    {profile?.available && unsupported && <p className="ccc-control-caption is-warn">{profile.detectedFamily === "unknown" ? "未能识别键盘灯类型" : "未检测到键盘背光"}</p>}
    {white && <>
      <LightingWorkbench settings={<ScaleSlider label="亮度" unit="级" min={0} max={5} current={current?.enabled ? current.brightnessLevel : 0}
        draft={brightness} disabled={disabled} onChange={state.setBrightness} />} />
      {apply}
    </>}
  </KeyboardLightingCard>;
}

function KeyboardColorFacts({ effect, allColor, zones }: Pick<ReturnType<typeof useKeyboardLighting>, "effect" | "allColor" | "zones">) {
  if (usesZoneColors(effect)) return <FactList compact facts={zones.map((zone, index) => ({
    label: KEYBOARD_ZONE_NAMES[index], icon: "lighting", format: zone.enabled ? "code" : undefined,
    value: `${zone.enabled ? "" : "关闭 · "}${hexOf(zone.color)}`,
  }))} />;
  return effect === "solid" ? <FactList compact facts={[{ label: "颜色", icon: "lighting", format: "code", value: hexOf(allColor) }]} /> : null;
}
