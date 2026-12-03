import { useCallback, useEffect, useRef, useState } from "react";
import {
  applySavedCpu, applyRuntimeCpu,
  readPowerProfile, type PowerProfile, type PowerValues, type BudgetCpuLimits, type CpuControls,
} from "../../api/client";
import { toast } from "../use-toast";
import type { DiffItem } from "./DiffPreview";

type PowerTarget = "runtime" | "saved";
type CpuControl = "limits" | "voltage";
type AppliedControl = { target: PowerTarget; field: CpuControl };
export const CPU_PL_MIN = 35;
export const CPU_PL_MAX = 157;
interface PowerLimits { pl1: number; pl2: number }
interface RuntimeOwnership { ownsPl1: boolean; ownsPl2: boolean; cpu: BudgetCpuLimits | null }
interface PowerDraft { limits: PowerLimits | null; coreMv: number; gtMv: number }
type PowerDrafts = Record<PowerTarget, PowerDraft | null>;
type PowerPatch = Partial<PowerLimits & Omit<PowerDraft, "limits">>;
const powerTargets = ["runtime", "saved"] as const;
const valuesOf = (profile: PowerProfile, target: PowerTarget): PowerValues => target === "runtime" ? profile.runtime : profile;
const sameLimits = (a: PowerLimits | null, b: PowerLimits | null) => a?.pl1 === b?.pl1 && a?.pl2 === b?.pl2;
const editableLimit = (value: number | null) => {
  if (value == null) return null;
  const rounded = Math.round(value);
  return rounded >= CPU_PL_MIN && rounded <= CPU_PL_MAX ? rounded : null;
};

const draftOf = (profile: PowerProfile, target: PowerTarget, held?: RuntimeOwnership): PowerDraft => {
  const values = valuesOf(profile, target);
  const partial = target === "runtime" && !!held && held.ownsPl1 !== held.ownsPl2;
  // 恢复时自由字段也可能已超出界面可写范围，保留实读值作为修正起点。
  const readLimit = partial ? (watts: number | null) =>
    watts != null && Number.isFinite(watts) && watts >= 0 ? Math.round(watts) : null : editableLimit;
  const pl1 = readLimit(values.pl1W ?? (target === "saved" ? profile.defaultPl1W : null));
  const pl2 = readLimit(values.pl2W ?? (target === "saved" ? profile.defaultPl2W : null));
  const legalPeer = !partial || (held.ownsPl1 ? (values.pl1W ?? Infinity) <= CPU_PL_MAX : (values.pl2W ?? -Infinity) >= CPU_PL_MIN);
  return {
    limits: legalPeer && pl1 != null && pl2 != null && (pl1 <= pl2 || partial)
      ? { pl1, pl2 } : null,
    coreMv: Math.round(values.coreOffsetMv ?? 0), gtMv: Math.round(values.gtOffsetMv ?? 0),
  };
};
const plFrom = (value: number | null | undefined) => value == null ? "未上报" : `${Math.round(value)} W`;

function powerChanges(profile: PowerProfile, target: PowerTarget, draft: PowerDraft, held?: RuntimeOwnership) {
  const values = valuesOf(profile, target);
  const current = draftOf(profile, target, held);
  const coreReady = values.coreOffsetMv != null;
  const gtReady = values.gtOffsetMv != null;
  const runtime = target === "runtime" ? held : undefined;
  const limits = current.limits && draft.limits && (
    (!runtime?.ownsPl1 && current.limits.pl1 !== draft.limits.pl1) || (!runtime?.ownsPl2 && current.limits.pl2 !== draft.limits.pl2)
  ) ? draft.limits : null;
  const pl1W = !runtime?.ownsPl1 ? limits?.pl1 ?? null : null;
  const pl2W = !runtime?.ownsPl2 ? limits?.pl2 ?? null : null;
  const core = coreReady && current.coreMv !== draft.coreMv;
  const gt = gtReady && current.gtMv !== draft.gtMv;
  const items: Record<CpuControl, DiffItem[]> = { limits: [], voltage: [] };
  if (pl1W != null) items.limits.push({ label: "持续功耗上限", from: plFrom(values.pl1W), to: `${pl1W} W` });
  if (pl2W != null) items.limits.push({ label: "短时功耗上限", from: plFrom(values.pl2W), to: `${pl2W} W` });
  if (core) items.voltage.push({ label: "核心电压偏移", from: `${current.coreMv} mV`, to: `${draft.coreMv} mV` });
  if (gt) items.voltage.push({ label: "核显电压偏移", from: `${current.gtMv} mV`, to: `${draft.gtMv} mV` });
  return { current, coreReady, gtReady, limits, pl1W, pl2W, core, gt, items };
}

function refreshDrafts(drafts: PowerDrafts, before: PowerProfile | null, next: PowerProfile, applied: AppliedControl | null) {
  const refresh = (target: PowerTarget) => {
    const draft = drafts[target];
    const fresh = draftOf(next, target);
    if (!before || !draft) return fresh;
    const changes = powerChanges(before, target, draft);
    const reset = applied?.target === target ? applied.field : null;
    return {
      limits: reset !== "limits" && changes.limits && sameLimits(changes.current.limits, fresh.limits) ? draft.limits : fresh.limits,
      coreMv: reset !== "voltage" && changes.core ? draft.coreMv : fresh.coreMv,
      gtMv: reset !== "voltage" && changes.gt ? draft.gtMv : fresh.gtMv,
    };
  };
  return { runtime: refresh("runtime"), saved: refresh("saved") };
}

function effectiveDraft(current: PowerProfile | null, scope: PowerTarget, draft: PowerDraft | null, held: RuntimeOwnership) {
  if (!current || !draft || scope !== "runtime" || (!held.ownsPl1 && !held.ownsPl2)) return draft;
  const live = draftOf(current, scope, held).limits;
  if (!live || !draft.limits) return { ...draft, limits: live };
  const peer1 = current.runtime.pl1W ?? live.pl1, peer2 = current.runtime.pl2W ?? live.pl2;
  return { ...draft, limits: {
    pl1: held.ownsPl1 || draft.limits.pl1 === live.pl1 ? live.pl1 : Math.min(draft.limits.pl1, Math.floor(peer2)),
    pl2: held.ownsPl2 || draft.limits.pl2 === live.pl2 ? live.pl2 : Math.max(draft.limits.pl2, Math.ceil(peer1)),
  } };
}

function changeLimits(limits: PowerLimits | null, pl1: number | undefined, pl2: number | undefined,
  held: RuntimeOwnership | null, peer: PowerValues | undefined) {
  if (!limits) return null;
  if (pl1 != null && !held?.ownsPl1) return held?.ownsPl2
    ? { ...limits, pl1: Math.min(pl1, Math.floor(peer?.pl2W ?? limits.pl2)) } : { pl1, pl2: Math.max(pl1, limits.pl2) };
  if (pl2 != null && !held?.ownsPl2) return held?.ownsPl1
    ? { ...limits, pl2: Math.max(pl2, Math.ceil(peer?.pl1W ?? limits.pl1)) } : { pl1: Math.min(pl2, limits.pl1), pl2 };
  return limits;
}

function powerReviews(profile: PowerProfile | null, drafts: PowerDrafts, held: RuntimeOwnership, field: CpuControl,
  allocating: boolean, apply: (applied: AppliedControl, controls: CpuControls) => Promise<void>) {
  if (!profile) return [];
  return powerTargets.flatMap(target => {
    if (target === "runtime" && (!profile.msrRuntimeAvailable || (field === "limits" && allocating))) return [];
    const draft = effectiveDraft(profile, target, drafts[target], held);
    if (!draft) return [];
    const change = powerChanges(profile, target, draft, held);
    const items = change.items[field];
    if (!items.length) return [];
    const controls = field === "limits"
      ? { pl1W: change.pl1W, pl2W: change.pl2W, coreOffsetMv: null, gtOffsetMv: null }
      : { pl1W: null, pl2W: null, coreOffsetMv: change.core ? draft.coreMv : null, gtOffsetMv: change.gt ? draft.gtMv : null };
    return [{ target, items, apply: () => apply({ target, field }, controls) }];
  });
}

export function usePowerControl(active: boolean, revision: number, held: RuntimeOwnership, allocating: boolean) {
  const [profile, setProfile] = useState<PowerProfile | null>(null);
  const [drafts, setDrafts] = useState<PowerDrafts>({ runtime: null, saved: null });
  const [targets, setTargets] = useState<Record<CpuControl, PowerTarget>>({ limits: "runtime", voltage: "runtime" });
  const [actionErrors, setActionErrors] = useState<Record<CpuControl, string | null>>({ limits: null, voltage: null });
  const [readError, setReadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const previous = useRef<PowerProfile | null>(null);
  const loadId = useRef(0);
  const load = useCallback(async (applied: AppliedControl | null) => {
    const id = ++loadId.current;
    let next: PowerProfile;
    try { next = await readPowerProfile(); }
    catch (error) { if (id === loadId.current) setReadError(String(error)); return false; }
    if (id !== loadId.current) return false;
    const before = previous.current;
    setDrafts(current => refreshDrafts(current, before, next, applied));
    if (!before && !next.msrRuntimeAvailable) setTargets({ limits: "saved", voltage: "saved" });
    previous.current = next; setProfile(next); setReadError(null);
    return true;
  }, []);
  useEffect(() => {
    if (!active || running.current) return;
    void load(null);
    return () => { if (!running.current) ++loadId.current; };
  }, [active, revision, load]);
  const run = async (applied: AppliedControl, controls: CpuControls) => {
    if (!active || running.current || readError !== null) return;
    const { field, target } = applied;
    running.current = true; ++loadId.current; setBusy(true);
    try {
      const result = await (target === "runtime" ? applyRuntimeCpu : applySavedCpu)(controls);
      if (!result.ok) throw new Error(result.message);
      const refreshed = await load(applied);
      setActionErrors(previous => ({ ...previous, [field]: null }));
      if (refreshed) toast({ kind: "success", title: target === "saved" ? "设置已保存" : "实时值已回读确认" });
    } catch (cause) {
      await load(null);
      setActionErrors(previous => ({ ...previous, [field]: String(cause) }));
    } finally { running.current = false; setBusy(false); }
  };
  const current = profile && (held.ownsPl1 || held.ownsPl2) && held.cpu
    ? { ...profile, runtime: { ...profile.runtime, pl1W: held.ownsPl1 ? held.cpu.pl1W : profile.runtime.pl1W,
      pl2W: held.ownsPl2 ? held.cpu.pl2W : profile.runtime.pl2W } } : profile;
  const change = (target: PowerTarget, patch: PowerPatch) => setDrafts(previousDrafts => {
    const value = previousDrafts[target];
    if (!value || running.current) return previousDrafts;
    const { pl1, pl2, ...voltage } = patch;
    const limits = pl1 !== undefined || pl2 !== undefined
      ? changeLimits(effectiveDraft(current, target, value, held)?.limits ?? null,
        pl1, pl2, target === "runtime" ? held : null, current?.runtime) : value.limits;
    return { ...previousDrafts, [target]: { ...value, ...voltage, limits } };
  });
  const control = (field: CpuControl) => {
    const target = targets[field];
    const draft = effectiveDraft(current, target, drafts[target], held);
    const dirty = current && draft ? powerChanges(current, target, draft, held) : null;
    const error = [actionErrors[field], readError].filter(Boolean).join("；") || null;
    return { profile, busy, readError, error, target, draft, dirty, change: (patch: PowerPatch) => change(target, patch),
      setTarget: (value: PowerTarget) => setTargets(previous => ({ ...previous, [field]: value })),
      reviews: powerReviews(current, drafts, held, field, allocating, run),
      retry: async () => {
        if (active && !running.current && await load(null)) setActionErrors(previous => ({ ...previous, [field]: null }));
      } };
  };
  return { limits: control("limits"), voltage: control("voltage") };
}

export type CpuControlState = ReturnType<typeof usePowerControl>["limits"];
