import { useId } from "react";

const bladePath = "M3-8C4-17 10-28 20-30C26-32 30-27 29-22C28-17 23-15 18-13C13-10 11-6 6-5C4-5 3-6 3-8Z";
const bladeAngles = [0, 72, 144, 216, 288];

function CoolingFan({ x }: { x: number }) {
  return <g data-gpu-fan transform={`translate(${x} 46)`}>
    <circle r="32" fill="var(--ccc-hardware-art-edge)" />
    <circle r="31" stroke="var(--ccc-hardware-art-highlight)" fill="none" opacity=".36" />
    {bladeAngles.map(angle => <path key={angle} d={bladePath} transform={`rotate(${angle}) scale(.92)`}
      fill="var(--ccc-hardware-art-board-light)" opacity=".8" />)}
    <circle r="8" fill="var(--ccc-hardware-art-board-light)" />
  </g>;
}

export function GraphicsCardArtwork({ metal }: { metal: string }) {
  const shroud = useId();
  return <g data-desktop-gpu transform="matrix(1 -.13 .14 .94 17 64)">
    <defs>
      <linearGradient id={shroud} x1="0" y1="0" x2=".82" y2="1">
        <stop stopColor="var(--ccc-hardware-art-board)" />
        <stop offset="1" stopColor="var(--ccc-hardware-art-edge)" />
      </linearGradient>
    </defs>
    <rect x="5" y="9" width="252" height="91" rx="11" fill="var(--ccc-hardware-art-edge)" />
    <path d="M99 94h57v12h-57Z" fill="var(--ccc-hardware-art-gold)" />
    <g stroke="var(--ccc-hardware-art-edge)" strokeWidth="1">
      {Array.from({ length: 13 }, (_, index) => <path key={index} d={`M${101 + index * 4} 98v9`} />)}
    </g>
    <rect x="-2" y="12" width="251" height="83" rx="9" fill={`url(#${metal})`} />
    <rect x="6" width="252" height="92" rx="11" fill="var(--ccc-hardware-art-board)" />
    <rect x="18" y="8" width="232" height="75" rx="8" fill={`url(#${shroud})`} />
    <path d="M21 9h223" stroke="var(--ccc-hardware-art-highlight)" strokeWidth="1" opacity=".34" />
    <CoolingFan x={79} />
    <CoolingFan x={180} />
  </g>;
}
