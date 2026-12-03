import { Icon } from "../Icon";
import { Surface } from "../Surface";
import { Tabs } from "../Tabs";
import { CpuControlActions } from "../control/CpuControlActions";
import { ScaleSlider } from "../control/ScaleSlider";
import { ParameterDescriptions } from "../control/ParameterHelp";
import { CPU_TUNING_HELP } from "../control/parameterDescriptions";
import { TuningPanelHeader } from "../control/TuningPanelHeader";
import type { CpuControlState } from "../control/usePowerControl";

const TITLE = "CPU 调校";

export function CpuTuning({ active, cpuName, voltage, budgetBusy }: {
  active: boolean; cpuName: string | null; voltage: CpuControlState; budgetBusy: boolean;
}) {
  const { profile, draft, dirty, busy, readError, target } = voltage;
  const unavailable = target === "runtime" && !profile?.msrRuntimeAvailable;
  const disabled = readError !== null || unavailable;
  const content = draft && dirty && <section className="ccc-tuning-group" aria-label="电压偏移">
    <h3>电压偏移</h3>
    {unavailable && <p className="ccc-control-caption is-warn">即时调节不可用</p>}
    <div className="ccc-tuning-offsets">
      <ScaleSlider label="核心电压偏移" unit="mV" min={-150} max={50} magnetInterval={25}
        current={dirty.current.coreMv} draft={draft.coreMv} unavailable={!dirty.coreReady} disabled={disabled}
        busy={busy} onChange={coreMv => voltage.change({ coreMv })} />
      <ScaleSlider label="核显电压偏移" unit="mV" min={-150} max={0} magnetInterval={25}
        current={dirty.current.gtMv} draft={draft.gtMv} unavailable={!dirty.gtReady} disabled={disabled}
        busy={busy} onChange={gtMv => voltage.change({ gtMv })} />
    </div>
  </section>;
  return <Surface as="section" variant="group" className="ccc-tuning-card" aria-label={TITLE} aria-busy={busy || undefined}>
    <TuningPanelHeader kind="cpu" active={active} title={TITLE} hardwareName={cpuName} detailsTitle="CPU 参数与诊断">
      <ParameterDescriptions items={CPU_TUNING_HELP} />
      {profile && [...profile.warnings, ...profile.runtimeWarnings, profile.msrRuntimeError].filter(Boolean)
        .map((warning, index) => <p key={index} className="ccc-control-caption is-warn"><Icon name="warning" size={16} />{warning}</p>)}
    </TuningPanelHeader>
    <div className="ccc-tuning-body">
      {content && <Tabs label="电压应用方式" compact listClassName="ccc-cpu-scope" value={target}
        onChange={voltage.setTarget} busy={busy} tabs={[
          { value: "runtime", label: "即时调整", content },
          { value: "saved", label: "保存设置", content },
        ]} />}
      <CpuControlActions control={voltage} label="CPU 电压" budgetBusy={budgetBusy} />
    </div>
  </Surface>;
}
