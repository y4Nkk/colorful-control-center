import { Button } from "../Button";
import { ConfirmButton } from "../ConfirmButton";
import { Dialog } from "../Dialog";
import { FactList, type Fact } from "../FactList";
import { useAdministrator } from "../AdministratorHost";
import { budgetModeName, wattsFromMw } from "./power-budget-draft";
import type { PowerBudgetModel } from "./usePowerBudget";
import type { PowerBudgetPreview } from "../../api/client";

export function BudgetAdminAction() {
  const admin = useAdministrator();
  return admin.access === "canElevate" ? <Button variant="secondary" size="compact" aria-haspopup="dialog"
    disabled={admin.pending} onClick={() => admin.request()}>以管理员身份重启</Button> : null;
}

function previewFacts(preview: PowerBudgetPreview): Fact[] {
  const { request, cpuBefore, gpuBeforeMw, gpuName, gpuId } = preview;
  const facts: Fact[] = [{ label: "当前原厂模式", value: budgetModeName(preview.mode) }];
  if (request.cpu && cpuBefore) {
    facts.push({ label: "CPU 持续上限", value: `${cpuBefore.pl1W} → ${request.cpu.pl1W} W` },
      { label: "CPU 短时上限", value: `${cpuBefore.pl2W} → ${request.cpu.pl2W} W` });
  }
  if (request.averageTargetW !== null) facts.push({ label: "整机平均功耗目标", value: `${request.averageTargetW} W` });
  if (request.gpuLimitMw !== null && gpuBeforeMw !== null) {
    if (gpuId) facts.push({ label: "目标独显", value: gpuName || gpuId, note: gpuName ? gpuId : undefined });
    facts.push({ label: "GPU 请求上限", value: `${wattsFromMw(gpuBeforeMw)} → ${wattsFromMw(request.gpuLimitMw)}` });
    if (request.cpu) facts.push({ label: "CPU 持续上限 + GPU 请求上限", value: wattsFromMw(Math.round(request.cpu.pl1W * 1000) + request.gpuLimitMw) });
  }
  return facts;
}

export function BudgetConfirmation({ model, cpuBusy }: { model: PowerBudgetModel; cpuBusy: boolean }) {
  const { approval } = model;
  const preview = approval.review?.value;
  return <Dialog title="确认功耗分配" open={!!preview} onClose={approval.cancel} width="narrow"
    actions={<>
      <Button variant="secondary" onClick={approval.cancel}>{approval.stale ? "返回调整" : "取消"}</Button>
      <Button icon="check" disabled={approval.stale || model.busy || cpuBusy} onClick={model.start}>启用功耗分配</Button>
    </>}>
    {preview && <FactList label="功耗分配预览" facts={previewFacts(preview)} />}
    {preview?.request.averageTargetW != null && <p>CPU 上限会随整机平均功耗调整，短时功耗可能超过目标。</p>}
    {approval.stale ? <p className="ccc-control-error" role="alert">{approval.differentGpu
      ? "目标独显已更换，请返回重新选择 GPU 功耗上限。" : "设备状态已变化，请返回重新预览。"}</p> :
      <p>本次分配在插电并保持当前原厂模式时生效。停止后恢复本次接管的上限。</p>}
  </Dialog>;
}

const STAGE_NAMES = { idle: "已停止", running: "功耗分配运行中", unreachable: "整机平均目标暂时无法达到", recovery: "功耗上限待恢复" };

function SessionStatus({ model }: { model: PowerBudgetModel }) {
  const status = model.status;
  if (!status || !model.running) return null;
  const facts: Fact[] = [];
  if (status.active?.averageTargetW != null) {
    facts.push({ label: "整机平均功耗目标", value: `${status.active.averageTargetW} W` },
      { label: "实测平均功耗", value: status.averageW == null ? "采样中" : `${status.averageW.toFixed(1)} W` });
  }
  const id = status.sessionId;
  const restoring = status.stage === "recovery";
  return <>
    <strong role="status" className={status.stage === "running" ? undefined : "ccc-control-caption is-warn"}>{STAGE_NAMES[status.stage]}</strong>
    {status.detail && <p className={restoring ? "ccc-control-error" : "ccc-control-caption"} role={restoring ? "alert" : undefined}>{status.detail}</p>}
    {facts.length > 0 && <FactList label="当前分配" layout="inline" facts={facts} />}
    {id !== null && <div className="ccc-actions">
      <ConfirmButton label={restoring ? "重试恢复功耗上限" : "停止并恢复功耗上限"} confirmLabel="确认恢复"
        revision={String(id)} icon="undo" size="compact" disabled={model.busy}
        onConfirm={() => model.stop(id)}>
        <p>恢复本次接管的{[status.active?.cpu && " CPU 上限", status.active?.gpuLimitMw != null && " GPU 请求上限"].filter(Boolean).join("和") || "功耗上限"}。
          期间由其他程序更改的设置将予以保留。</p>
      </ConfirmButton>
    </div>}
    {restoring && id === null && <div className="ccc-actions">
      <Button variant="secondary" icon="refresh" size="compact" onClick={model.retry}>重新读取恢复状态</Button>
    </div>}
  </>;
}

export function BudgetActions({ model, cpuBusy }: { model: PowerBudgetModel; cpuBusy: boolean }) {
  const { requested, busy, error, approval } = model;
  return <section className="ccc-budget-actions" aria-label="功耗分配操作">
    {error && <div className="ccc-tuning-scope">
      {(!model.running || error !== model.status?.detail) && <p role="alert" className="ccc-control-error">{error}</p>}
      <Button icon="refresh" variant="ghost" size="compact" onClick={model.retry} disabled={busy}>重新读取功耗分配</Button>
    </div>}
    {model.running ? <SessionStatus model={model} /> : <>
      {model.status?.detail && model.status.detail !== error && <p className="ccc-control-caption">{model.status.detail}</p>}
      {requested.issue && <p role="alert" className="ccc-control-error">{requested.issue}</p>}
      <div className="ccc-actions">
        <Button size="compact" icon="apply" disabled={!requested.request || busy || cpuBusy} busy={approval.pending}
          aria-haspopup="dialog" onClick={() => void model.preview()}>预览功耗分配</Button>
      </div>
    </>}
  </section>;
}
