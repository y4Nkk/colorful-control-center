import { useId } from "react";
import type { Keycap } from "../../lib/perkey-layout";

const inset = 19;

export const keyboardDeckViewBox = (width: number, height: number) =>
  `${-inset - 2} ${-inset - 2} ${width + inset * 2 + 4} ${height + inset * 2 + 14}`;

export function KeyboardDeck({ width, height }: { width: number; height: number }) {
  const shade = useId();
  const bounds = { x: -inset, width: width + inset * 2, height: height + inset * 2, rx: 17 };
  return <g aria-hidden="true">
    <defs><linearGradient id={shade} x2="92%" y2="88%">
      <stop stopColor="var(--ccc-lighting-deck-highlight)" />
      <stop offset=".36" stopColor="var(--ccc-lighting-deck)" />
      <stop offset="1" stopColor="var(--ccc-lighting-deck-edge)" />
    </linearGradient></defs>
    <rect {...bounds} className="ccc-lighting-deck-edge" y={-inset + 9} fill="var(--ccc-lighting-deck-edge)" />
    <rect {...bounds} className="ccc-lighting-deck" y={-inset} fill={`url(#${shade})`}
      stroke="var(--ccc-hardware-art-engraving)" strokeWidth="1" />
  </g>;
}

export function KeyboardDisplayKey({ cap }: { cap: Pick<Keycap, "x" | "y" | "width" | "height" | "legend"> }) {
  const { x, y, width, height, legend } = cap;
  return <g className="ccc-lighting-board-key">
    <rect className="ccc-lighting-key-bevel" x={x + 1} y={y + 4} width={width - 2} height={height - 5} rx="7" />
    <rect className="ccc-lighting-key-face" x={x + 1} y={y + 1} width={width - 2} height={height - 5} rx="7" />
    {legend && <text className="ccc-lighting-key-label" x={x + width / 2} y={y + height / 2}
      fontSize={legend.length > 2 ? 15 : 18} textAnchor="middle" dominantBaseline="central">{legend}</text>}
  </g>;
}
