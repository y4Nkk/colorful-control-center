import { HardwareMaterialArtwork } from "../control/HardwareMaterialArtwork";

const boardPlane = "matrix(1 -.16 .62 .62 33 66)";
const mountingHoles = [[11, 10], [229, 10], [11, 75], [229, 75]];
const contactPads = [173, 181, 189, 197, 205, 213];
const capacitors = [[69, 65], [84, 62], [264, 69], [280, 66], [296, 64]];

function PowerInductor({ x, y, face }: { x: number; y: number; face: string }) {
  return <g transform={`translate(${x} ${y})`}>
    <path d="m0 0 24 24 36-6v13l-36 7L0 13Z" fill="var(--ccc-hardware-art-chip)" />
    <path d="m24 24 36-6v13l-36 7Z" fill="var(--ccc-hardware-art-black)" />
    <path d="m0 0 36-6 24 24-36 6Z" fill={face} />
    <path d="m13-2 11-2 24 24-11 2Z" fill="var(--ccc-hardware-art-gold)" />
    <path d="m37 22 11-2v13l-11 2Z" fill="var(--ccc-series-to)" />
    <path d="m2 0 9-1m16-3 8-1 22 22" fill="none" stroke="var(--ccc-hardware-art-highlight)"
      strokeLinecap="round" opacity=".54" />
  </g>;
}

export function PowerBudgetArtwork() {
  return <HardwareMaterialArtwork className="ccc-power-budget-artwork" viewBox="0 0 358 140">{paint => <>
    <ellipse cx="178" cy="112" rx="158" ry="22" fill={paint.shadow} data-material-shadow="" />
    <rect transform={`translate(0 7) ${boardPlane}`} width="240" height="86" rx="8" fill="var(--ccc-hardware-art-edge)" />
    <g transform={boardPlane}>
      <rect width="240" height="86" rx="8" fill={paint.face} stroke="var(--ccc-hardware-art-board-light)" strokeWidth="1.5" />
      <path d="M23 43h45l18-18h105l12-12h14M25 52h47l19-19h73M21 57h51l9-9h26" fill="none"
        stroke="var(--ccc-hardware-art-gold)" strokeWidth="2.4" strokeLinecap="round" opacity=".74" />
      <g data-palette="overview-cpu">
        <path d="M83 55h24l10 10h34l10 10h36" fill="none"
          stroke="var(--ccc-series-from)" strokeWidth="5" strokeLinecap="round" opacity=".8" />
      </g>
      <g data-palette="overview-gpu">
        <path d="M151 47h22l13 13h37M146 53h22l14 14h40" fill="none"
          stroke="var(--ccc-series-to)" strokeWidth="3" strokeLinecap="round" opacity=".84" />
      </g>
      {mountingHoles.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="4.5"
        fill="var(--ccc-hardware-art-edge)" stroke="var(--ccc-hardware-art-gold)" strokeWidth="2" />)}
      {contactPads.map(x => <rect key={x} x={x} y="77" width="4.5" height="7" rx="1" fill="var(--ccc-hardware-art-gold)" />)}
    </g>
    <g transform="translate(37 74)">
      <path d="m0 0 30-5 15 13v10l-30 6L0 10Z" fill="var(--ccc-hardware-art-chip)" />
      <path d="m0 0 30-5 15 13-30 6Z" fill={paint.metal} />
      <path d="m15 14 30-6v10l-30 6Z" fill="var(--ccc-hardware-art-edge)" />
      <path d="m20 16 18-3v4l-18 4Z" fill="var(--ccc-hardware-art-black)" />
      <path d="m22 18 14-3" stroke="var(--ccc-hardware-art-gold)" strokeWidth="1.4" strokeLinecap="round" />
    </g>
    <PowerInductor x={206} y={42} face={paint.glass} />
    <PowerInductor x={119} y={65} face={paint.glass} />
    {capacitors.map(([x, y]) => <g key={x} transform={`translate(${x} ${y})`}>
      <path d="M-5.5 0h11v11c0 3.6-11 3.6-11 0Z" fill={paint.metal} />
      <ellipse rx="5.5" ry="2.7" fill="var(--ccc-hardware-art-highlight)"
        stroke="var(--ccc-hardware-art-metal-shade)" strokeWidth=".75" />
      <path d="m-2 .4 4-.8" stroke="var(--ccc-hardware-art-metal-shade)" strokeWidth=".75" />
    </g>)}
  </>}</HardwareMaterialArtwork>;
}
