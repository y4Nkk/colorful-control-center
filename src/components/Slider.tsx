import type { ComponentProps, CSSProperties } from "react";
import { HueSpectrum } from "./RgbSpectrum";
import { Tooltip } from "./Tooltip";
import { useSliderInput } from "./use-slider-input";

interface SliderProps extends Pick<ComponentProps<"input">, "id" | "aria-label" | "aria-valuetext" | "disabled"> {
  min: number;
  max: number;
  step?: number;
  value: number;
  busy?: boolean;
  appearance?: "hue" | "hue-vertical";
  marker?: { value: number; label: string };
  magnetInterval?: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  onCancel?: () => void;
}

function progress(value: number, min: number, max: number) {
  if (max <= min || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, (value - min) / (max - min)));
}

function position(ratio: number) {
  return `calc(${ratio * 100}% + ${0.5 - ratio} * var(--ccc-range-thumb))`;
}

function tickPositions(min: number, max: number, step: number, magnetInterval?: number) {
  if (max <= min) return [];
  if (magnetInterval && (max - min) / magnetInterval <= 64) {
    const ticks = [0];
    const first = Math.floor(min / magnetInterval) + 1;
    const count = Math.max(0, Math.ceil(max / magnetInterval) - first);
    for (let index = 0; index < count; index += 1) {
      ticks.push(progress((first + index) * magnetInterval, min, max));
    }
    return [...ticks, 1];
  }
  const intervals = Math.round((max - min) / step);
  const ticks = intervals >= 13 ? 7 : Math.max(2, intervals + 1);
  return Array.from({ length: ticks }, (_, index) => index / (ticks - 1));
}

export function Slider({ appearance, min, max, step = 1, value, marker, magnetInterval, disabled = false, busy = false,
  onChange, onCommit, onCancel, ...props }: SliderProps) {
  const vertical = appearance === "hue-vertical";
  const { input, rail, dragging, pointer, keyboard } = useSliderInput({
    min, max, step, magnetInterval, vertical, disabled: disabled || busy, onChange, onCommit, onCancel,
  });
  const ratio = progress(value, min, max);
  const thumb = position(ratio);
  const style = {
    "--range-position": thumb,
    "--range-fill": ratio === 1 ? "100%" : thumb,
  } as CSSProperties;
  const ticks = appearance ? [] : tickPositions(min, max, step, magnetInterval);

  return <div className="ccc-range" data-appearance={appearance} data-disabled={disabled || undefined}
    data-busy={busy && !disabled || undefined} data-dragging={dragging || undefined} style={style} {...pointer}>
    <div className="ccc-range-track" aria-hidden="true">
      {appearance ? <HueSpectrum vertical={vertical} /> : <span className="ccc-range-fill" />}
      <span ref={rail} className="ccc-range-ticks">
        {ticks.map(stop => <span key={stop} className="ccc-range-tick" data-filled={stop <= ratio + 1e-6}
          style={{ left: `${stop * 100}%` }} />)}
      </span>
    </div>
    {marker && <Tooltip content={marker.label}>
      <span className="ccc-range-marker" style={{ left: position(progress(marker.value, min, max)) }} aria-hidden="true" />
    </Tooltip>}
    <span className="ccc-range-thumb" aria-hidden="true" />
    <input {...props} {...keyboard} ref={input} className="ccc-range-input" type="range"
      min={min} max={max} step={step} value={value} disabled={disabled} aria-disabled={busy && !disabled || undefined}
      aria-orientation={vertical ? "vertical" : undefined} />
  </div>;
}
