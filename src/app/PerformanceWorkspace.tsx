import { useEffect, useRef } from "react";
import { CoolingPanel } from "../components/control/CoolingPanel";
import { usePowerControl } from "../components/control/usePowerControl";
import { OemPowerMode } from "../components/control/OemPowerMode";
import { CpuTuning } from "../components/performance/CpuTuning";
import { GpuTuning } from "../components/performance/GpuTuning";
import { PowerBudgetCard } from "../components/performance/PowerBudgetCard";
import { usePowerBudget } from "../components/performance/usePowerBudget";
import { useOverviewVisible } from "./useSystemOverview";
import type { HardwareWorkspaceProps } from "./useControlModel";

export function PerformanceWorkspace({ active, model, fanRequest, cpuName }: HardwareWorkspaceProps & {
  fanRequest: number; cpuName: string | null;
}) {
  const { revisions } = model;
  const visible = useOverviewVisible();
  const budget = usePowerBudget(active && visible, revisions.power + revisions.gpu + revisions.mode, model.refreshAll);
  const cpu = usePowerControl(active, revisions.power, budget.runtimeLimits, budget.draft.cpu !== null && !budget.running);
  const workspace = useRef<HTMLDivElement>(null);
  const fanSettings = useRef<HTMLDivElement>(null);
  const handled = useRef(0);
  useEffect(() => {
    if (!active || handled.current === fanRequest) return;
    const content = workspace.current;
    const target = fanSettings.current;
    if (!content || !target) return;
    const locate = () => target.scrollIntoView({ block: "start", behavior: "instant" });
    const resize = new ResizeObserver(locate);
    const interaction = new AbortController();
    const stop = () => {
      resize.disconnect();
      interaction.abort();
    };
    const frame = requestAnimationFrame(() => {
      target.focus({ preventScroll: true });
      locate();
      // 上方模块异步回读会改变散热控制的纵向位置。
      resize.observe(content);
      for (const event of ["pointerdown", "wheel", "keydown"]) {
        window.addEventListener(event, stop, { capture: true, signal: interaction.signal });
      }
      handled.current = fanRequest;
    });
    return () => {
      cancelAnimationFrame(frame);
      stop();
    };
  }, [active, fanRequest]);
  return <div className="ccc-control" ref={workspace}>
    <OemPowerMode active={active} revision={revisions.mode} onSettled={() => model.refreshAfterControl("mode")} />
    <div className="ccc-module-grid" data-module-layout="tuning">
      <CpuTuning active={active} cpuName={cpuName} voltage={cpu.voltage} budgetBusy={budget.busy} />
      <GpuTuning active={active} revision={revisions.gpu} onSettled={() => model.refreshAfterControl("gpu")} gpuId={budget.view?.gpu?.id} />
    </div>
    <PowerBudgetCard model={budget} cpu={cpu.limits} />
    <div ref={fanSettings} className="ccc-control" tabIndex={-1}>
      <CoolingPanel active={active} visible={visible} revision={revisions.cooling} onSettled={model.refreshAfterControl} />
    </div>
  </div>;
}
