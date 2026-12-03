import { useId } from "react";
import type { RgbColor } from "../../api/client";
import { hexOf } from "../../lib/color";

const segmentCount = 12;
const segmentWidth = 386 / segmentCount;

export function LightStripArtwork({ color, intensity }: {
  color: RgbColor | null; intensity: number;
}) {
  const paint = useId();
  return <svg className="ccc-light-strip" viewBox="0 0 400 28" aria-hidden="true" focusable="false">
    <defs><linearGradient id={paint} x2=".35" y2="1">
      <stop stopColor="var(--ccc-hardware-art-metal-shade)" />
      <stop offset="1" stopColor="var(--ccc-hardware-art-chip)" />
    </linearGradient></defs>
    <rect x="1" y="5" width="398" height="21" rx="8" fill="var(--ccc-hardware-art-black)" />
    <rect x="1" y="2" width="398" height="21" rx="8" fill={`url(#${paint})`} />
    <rect x="5" y="6" width="390" height="12" rx="5" fill="var(--ccc-hardware-art-black)" />
    {Array.from({ length: segmentCount }, (_, index) => <rect key={index} x={7 + index * segmentWidth} y="7" width={segmentWidth - 3}
      height="10" rx="4" fill={color ? hexOf(color) : "var(--ccc-hardware-art-engraving)"} opacity={intensity} />)}
  </svg>;
}
