import type { ReactNode } from "react";
import { KeyboardSettingsArtwork } from "./KeyboardSettingsArtwork";
import { applyLightingOptions, restoreLightingOptions, type KeyboardZone, type LightingOptionsValues } from "../../api/client";
import { hexOf } from "../../lib/color";
import { ColorPicker } from "../ColorPicker";
import { ConfigurationAction } from "../ConfigurationAction";
import { FactList } from "../FactList";
import { GroupHeading, SettingRow } from "../GroupCard";
import { Surface } from "../Surface";
import { Switch } from "../Switch";
import { DetailsDialog } from "../DetailsDialog";
import type { useLightingOptions } from "./useLightingOptions";
import { TopCoverEditor } from "./TopCoverEditor";
import { LightingIdleTimer } from "./LightingIdleTimer";
import { booleanText, timerText, zoneText, topCoverText, idleTimerSeconds, lightingOptionChanges, type LightingOptionsDraft } from "./lighting-option-values";

function LogoLight({ current, draft, disabled, onChange, onToggle }: {
  current: KeyboardZone; draft: KeyboardZone; disabled: boolean;
  onChange: (value: KeyboardZone) => void; onToggle: (enabled: boolean) => void;
}) {
  const title = "Logo 灯";
  const color = hexOf(current.color);
  const difference = [current.enabled !== draft.enabled ? booleanText(current.enabled) : null,
    color !== hexOf(draft.color) ? color.toUpperCase() : null].filter(Boolean).join(" · ");
  return <Surface as="div" variant="inset" className="ccc-lighting-option ccc-logo-light">
    <SettingRow label={title} detail={difference && `当前 ${difference}`}>
      <Switch label={`${title}开关`} checked={current.enabled} disabled={disabled} onChange={onToggle} />
      <ColorPicker label={`${title}颜色`} value={draft.color} disabled={disabled} onChange={color => onChange({ ...draft, color })} swatchOnly />
    </SettingRow>
  </Surface>;
}

export function LightingOptions({ model, lightBar }: { model: ReturnType<typeof useLightingOptions>; lightBar: ReactNode }) {
  const { profile, draft, busy, error } = model;
  const title = "灯光策略与外围灯区";
  const summary = profile ? timerText(profile.current.idleTimer) : error ? "读取失败" : "灯光选项不可用。";
  return <Surface as="section" variant="inset" className="ccc-keyboard-entry" aria-label={title}>
    <GroupHeading title={title} level="h3" description={<span role="status">{summary}</span>} actions={<>
      {profile && draft && <DetailsDialog title="配置灯光参数" icon="edit" editor wide busy={busy}>
        {error && <p className="ccc-control-error" role="alert">{error}</p>}
        <LightingOptionsFields model={model} profile={profile} draft={draft} />
      </DetailsDialog>}
      {lightBar}
      <DetailsDialog title="灯光策略说明" label="详情" className="ccc-keyboard-entry-info">
        <p>开启「闲置关灯」后，一段时间没有操作，灯光会自动熄灭。等待时间可以设为 5 秒到 1 小时 59 分 59 秒。</p>
      </DetailsDialog>
    </>} />
    {error && <p className="ccc-control-error" role="alert">{error}</p>}
    <KeyboardSettingsArtwork kind="lighting" />
  </Surface>;
}

type LightingModel = ReturnType<typeof useLightingOptions>;

function LightingOptionsFields({ model: { busy, run, setDraft }, profile, draft }: {
  model: LightingModel;
  profile: NonNullable<LightingModel["profile"]>;
  draft: LightingOptionsDraft;
}) {
  const update = (patch: Partial<LightingOptionsDraft>) => setDraft(previous => previous ? { ...previous, ...patch } : previous);
  const timer = draft.idleTimer;
  const seconds = idleTimerSeconds(timer);
  const values: LightingOptionsValues | null = seconds !== null && (!timer.enabled || seconds >= 5)
    ? { ...draft, idleTimer: { enabled: timer.enabled, seconds } } : null;
  const compatible = (draft.bootOverride === null) === (profile.current.bootOverride === null)
    && (draft.logo === null) === (profile.current.logo === null)
    && (draft.topCover === null) === (profile.current.topCover === null)
    && (draft.topCover === null || Number.isInteger(draft.topCover.brightness) && draft.topCover.brightness >= 0 && draft.topCover.brightness <= 4);
  const dirty = !!values && JSON.stringify(profile.current) !== JSON.stringify(values);
  const request = values ? { expectedRevision: profile.revision, values } : null;
  const apply = (patch: Partial<LightingOptionsValues>) => {
    if (busy) return;
    void run(() => applyLightingOptions({ expectedRevision: profile.revision, values: { ...profile.current, ...patch } }), "灯光选项已回读", false);
  };
  return <div className="ccc-keyboard-dialog-fields">
    <div className="ccc-lighting-options-grid">
      <LightingIdleTimer timer={timer} seconds={seconds} disabled={busy} onChange={idleTimer => update({ idleTimer })}
        onToggle={enabled => apply({ idleTimer: { enabled, seconds: enabled ? Math.max(5, profile.current.idleTimer.seconds) : profile.current.idleTimer.seconds } })} />
      {draft.bootOverride !== null && <Surface as="div" variant="inset" className="ccc-lighting-option">
        <SettingRow label="开机灯效覆盖">
          <Switch label="覆盖开机灯效" checked={draft.bootOverride} disabled={busy} onChange={bootOverride => apply({ bootOverride })} />
        </SettingRow>
      </Surface>}
      {draft.logo && profile.current.logo && <LogoLight current={profile.current.logo} draft={draft.logo} disabled={busy}
        onChange={logo => update({ logo })} onToggle={enabled => apply({ logo: { ...profile.current.logo!, enabled } })} />}
      {draft.topCover && profile.current.topCover && <TopCoverEditor current={profile.current.topCover} draft={draft.topCover} disabled={busy} onChange={topCover => update({ topCover })} />}
    </div>
    {!profile.capabilities.peripheralSupportKnown && <p className="ccc-control-caption">外围灯区能力未知。</p>}
    {!compatible && <p className="ccc-control-error" role="alert">请按当前设备支持的项目重新编辑。</p>}
    <ConfigurationAction label="灯光策略与外围灯区" applyLabel="保存灯光参数" revision={JSON.stringify(request)} disabled={busy || !compatible || !dirty}
      onConfirm={() => request ? run(() => applyLightingOptions(request), "灯光选项已写入") : undefined}>
      {values && <FactList compact facts={lightingOptionChanges(profile.current, values)} />}
    </ConfigurationAction>
    <ConfigurationAction label="灯光策略与外围灯区" revision={profile.revision} restore disabled={busy || !profile.canRestore}
      onConfirm={() => run(() => restoreLightingOptions(profile.revision), "灯光选项已恢复")}>
      {profile.initial && <p className="ccc-control-caption">恢复目标：{timerText(profile.initial.idleTimer)}
        {profile.initial.bootOverride !== null ? `；开机灯效覆盖${booleanText(profile.initial.bootOverride)}` : ""}
        {profile.initial.topCover ? `；独立顶盖${topCoverText(profile.initial.topCover)}` : ""}
        {profile.initial.logo ? `；Logo 灯${zoneText(profile.initial.logo)}` : ""}</p>}
      <p>只还原这些选项，保留当前键盘灯效。</p>
    </ConfigurationAction>
  </div>;
}
