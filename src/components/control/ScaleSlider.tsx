/**
 * 数值滑杆的业务读数和边界。
 * 应用中的当前值以圆环标记；草稿即滑块本身。
 * 当前值与草稿一致时不显示标记。
 */
import { Slider } from "../Slider";
import { fmtInt } from "./format";

interface ScaleSliderProps {
  label: string;
  className?: string;
  describedBy?: string;
  unit: string;
  min: number;
  max: number;
  magnetInterval?: number;
  /** 已应用的当前值（圆环标记） */
  current: number;
  /** 实读精度高于滑杆步长时保留原值。 */
  currentText?: string;
  /** 草稿值（滑块位置） */
  draft: number;
  disabled?: boolean;
  busy?: boolean;
  /** 后端未上报该通道：显示"未上报"并禁用 */
  unavailable?: boolean;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  onCancel?: () => void;
}

export function ScaleSlider({
  label, className, describedBy, unit, min, max, magnetInterval, current, currentText, draft,
  disabled = false, busy = false, unavailable = false, onChange, onCommit, onCancel,
}: ScaleSliderProps) {
  const dirty = !onCommit && !unavailable && draft !== current;
  const baseline = currentText ?? fmtInt(current);
  const selected = draft === current ? baseline : fmtInt(draft);
  return (
    <div className={["ccc-slider", disabled && "is-disabled", className].filter(Boolean).join(" ")}>
      <div className="ccc-slider-head">
        <span className="ccc-slider-label">{label}</span>
        <span className="ccc-mono ccc-slider-read">
          {unavailable ? (
            "未上报"
          ) : dirty ? (
            <>
              <span className="ccc-slider-old">{baseline}</span>
              {" → "}
              <span>{selected}</span> {unit}
            </>
          ) : (
            <>
              {selected} {unit}
            </>
          )}
        </span>
      </div>
      <Slider
        min={min}
        max={max}
        magnetInterval={magnetInterval}
        value={unavailable ? min : draft}
        marker={dirty ? { value: current, label: `当前 ${baseline} ${unit}` } : undefined}
        disabled={disabled || unavailable}
        busy={busy}
        aria-label={label}
        aria-describedby={describedBy}
        aria-valuetext={unavailable ? "未上报" : `${selected} ${unit}`}
        onChange={onChange}
        onCommit={onCommit}
        onCancel={onCancel}
      />
      <div className="ccc-slider-scale ccc-mono" aria-hidden="true">
        <span>{fmtInt(min)}</span>
        <span>{fmtInt(max)}</span>
      </div>
    </div>
  );
}
