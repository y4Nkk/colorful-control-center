import { useId, useState } from "react";
import { SettingRow } from "../GroupCard";
import { FactList, type Fact } from "../FactList";
import { Input } from "../Input";
import { Slider } from "../Slider";
import { Switch } from "../Switch";
import { Loading } from "../Loading";
import { Tabs } from "../Tabs";
import { ScaleSlider } from "../control/ScaleSlider";
import { CpuControlActions } from "../control/CpuControlActions";
import { CPU_PL_MAX, CPU_PL_MIN, type CpuControlState } from "../control/usePowerControl";
import { moveAllocation } from "./power-budget-allocation";
import { connectionIssue, cpuDraftFrom, gpuHasRange, initialAverageScale, milliwatts, platformIssue, wattsFromMw,
  type WritableGpu } from "./power-budget-draft";
import type { PowerBudgetModel } from "./usePowerBudget";

const AVERAGE_TARGET_HINT = "滑块刻度表示平均功耗目标的设定范围。适配器额定功率以铭牌为准，整机上限由固件决定。短时功耗可能超过目标。";

interface WattEditorProps {
  label: string;
  detail?: string;
  text: string | null;
  scale: { min: number; max: number; step: number; value: number } | null;
  marker?: { value: number; label: string };
  dragHint?: string;
  optional?: boolean;
  busy: boolean;
  disabled?: boolean;
  sliderDisabled?: boolean;
  onText: (value: string | null) => void;
  onFinishText?: () => void;
  onSlide: (value: number) => void;
}

function WattEditor({ label, detail, text, scale, marker, dragHint, optional,
  busy, disabled, sliderDisabled, onText, onFinishText, onSlide }: WattEditorProps) {
  const { min, max, step, value } = scale ?? { min: 0, max: 0, step: 1, value: 0 };
  const position = Math.max(min, Math.min(max, value));
  const markerInRange = marker && marker.value >= min && marker.value <= max && marker.value !== position;
  return <div className="ccc-slider ccc-budget-primary ccc-budget-watt-editor">
    <SettingRow label={label} detail={detail}>
      <Input type="number" size="compact" className="ccc-budget-watts ccc-mono" min={optional ? Number.MIN_VALUE : min} max={optional ? undefined : max}
        step={optional ? "any" : step} aria-label={`${label}（W）`} value={text ?? ""} placeholder={optional ? "可选" : undefined}
        disabled={busy || disabled || !scale} onBlur={onFinishText}
        onKeyDown={onFinishText ? event => { if (event.key === "Enter") event.currentTarget.blur(); } : undefined}
        onChange={event => onText(event.currentTarget.validity.badInput ? null : event.currentTarget.value)} />
      <span className="ccc-mono ccc-budget-unit" aria-hidden="true">W</span>
    </SettingRow>
    <Slider aria-label={label} aria-valuetext={!scale ? "未上报" : optional && text === "" ? "未设置" : `${position} W`}
      min={min} max={max} value={position} step={step} marker={markerInRange ? marker : undefined} dragHint={dragHint}
      disabled={disabled || sliderDisabled || !scale || min >= max} busy={busy} onChange={onSlide} />
    {scale && <div className="ccc-slider-scale ccc-mono" aria-hidden="true"><span>{min} W</span><span>{max} W</span></div>}
  </div>;
}

function AllocationToggle({ model }: { model: PowerBudgetModel }) {
  const { draft, allocation, running, busy } = model;
  const value = draft.allocation ?? allocation?.value;
  if (running || !value) return null;
  const label = "锁定 CPU + GPU 功耗上限合计";
  return <>
    <div className="ccc-budget-context">
      <FactList label="CPU 与 GPU 功耗上限合计" layout="settings" compact
        facts={[{ label: "CPU 持续上限 + GPU 设定上限", value: wattsFromMw(value.totalMw) }]} />
    </div>
    <SettingRow className="ccc-budget-switch-row" label={label}>
      <Switch label={label} checked={draft.allocation !== null} disabled={busy}
        onChange={enabled => model.edit({ allocation: enabled ? allocation?.value ?? null : null })} />
    </SettingRow>
  </>;
}

export function PlatformPowerBudget({ model }: { model: PowerBudgetModel }) {
  const { view, draft, status, running } = model;
  const activeTarget = status?.active?.averageTargetW;
  const text = running ? activeTarget?.toString() ?? "" : draft.average;
  const target = Number(text);
  // 草稿开启时固定刻度，后续传感器采样不能移动正在拖动的滑轨。
  const defaults = draft.averageScale ?? (view && initialAverageScale(view));
  const include = (value: number) => defaults && Number.isFinite(value) && value > 0
    ? { ...defaults, min: Math.min(defaults.min, value), max: Math.max(defaults.max, value) } : defaults;
  const range = include(target);
  const scale = range && {
    min: range.min, max: range.max, step: Math.max(range.min, range.max / Number.MAX_SAFE_INTEGER),
    value: Number.isFinite(target) && target > 0 ? target : range.initial,
  };
  const issue = view ? platformIssue(view) : model.loaded ? "整机平台功耗暂无读数。" : null;
  const blocked = running || !draft.cpu || !view || !!view.cpuIssue || view.cpuAccessDenied || !!connectionIssue(view);
  const detail = issue ?? (running ? undefined : draft.cpu
    ? "留空时仅设置功耗上限。" : "先在 CPU 区开启「参与功耗分配」。");
  const change = (value: string | null) => model.edit({ average: value, averageScale: include(Number(value)) });
  return <section className="ccc-tuning-group ccc-budget-platform" data-palette="power-budget" aria-label="整机功耗">
    <h3>整机功耗</h3>
    <AllocationToggle model={model} />
    {detail && <p className="ccc-control-caption ccc-budget-status">{detail}</p>}
    <WattEditor label="整机平均功耗目标" text={text} scale={scale} dragHint={AVERAGE_TARGET_HINT}
      optional busy={model.busy} disabled={blocked || (!!issue && text === "")} sliderDisabled={!!issue}
      onText={change} onSlide={value => change(String(value))} />
  </section>;
}

function CpuBudgetFields({ model, cpu }: { model: PowerBudgetModel; cpu: CpuControlState }) {
  const issueId = useId();
  const { view, draft, running } = model;
  const runtime = cpu.target === "runtime";
  const pending = runtime && !running ? draft.cpu : null;
  const initial = runtime && view ? cpuDraftFrom(view.cpu) : null;
  const issue = runtime && view ? connectionIssue(view) ?? view.cpuIssue
    ?? (view.cpuAccessDenied ? "读取 CPU 即时上限需要访问权限。" : null)
    ?? (!initial ? "缺少有效的 CPU 即时功耗上限。" : null) : null;
  const held = model.runtimeLimits;
  const ownsPl1 = runtime && held.ownsPl1, ownsPl2 = runtime && held.ownsPl2;
  const live = held.cpu ?? model.status?.appliedCpu;
  const limits = cpu.draft?.limits;
  const current = cpu.dirty?.current.limits;
  const livePl1 = pending ? model.view?.cpu?.pl1W : ownsPl1 ? live?.pl1W : null;
  const livePl2 = pending ? model.view?.cpu?.pl2W : ownsPl2 ? live?.pl2W : null;
  const busy = cpu.busy || (runtime && model.busy);
  const locked = !!pending && !!model.draft.allocation;
  const range = locked ? model.allocation?.range : null;
  const minimum = range?.minCpuW ?? CPU_PL_MIN, maximum = range?.maxCpuW ?? CPU_PL_MAX;
  const noRuntime = runtime && !cpu.profile?.msrRuntimeAvailable;
  const unavailable = pending ? !model.view?.cpu || !!model.view.cpuIssue || model.view.cpuAccessDenied
    : cpu.readError !== null || noRuntime;
  const changePl1 = (pl1: number) => {
    if (pending) model.moveLimit("cpu", pl1);
    else cpu.change({ pl1 });
  };
  const changePl2 = (pl2W: number) => {
    if (pending) model.edit({ cpu: locked
      ? { ...pending, pl2W: Math.max(pending.pl1W, pl2W) }
      : { pl1W: Math.min(pending.pl1W, pl2W), pl2W } });
    else cpu.change({ pl2: pl2W });
  };
  const manualDraft = cpu.dirty?.limits;
  const nextLimits = manualDraft ? { pl1W: manualDraft.pl1, pl2W: manualDraft.pl2 } : initial;
  const participationLabel = "参与功耗分配";
  return <>
    {runtime && <SettingRow className="ccc-budget-switch-row" label={participationLabel}>
      <Switch label={participationLabel} describedBy={issue ? issueId : undefined}
        checked={running ? !!model.status?.active?.cpu : !!draft.cpu}
        disabled={running || busy || (!draft.cpu && (!initial || !!issue))}
        onChange={enabled => model.edit({ cpu: enabled ? nextLimits : null, average: "",
          averageScale: enabled && view ? initialAverageScale(view) : null, allocation: null })} />
    </SettingRow>}
    <div className="ccc-budget-status">
      {issue && <p className="ccc-control-caption" id={issueId}>{issue}</p>}
      {noRuntime && cpu.profile && !pending && <p className="ccc-control-caption is-warn">即时调节不可用</p>}
      {(ownsPl1 || ownsPl2) && <p className="ccc-control-caption">本次功耗分配正在管理{ownsPl1 && ownsPl2
        ? " CPU 即时上限" : ownsPl1 ? "持续功耗上限" : "短时功耗上限"}。</p>}
      {!pending && !unavailable && !limits && <p className="ccc-control-caption is-warn">缺少有效的成对功耗读数，暂不可调节功耗上限。</p>}
    </div>
    <ScaleSlider className="ccc-budget-primary" label="持续功耗上限" unit="W" min={minimum} max={maximum} magnetInterval={5}
      current={livePl1 ?? current?.pl1 ?? CPU_PL_MIN} draft={pending?.pl1W ?? (ownsPl1 ? livePl1 : limits?.pl1) ?? CPU_PL_MIN}
      currentText={livePl1 == null ? undefined : String(livePl1)} unavailable={pending ? !model.view?.cpu : !limits && livePl1 == null}
      disabled={unavailable || ownsPl1 || minimum === maximum || (locked && !range)} busy={busy} onChange={changePl1} />
    <ScaleSlider className="ccc-budget-secondary" label="短时功耗上限" unit="W" min={locked ? pending.pl1W : CPU_PL_MIN} max={CPU_PL_MAX} magnetInterval={5}
      current={livePl2 ?? current?.pl2 ?? CPU_PL_MIN} draft={pending?.pl2W ?? (ownsPl2 ? livePl2 : limits?.pl2) ?? CPU_PL_MIN}
      currentText={livePl2 == null ? undefined : String(livePl2)} unavailable={pending ? !model.view?.cpu : !limits && livePl2 == null}
      disabled={unavailable || ownsPl2 || (locked && pending.pl1W === CPU_PL_MAX)} busy={busy} onChange={changePl2} />
  </>;
}

export function CpuPowerBudget({ model, cpu }: { model: PowerBudgetModel; cpu: CpuControlState }) {
  const content = <CpuBudgetFields model={model} cpu={cpu} />;
  return <section className="ccc-tuning-group" data-palette="overview-cpu" aria-label="CPU 功耗上限">
    <h3>CPU 功耗上限</h3>
    <Tabs label="功耗应用方式" compact listClassName="ccc-budget-cpu-scope" panelClassName="ccc-budget-cpu-panel"
      value={cpu.target} onChange={cpu.setTarget} busy={cpu.busy} tabs={[
        { value: "runtime", label: "即时调整", content },
        { value: "saved", label: "保存设置", content },
      ]} />
    <div className="ccc-budget-feedback">
      <CpuControlActions control={cpu} label="CPU" budgetBusy={model.busy} />
    </div>
  </section>;
}

function GpuBudgetFields({ model, gpu, disabled }: { model: PowerBudgetModel; gpu: WritableGpu; disabled: boolean }) {
  const [editing, setEditing] = useState<{ text: string | null } | null>(null);
  const { draft } = model;
  const request = !model.running && draft.gpu?.id === gpu.id ? draft.gpu : null;
  const locked = !!request && !!draft.allocation;
  const range = locked ? model.allocation?.range : null;
  const min = (range?.minGpuMw ?? gpu.minMw) / 1000, max = (range?.maxGpuMw ?? gpu.maxMw) / 1000;
  const blocked = disabled || !request || (locked && !range);
  const slide = (watts: number) => model.moveLimit("gpu", Math.round(watts * 1000));
  const text = locked && editing && !blocked ? editing.text : request?.watts ?? String(gpu.requestedMw / 1000);
  const value = (milliwatts(request?.watts ?? "") ?? gpu.requestedMw) / 1000;
  const change = (value: string | null) => {
    if (!locked) { model.edit({ gpu: { id: gpu.id, watts: value ?? "" } }); return; }
    setEditing({ text: value });
    const mw = milliwatts(value ?? "");
    if (mw !== null && range && moveAllocation(range, "gpu", mw)?.gpuMw === mw) {
      model.moveLimit("gpu", mw);
    }
  };
  const finish = () => {
    const mw = milliwatts(editing?.text ?? "");
    setEditing(null);
    if (!blocked && mw !== null) model.moveLimit("gpu", mw);
  };
  return <WattEditor label="GPU 设定上限" detail={locked ? undefined : gpu.name}
    text={text} scale={{ min, max, step: locked ? 1 : 0.001, value }}
    marker={{ value: gpu.requestedMw / 1000, label: `当前设定上限 ${wattsFromMw(gpu.requestedMw)}` }}
    busy={model.busy} disabled={blocked} onText={change} onFinishText={locked ? finish : undefined} onSlide={slide} />;
}

export function GpuPowerBudget({ model }: { model: PowerBudgetModel }) {
  const issueId = useId();
  const { view, draft, running, busy } = model;
  const gpu = view?.gpu, hasRange = gpuHasRange(gpu);
  const offline = view && connectionIssue(view);
  const issue = view && (view.gpuIssue ?? (view.gpuAccessDenied ? "调整 GPU 功耗上限需要管理员权限。" : null)
    ?? (!hasRange ? "缺少设定值或可调范围，暂不可调。" : null));
  const showSwitch = !!view && (hasRange || !!draft.gpu);
  const readOnly = !!view && !showSwitch;
  const supplyIssue = showSwitch ? offline : null;
  const label = "指定 GPU 功耗上限";
  const facts: Fact[] = [];
  if (gpu?.enforcedMw != null) facts.push({ label: "生效上限", value: wattsFromMw(gpu.enforcedMw) });
  if (gpu?.requestedMw != null) facts.push({ label: "当前设定上限", value: wattsFromMw(gpu.requestedMw) });
  return <section className="ccc-tuning-group ccc-budget-gpu" data-palette="overview-gpu"
    data-read-only={readOnly || undefined} aria-label="GPU 功耗上限">
    <h3>GPU 功耗上限</h3>
    <div className="ccc-budget-context">
      {!model.loaded && <Loading label="正在读取显卡功耗上限…" />}
      {facts.length > 0 && <FactList label="显卡功耗上限读数" layout={readOnly ? "inline" : "settings"} compact facts={facts} />}
    </div>
    {showSwitch && <SettingRow className="ccc-budget-switch-row" label={label}>
      <Switch label={label} describedBy={issue || supplyIssue ? issueId : undefined}
        checked={running ? model.status?.active?.gpuLimitMw != null : !!draft.gpu}
        disabled={running || busy || (!draft.gpu && (!hasRange || !!offline || !!issue))}
        onChange={enabled => model.edit({ gpu: enabled && hasRange ? { id: gpu.id, watts: String(gpu.requestedMw / 1000) } : null, allocation: null })} />
    </SettingRow>}
    {(issue || supplyIssue) && <div className="ccc-budget-status" id={issueId}>
      {issue && <p className="ccc-control-caption">{issue}</p>}
      {supplyIssue && <p className="ccc-control-caption">{supplyIssue}</p>}
    </div>}
    {hasRange && <GpuBudgetFields key={gpu.id} model={model} gpu={gpu} disabled={running || !!offline || !!issue} />}
  </section>;
}
