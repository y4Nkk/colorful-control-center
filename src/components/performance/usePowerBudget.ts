import { useEffect, useRef, useState } from "react";
import { previewPowerBudget, readPowerBudget, startPowerBudget, stopPowerBudget, toCommandError,
  type PowerBudgetPreview, type PowerBudgetRequest } from "../../api/client";
import { useDeviceSettings } from "../control/useDeviceSettings";
import { changeBudgetLimit, draftAllocation, emptyBudget, reviewDraft, reviewIdentity, type BudgetDraft } from "./power-budget-draft";

function useBudgetReview(active: boolean, identity: string, request: PowerBudgetRequest | null, gpuId: string | null) {
  const [review, setReview] = useState<{ identity: string; value: PowerBudgetPreview } | null>(null);
  const [error, setError] = useState<ReturnType<typeof toCommandError> | null>(null);
  const [pending, setPending] = useState(false);
  const generation = useRef(0);
  const loading = useRef(false);
  const cancel = () => {
    ++generation.current;
    loading.current = false;
    setPending(false);
    setReview(null);
  };
  useEffect(() => {
    if (!active) {
      cancel();
      setError(null);
    }
    return () => { ++generation.current; loading.current = false; };
  }, [active]);
  const preview = async () => {
    if (!active || !request || loading.current) return;
    const id = ++generation.current;
    loading.current = true;
    setPending(true);
    setError(null);
    try {
      const value = await previewPowerBudget(request);
      if (generation.current === id) setReview({ identity, value });
    } catch (cause) {
      if (generation.current === id) setError(toCommandError(cause));
    } finally {
      if (generation.current === id) { loading.current = false; setPending(false); }
    }
  };
  const differentGpu = review !== null && review.value.gpuId !== gpuId;
  return { review, pending, error, preview, cancel, differentGpu, clearError: () => setError(null),
    stale: review !== null && (identity !== review.identity || !request || differentGpu) };
}

export function usePowerBudget(active: boolean, revision: number, onSettled: () => void) {
  // Psys 的连续样本间隔须小于 3 秒，给窗口与驱动调度留出余量。
  const settings = useDeviceSettings(readPowerBudget, active, revision, 1500);
  const [draft, setDraft] = useState<BudgetDraft>(emptyBudget);
  const view = settings.profile;
  const status = settings.lastProfile?.status;
  const previousOwnership = useRef<string | undefined>(undefined);
  const sessionId = view?.status.sessionId;
  const freeValue = status?.ownsPl1 === status?.ownsPl2 ? null : status?.ownsPl1 ? view?.cpu?.pl2W : view?.cpu?.pl1W;
  const ownership = view && JSON.stringify([sessionId, view.status.stage === "recovery", view.status.ownsPl1, view.status.ownsPl2, freeValue]);
  const { clearActionError } = settings;
  useEffect(() => {
    if (!ownership) return;
    const previous = previousOwnership.current;
    previousOwnership.current = ownership;
    if (previous !== undefined && ownership !== previous) {
      if (sessionId === null) clearActionError();
      onSettled();
    }
  }, [ownership, sessionId, onSettled, clearActionError]);
  const running = !!status && status.stage !== "idle";
  const requested = reviewDraft(view, draft);
  const approval = useBudgetReview(active, reviewIdentity(view, draft), requested.request, draft.gpu?.id ?? null);
  const allocation = draftAllocation(view, draft);
  const edit = (patch: Partial<BudgetDraft>) => {
    if (!active || running || settings.busy) return;
    approval.cancel();
    approval.clearError();
    clearActionError();
    setDraft(previous => ({ ...previous, ...patch }));
  };
  const moveLimit = (side: "cpu" | "gpu", value: number) => {
    const patch = changeBudgetLimit(draft, allocation?.range ?? null, side, value);
    if (patch) edit(patch);
  };
  const preview = () => {
    clearActionError();
    return approval.preview();
  };
  const start = () => {
    const preview = approval.review;
    if (!active || !preview || approval.stale || settings.busy) return;
    approval.cancel();
    void settings.run(async () => {
      await startPowerBudget(preview.value.token);
      setDraft(emptyBudget);
    }, "功耗分配已启用");
  };
  const stop = (sessionId: number) => {
    if (!active || status?.sessionId !== sessionId || settings.busy) return;
    return settings.run(async () => {
      await stopPowerBudget(sessionId);
      setDraft(emptyBudget);
    }, "功耗分配已停止");
  };
  const retry = () => {
    approval.clearError();
    settings.reread();
  };
  return { view, status, running, draft, edit, allocation, moveLimit, requested, approval, preview, start, stop, retry,
    busy: settings.busy, loaded: settings.loaded, error: approval.error?.message ?? settings.error,
    runtimeLimits: { ownsPl1: status?.ownsPl1 === true, ownsPl2: status?.ownsPl2 === true, cpu: view?.cpu ?? null } };
}

export type PowerBudgetModel = ReturnType<typeof usePowerBudget>;
