import { Fragment, useState } from "react";
import { CurvePointInputs } from "./CurvePointInputs";
import { FanCurveSeries, type FanEditorProps } from "./FanCurveSection";
import { fanTemperaturePercent } from "./FanCurvePlot";
import { FirmwareCurveHandle } from "./FirmwareCurveHandle";
import { useCurveDraft } from "./useCurveDraft";
import {
  CURVE_TEMP_MAX,
  CURVE_POINTS,
  firmwareCurvePath,
  movePoint,
  pointLimits,
  sameDraft,
  type CurveDraft,
} from "./curve";

const yPct = (duty: number) => 100 - duty;

interface FanCurveEditorProps extends FanEditorProps {
  /** 已应用的当前曲线，草稿变化时显示参考线 */
  current: CurveDraft;
  draft: CurveDraft;
  onChange: (next: CurveDraft) => void;
}

export function FanCurveEditor({ source, current, draft, editable, busy, onChange, plotRef, ...series }: FanCurveEditorProps) {
  const [selected, setSelected] = useState<number | null>(null);
  const edit = useCurveDraft(draft, onChange);

  const plotMinTemp = series.minTemp;
  const xPct = (temp: number) => fanTemperaturePercent(temp, plotMinTemp, CURVE_TEMP_MAX);
  return <FanCurveSeries {...series} startTemp={draft.t1} draftPath={firmwareCurvePath(draft)}
    currentPath={sameDraft(current, draft) ? undefined : firmwareCurvePath(current)}
    fields={<CurvePointInputs draft={draft} disabled={!editable} busy={busy} selected={selected} onSelect={setSelected}
      onChange={edit.update} onCommit={edit.commit} onCancel={edit.cancel} />}>
    {CURVE_POINTS.map((point, index) => {
      const temp = draft[point.temperature];
      const duty = draft[point.strength];
      const limits = pointLimits(draft, index);
      const fixedStrength = limits.duty.min === limits.duty.max;
      const label = point.id === "p4" ? "T4 可调点，左右调温度"
        : `${point.label}/D${index + 1} 可调点，左右调温度，上下调风扇强度`;
      return <Fragment key={point.id}>
        <FirmwareCurveHandle source={source} plotRef={plotRef} plotMin={plotMinTemp} point={point.id}
          disabled={!editable} busy={busy} selected={selected === index} onSelect={() => setSelected(index)}
          x={xPct(temp)} y={yPct(duty)} temp={temp} tempLimits={limits.temp} targetLimits={limits.duty}
          label={label} valueText={`温度 ${temp}°C，风扇强度 ${duty}%`}
          onMove={(t, d) => edit.update(before => movePoint(before, index, t, fixedStrength ? undefined : d))}
          onStep={(dt, dd) => edit.update(before => movePoint(before, index,
            dt ? before[point.temperature] + dt : undefined,
            dd && !fixedStrength ? before[point.strength] + dd : undefined))}
          onCommit={() => edit.commit()} onCancel={edit.cancel} />
        <PlotLabel point={point.id} x={xPct(temp)} y={yPct(duty)} text={`${point.label} ${temp}°·${duty}%`} />
      </Fragment>;
    })}
  </FanCurveSeries>;
}

function PlotLabel({ x, y, text, point }: { x: number; y: number; text: string; point: string }) {
  return (
    <span
      className="ccc-plot-label"
      data-point={point}
      style={{ left: `${x}%`, top: `${y}%`, transform: `translate(${-x}%, ${y < 15 ? "var(--ccc-space-2)" : "calc(-100% - var(--ccc-space-2))"})` }}
      aria-hidden="true"
    >
      {text}
    </span>
  );
}
