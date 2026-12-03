import { useId } from "react";
import { DetailsDialog } from "../DetailsDialog";
import { Surface } from "../Surface";
import { ParameterDescriptions } from "../control/ParameterHelp";
import { POWER_BUDGET_HELP } from "../control/parameterDescriptions";
import { TelemetryBackdrop } from "../control/TelemetryBackdrop";
import type { CpuControlState } from "../control/usePowerControl";
import { BudgetActions, BudgetAdminAction, BudgetConfirmation } from "./BudgetActions";
import { PowerBudgetArtwork } from "./PowerBudgetArtwork";
import { CpuPowerBudget, GpuPowerBudget, PlatformPowerBudget } from "./PowerBudgetControls";
import type { PowerBudgetModel } from "./usePowerBudget";

export function PowerBudgetCard({ model, cpu }: { model: PowerBudgetModel; cpu: CpuControlState }) {
  const title = useId();
  const { view } = model;
  const accessDenied = view?.cpuAccessDenied || view?.gpuAccessDenied || view?.platform.kind === "accessDenied";
  return <Surface as="section" variant="group" className="ccc-power-budget" aria-labelledby={title}
    aria-busy={model.busy || cpu.busy || undefined}>
    <header className="ccc-panel-head ccc-budget-stage" data-palette="power-budget">
      <TelemetryBackdrop />
      <h2 className="ccc-panel-title" id={title}>功耗分配</h2>
      <PowerBudgetArtwork />
      <DetailsDialog title="功耗分配说明"><ParameterDescriptions items={POWER_BUDGET_HELP} /></DetailsDialog>
    </header>
    <div className="ccc-budget-content">
      <div className="ccc-budget-grid">
        <PlatformPowerBudget model={model} />
        <CpuPowerBudget model={model} cpu={cpu} />
        <GpuPowerBudget model={model} />
      </div>
      {accessDenied && <div className="ccc-actions ccc-budget-authorization"><BudgetAdminAction /></div>}
      <BudgetActions model={model} cpuBusy={cpu.busy} />
    </div>
    <BudgetConfirmation model={model} cpuBusy={cpu.busy} />
  </Surface>;
}
