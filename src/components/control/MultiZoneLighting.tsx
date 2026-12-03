import { useState } from "react";
import { applyMultiZoneLighting, restoreMultiZoneLighting, type MultiZoneValues } from "../../api/client";
import { Button } from "../Button";
import { ConfigurationAction } from "../ConfigurationAction";
import { DetailsDialog } from "../DetailsDialog";
import { OemConflictAction } from "../OemConflictAction";
import { KeyboardLightingCard } from "./KeyboardLightingCard";
import { KeyboardLightingPreview } from "./KeyboardLightingPreview";
import { MultiZoneColors } from "./MultiZoneColors";
import { MultiZoneEditor } from "./MultiZoneEditor";
import { multiZoneSummary, multiZoneChanges, MULTI_ZONE_MODES } from "./multizone-values";
import type { useMultiZoneLighting } from "./useMultiZoneLighting";

export function MultiZoneLighting({ model }: { model: ReturnType<typeof useMultiZoneLighting> }) {
  const { profile, draft, busy, run, error } = model;
  const [colorTarget, setColorTarget] = useState("0");
  if (!profile && !error) return null;
  const current = profile?.current;
  const compatible = !!profile && !!draft && JSON.stringify(profile.capabilities) === JSON.stringify(draft.capabilities);
  const dirty = !!current && !!draft && JSON.stringify(current) !== JSON.stringify(draft.values);
  const disabled = busy || !!profile?.blockedReason || !compatible || !current;
  const apply = (patch: Partial<MultiZoneValues>) => {
    if (!profile || !current || disabled) return;
    const target = { capabilities: profile.capabilities, values: { ...current, ...patch } };
    void run(() => applyMultiZoneLighting(profile.revision, target), "多区键盘设置已回读", false);
  };
  const displayed = compatible && draft ? draft.values : current;
  const level = displayed?.enabled ? displayed.brightness : 0;
  const mode = MULTI_ZONE_MODES.find(item => item.value === String(displayed?.mode))?.label;
  const target = (colorTarget === "lightBar" && !displayed?.lightBar) || (colorTarget === "cover" && !displayed?.cover) ? "0" : colorTarget;
  const selectedZone = displayed?.mode === 1 && target !== "lightBar" && target !== "cover" ? Number(target) : undefined;
  return <KeyboardLightingCard title="多区键盘灯" level={displayed ? level : undefined}
    description={displayed && <>{mode && `${mode} · `}<span>{dirty && compatible ? "草稿预览" : "键盘预览"}</span></>}
    preview={displayed && <KeyboardLightingPreview brightness={level} maximum={4} selected={selectedZone}
      zones={displayed.zones.map(color => ({ enabled: displayed.enabled, color: displayed.mode === 1 ? color : null }))} />}
    actions={current && <DetailsDialog title="当前保存配置">
      <p>{multiZoneSummary(current)}</p>
      <MultiZoneColors values={current} label="当前多区颜色预设" />
    </DetailsDialog>}>
    {error && <p className="ccc-control-error" role="alert">{error}</p>}
    <OemConflictAction issues={[error, profile?.blockedReason]} disabled={busy} onClosed={model.onConflictClosed} />
    {profile && <>
      {profile.blockedReason && <p className="ccc-control-error">{profile.blockedReason}</p>}
      {!profile.capabilities.lightBarEnabled && <p className="ccc-control-caption">平台已关闭灯条区，保留其原有颜色。</p>}
      {current && compatible && draft ? <>
        <MultiZoneEditor current={current} draft={draft.values} disabled={disabled} colorTarget={target} onColorTarget={setColorTarget}
          onChange={values => model.setDraft({ ...draft, values })} onApply={apply} />
        <ConfigurationAction revision={JSON.stringify([profile.revision, draft])} label="多区键盘灯" applyLabel="应用多区灯光参数"
          disabled={disabled || !dirty} onConfirm={() => run(() => applyMultiZoneLighting(profile.revision, draft), "多区命令已发送并核对保存值")}>
          <p>{multiZoneChanges(current, draft.values)}</p>
          <MultiZoneColors values={draft.values} label="目标多区颜色预设" />
        </ConfigurationAction>
      </> : current ? <>
        <p className="ccc-control-caption">能力已变化，旧草稿保留，请载入当前配置后编辑。</p>
        <div className="ccc-actions"><Button variant="secondary" disabled={busy}
          onClick={() => model.setDraft(structuredClone({ capabilities: profile.capabilities, values: current }))}>载入当前多区草稿</Button></div>
      </> : <p className="ccc-control-error">{profile.unavailableReason ?? "保存值未知，未开放新设置"}</p>}
      <ConfigurationAction label="多区键盘灯" revision={profile.revision} restore disabled={busy || !profile.canRestore || !!profile.blockedReason}
        onConfirm={() => run(() => restoreMultiZoneLighting(profile.revision), "多区键盘初始配置已恢复")}>
        {profile.initial ? <><p>{multiZoneSummary(profile.initial)}</p><MultiZoneColors values={profile.initial} label="初始多区颜色预设" /></>
          : <p>恢复首次修改前的多区设置。</p>}
      </ConfigurationAction>
    </>}
  </KeyboardLightingCard>;
}
