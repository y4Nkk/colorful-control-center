import { useId } from "react";

const trackWidth = 104;
export const sufficientBatteryPercent = 60;

export function BatteryArtwork({ percent, charging, stage = false }: { percent: number | null; charging: boolean | null; stage?: boolean }) {
  const id = useId();
  const track = { x: 10, y: 15, width: trackWidth, height: 28, rx: 5 };
  const levelColor = percent !== null && percent >= sufficientBatteryPercent ? "var(--ccc-fact-success)" : "var(--ccc-chart-alert)";
  return <svg className="ccc-battery-artwork" viewBox="0 0 138 58" aria-hidden="true" focusable="false">
    <defs>
      <clipPath id={`${id}-track`}><rect {...track} /></clipPath>
      {stage && <linearGradient id={`${id}-case`} x1="0" y1="0" x2=".8" y2="1">
        <stop stopColor="var(--ccc-hardware-art-highlight)" />
        <stop offset=".47" stopColor="var(--ccc-hardware-art-board-light)" />
        <stop offset="1" stopColor="var(--ccc-hardware-art-board)" />
      </linearGradient>}
    </defs>
    {stage && <rect data-battery-part="casing" x="4" y="13" width="116" height="40" rx="10" fill="var(--ccc-hardware-art-edge)" />}
    <rect data-battery-part="terminal" x="124" y="22" width="5" height="14" rx="2.5" fill="var(--ccc-chart-label)" />
    <rect data-battery-part="shell" x="4" y="9" width="116" height="40" rx="10"
      fill={stage ? `url(#${id}-case)` : "var(--ccc-content)"} stroke={percent === 0 ? levelColor : "var(--ccc-chart-label)"}
      strokeWidth="2" strokeDasharray={percent === null ? "4 3" : undefined} />
    <rect data-battery-part="track" {...track} fill={stage ? "var(--ccc-hardware-art-edge)" : "var(--ccc-chart-track)"} />
    {percent === null
      ? <rect data-battery-part="unknown" x="54" y="27.5" width="16" height="3" rx="1.5" fill="var(--ccc-chart-label)" />
      : <rect data-battery-fill="true" x={track.x} y={track.y} width={trackWidth * percent / 100} height={track.height}
          fill={levelColor} clipPath={`url(#${id}-track)`} />}
    {charging === true && <g data-battery-charging="true" transform="translate(119 43)">
      <circle data-battery-part="badge" r="10" fill="var(--ccc-text)" stroke="var(--ccc-content)" strokeWidth="2" />
      <path data-battery-part="bolt" d="M1.5-6.5l-6.3 8H-.7l-1.1 5 6.4-8H.7z" fill="var(--ccc-content)" />
    </g>}
  </svg>;
}
