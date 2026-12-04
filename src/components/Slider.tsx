import { useId, useLayoutEffect, useState, type ComponentProps, type CSSProperties } from "react";
import { HueSpectrum } from "./RgbSpectrum";
import { Tooltip } from "./Tooltip";
import { useSliderInput } from "./use-slider-input";

const MIN_TICK_GAP_PX = 16;
const MAX_TICK_GAPS = 6;
const PREFERRED_MAGNET_TICK_GAPS = 4;

interface SliderProps extends Pick<ComponentProps<"input">, "id" | "aria-label" | "aria-describedby" | "aria-valuetext" | "disabled"> {
  min: number;
  max: number;
  step?: number;
  value: number | null;
  busy?: boolean;
  appearance?: "hue" | "hue-vertical";
  marker?: { value: number; label: string };
  magnetInterval?: number;
  dragHint?: string;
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

function tickPositions(min: number, max: number, step: number, maxGaps: number, magnetInterval?: number) {
  if (max <= min) return [];
  const span = max - min;
  if (magnetInterval) {
    const minGap = span / maxGaps;
    const preferredGap = span / Math.min(PREFERRED_MAGNET_TICK_GAPS, maxGaps);
    const interval = magnetInterval * Math.max(Math.ceil(minGap / magnetInterval), Math.round(preferredGap / magnetInterval));
    const first = Math.ceil((min + minGap) / interval);
    const last = Math.floor((max - minGap) / interval);
    const ticks = [0];
    for (let index = first; index <= last; index += 1) {
      ticks.push(progress(index * interval, min, max));
    }
    return [...ticks, 1];
  }
  const intervals = Math.round(span / step);
  const ticks = Math.min(maxGaps + 1, Math.max(2, intervals + 1));
  return Array.from({ length: ticks }, (_, index) => index / (ticks - 1));
}

export function Slider({ appearance, min, max, step = 1, value, marker, magnetInterval, dragHint,
  disabled = false, busy = false, onChange, onCommit, onCancel, ...props }: SliderProps) {
  const hintId = useId();
  const vertical = appearance === "hue-vertical";
  const { input, rail, dragging, pointer, keyboard } = useSliderInput({
    min, max, step, value, magnetInterval, vertical, disabled: disabled || busy, onChange, onCommit, onCancel,
  });
  const [maxTickGaps, setMaxTickGaps] = useState(MAX_TICK_GAPS);
  useLayoutEffect(() => {
    const track = rail.current;
    if (appearance || !track) return;
    const measure = () => {
      const gaps = Math.floor(track.getBoundingClientRect().width / MIN_TICK_GAP_PX);
      setMaxTickGaps(Math.min(MAX_TICK_GAPS, Math.max(1, gaps)));
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(track);
    return () => resize.disconnect();
  }, [appearance, rail]);

  const selected = value !== null;
  const ratio = progress(value ?? min, min, max);
  const thumb = position(ratio);
  const style = {
    "--range-position": thumb,
    "--range-fill": ratio === 1 ? "100%" : thumb,
  } as CSSProperties;
  const ticks = appearance ? [] : tickPositions(min, max, step, maxTickGaps, magnetInterval);
  const descriptionIds = [props["aria-describedby"], dragHint ? hintId : null].filter(Boolean).join(" ");
  const field = <input {...props} {...keyboard} ref={input} className="ccc-range-input" type="range"
    min={min} max={max} step={step} value={value ?? min} disabled={disabled} aria-disabled={busy && !disabled || undefined}
    aria-valuetext={props["aria-valuetext"] ?? (selected ? undefined : "未设置")}
    aria-orientation={vertical ? "vertical" : undefined} aria-describedby={descriptionIds || undefined} />;

  return <div className="ccc-range" data-appearance={appearance} data-disabled={disabled || undefined}
    data-empty={!selected || undefined} data-busy={busy && !disabled || undefined}
    data-dragging={dragging || undefined} style={style} {...pointer}>
    <div className="ccc-range-track" aria-hidden="true">
      {appearance ? <HueSpectrum vertical={vertical} /> : selected && <span className="ccc-range-fill" />}
      <span ref={rail} className="ccc-range-ticks">
        {ticks.map(stop => <span key={stop} className="ccc-range-tick" data-filled={selected && stop <= ratio + 1e-6}
          style={{ left: `${stop * 100}%` }} />)}
      </span>
    </div>
    {marker && <Tooltip content={marker.label}>
      <span className="ccc-range-marker" style={{ left: position(progress(marker.value, min, max)) }} aria-hidden="true" />
    </Tooltip>}
    {selected && <span className="ccc-range-thumb" aria-hidden="true" />}
    {dragHint ? <>
      <span id={hintId} hidden>{dragHint}</span>
      <Tooltip content={dragHint} open={dragging && !disabled && !busy && min < max}>{field}</Tooltip>
    </> : field}
  </div>;
}
