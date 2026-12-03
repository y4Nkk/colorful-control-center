import type { CurvePoints, FanPointSet } from "../../api/client";

export type CurveDraft = Required<CurvePoints> & { d4Pct: number };

export const CURVE_POINTS = [
  { id: "p1", label: "T1", temperature: "t1", strength: "d1Pct" },
  { id: "p2", label: "T2", temperature: "t2", strength: "d2Pct" },
  { id: "p3", label: "T3", temperature: "t3", strength: "d3Pct" },
  { id: "p4", label: "T4", temperature: "t4", strength: "d4Pct" },
] as const;

export const CURVE_TEMP_MAX = 100;
const CURVE_DUTY_MIN = 20;

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return Math.round(min);
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function resolveCurve(live: FanPointSet, target: CurvePoints = live): CurveDraft {
  return {
    t1: target.t1 ?? live.t1,
    d1Pct: target.d1Pct ?? live.d1Pct,
    t2: target.t2,
    d2Pct: target.d2Pct,
    t3: target.t3,
    d3Pct: target.d3Pct,
    t4: target.t4 ?? live.t4,
    d4Pct: live.d4Pct,
  };
}

export function curveChange(live: FanPointSet, draft: CurveDraft, saved?: CurvePoints): CurvePoints {
  return {
    ...(saved?.t1 !== undefined || draft.t1 !== live.t1 ? { t1: draft.t1 } : {}),
    ...(saved?.d1Pct !== undefined || draft.d1Pct !== live.d1Pct ? { d1Pct: draft.d1Pct } : {}),
    t2: draft.t2,
    d2Pct: draft.d2Pct,
    t3: draft.t3,
    d3Pct: draft.d3Pct,
    ...(saved?.t4 !== undefined || draft.t4 !== live.t4 ? { t4: draft.t4 } : {}),
  };
}

export function sameDraft(a: CurveDraft, b: CurveDraft): boolean {
  return CURVE_POINTS.every(point => a[point.temperature] === b[point.temperature] && a[point.strength] === b[point.strength]);
}

export function pointLimits(draft: CurveDraft, index: number) {
  const point = CURVE_POINTS[index];
  const previous = CURVE_POINTS[index - 1];
  const next = CURVE_POINTS[index + 1];
  const strength = draft[point.strength];
  const minimum = previous ? Math.max(CURVE_DUTY_MIN, draft[previous.strength] + 1) : CURVE_DUTY_MIN;
  const maximum = next ? draft[next.strength] - 1 : strength;
  return {
    temp: {
      min: previous ? draft[previous.temperature] + 1 : 0,
      max: next ? draft[next.temperature] - 1 : CURVE_TEMP_MAX,
    },
    duty: next && minimum <= maximum ? { min: minimum, max: maximum } : { min: strength, max: strength },
  };
}

export function movePoint(draft: CurveDraft, index: number, temperature?: number, strength?: number): CurveDraft {
  const point = CURVE_POINTS[index];
  const limits = pointLimits(draft, index);
  return {
    ...draft,
    [point.temperature]: temperature === undefined ? draft[point.temperature] : clampInt(temperature, limits.temp.min, limits.temp.max),
    [point.strength]: strength === undefined ? draft[point.strength] : clampInt(strength, limits.duty.min, limits.duty.max),
  };
}

export function firmwareCurvePath(draft: CurveDraft): string {
  const segments = CURVE_POINTS.map((point, index) =>
    `${index === 0 ? "M" : "L"}${draft[point.temperature]},${100 - draft[point.strength]}`);
  return `${segments.join(" ")} H${CURVE_TEMP_MAX}`;
}
