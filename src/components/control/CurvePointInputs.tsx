import { Input } from "../Input";
import { Tooltip } from "../Tooltip";
import { useEffect, useRef, useState } from "react";
import { CURVE_POINTS, clampInt, movePoint, pointLimits, type CurveDraft } from "./curve";

type PointEdit = (draft: CurveDraft) => CurveDraft;

export function CurvePointInputs({ draft, disabled, busy, selected, onSelect, onChange, onCommit, onCancel }: {
  draft: CurveDraft; disabled: boolean; busy: boolean; selected: number | null;
  onSelect: (point: number) => void; onChange: (edit: PointEdit) => void;
  onCommit: (edit: PointEdit) => void; onCancel: () => void;
}) {
  return <div className="ccc-curve-values" role="group" aria-label="曲线数值">
    <div className="ccc-curve-columns" aria-hidden="true"><span /><span>温度 °C</span><span>风扇强度 %</span></div>
    {CURVE_POINTS.map((point, index) => {
      const duty = draft[point.strength];
      const limits = pointLimits(draft, index);
      const changeTemp = (next: number): PointEdit => before => movePoint(before, index, next);
      const changeDuty = (next: number): PointEdit => before => movePoint(before, index, undefined, next);
      return <div className="ccc-curve-point" key={point.id} data-selected={selected === index || undefined} onFocus={() => onSelect(index)}>
        <strong className="ccc-mono">{point.label}</strong>
        <PointNumber name={`${point.label} 温度`} value={draft[point.temperature]} {...limits.temp} disabled={disabled} busy={busy}
          onChange={next => onChange(changeTemp(next))} onCommit={next => onCommit(changeTemp(next))} onCancel={onCancel} />
        {limits.duty.min === limits.duty.max
          ? <output className="ccc-curve-fixed ccc-mono" aria-label={`${point.label} 固件风扇强度`}>{duty}%</output>
          : <PointNumber name={`${point.label} 风扇强度`} value={duty} {...limits.duty} disabled={disabled} busy={busy}
            onChange={next => onChange(changeDuty(next))} onCommit={next => onCommit(changeDuty(next))} onCancel={onCancel} />}
      </div>;
    })}
  </div>;
}

export function PointNumber({ label, name, value, min, max, disabled, busy, onChange, onCommit, onCancel }: {
  label?: string; name: string; value: number; min: number; max: number; disabled: boolean; busy: boolean;
  onChange: (next: number) => void; onCommit: (next: number) => void; onCancel: () => void;
}) {
  const [text, setText] = useState(String(value));
  const edited = useRef(false);
  useEffect(() => { setText(String(value)); }, [value, min, max]);
  const invalid = text !== String(value) && (text.trim() === "" || !Number.isFinite(Number(text)) || Number(text) < min || Number(text) > max);
  const cancel = () => { edited.current = false; setText(String(value)); onCancel(); };
  const commit = () => {
    if (disabled || busy || !edited.current) return;
    if (!text.trim() || !Number.isFinite(Number(text))) { cancel(); return; }
    const next = clampInt(Number(text), min, max);
    edited.current = false;
    setText(String(value));
    onCommit(next);
  };
  return <label className="ccc-curve-number">
    {label && <span>{label}</span>}
    <Tooltip content={`${min}–${max}`}>
      <Input size="compact" type="number" className="ccc-mono" aria-label={name} aria-invalid={invalid}
        min={min} max={max} step={1} value={text} disabled={disabled}
        readOnly={busy} aria-disabled={busy && !disabled || undefined} aria-busy={busy && !disabled || undefined}
        onChange={(event) => {
          if (busy) return;
          edited.current = true;
          const next = event.target.value;
          setText(next);
          const numeric = Number(next);
          if (next.trim() && Number.isFinite(numeric) && numeric >= min && numeric <= max)
            onChange(Math.round(numeric));
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); commit(); }
          if (event.key === "Escape") { event.preventDefault(); cancel(); }
        }} />
    </Tooltip>
  </label>;
}
