import { useId } from "react";

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  describedBy?: string;
  disabled?: boolean;
  busy?: boolean;
}

function SwitchFill() {
  const id = useId();
  return <svg className="ccc-switch-fill" viewBox="0 0 66 39">
    <defs>
      <linearGradient id={`${id}-fill`}>
        <stop stopColor="var(--ccc-switch-fill-start)" />
        <stop offset=".47" stopColor="var(--ccc-switch-fill-center)" />
        <stop offset="1" stopColor="var(--ccc-switch-fill-end)" />
      </linearGradient>
      <radialGradient id={`${id}-depth`} cx=".47">
        <stop offset=".14" stopColor="var(--ccc-switch-fill-depth)" />
        <stop offset=".45" stopColor="var(--ccc-switch-fill-depth)" stopOpacity=".55" />
        <stop offset=".75" stopColor="var(--ccc-switch-fill-depth)" stopOpacity=".15" />
        <stop offset="1" stopColor="var(--ccc-switch-fill-depth)" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-edge`}>
        <stop stopColor="var(--ccc-switch-fill-end)" />
        <stop offset=".47" stopColor="var(--ccc-switch-fill-depth)" />
        <stop offset="1" stopColor="var(--ccc-switch-fill-start)" />
      </linearGradient>
    </defs>
    <rect width="66" height="39" fill={`url(#${id}-fill)`} />
    <rect width="66" height="39" fill={`url(#${id}-depth)`} />
    <rect x=".5" y=".5" width="65" height="38" rx="19" fill="none" stroke={`url(#${id}-edge)`} />
  </svg>;
}

/** 原生输入拥有键盘与辅助语义，轨道和滑块由应用绘制。 */
export function Switch({ checked, onChange, label, describedBy, disabled = false, busy = false }: SwitchProps) {
  const locked = disabled || busy;
  return (
    <label className="ccc-switch">
      <input type="checkbox" role="switch" aria-label={label} aria-describedby={describedBy}
        checked={checked} aria-checked={checked} aria-disabled={locked || undefined} aria-busy={busy && !disabled || undefined}
        onClick={(event) => { if (locked) event.preventDefault(); }}
        onChange={(event) => { if (!locked) onChange(event.target.checked); }} />
      <span className="ccc-switch-track" aria-hidden="true">
        <SwitchFill />
        <span className="ccc-switch-thumb" />
      </span>
    </label>
  );
}
