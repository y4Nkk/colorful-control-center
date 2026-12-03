import { HardwareMaterialArtwork, type MaterialPaint } from "./HardwareMaterialArtwork";

function Keycap({ paint, keycap }: { paint: MaterialPaint; keycap: "left" | "right" | "fn" }) {
  return <g>
    <path d="M4 29 48 16l35 22v12L39 65 4 42Z" fill="var(--material-deep)" />
    <path d="m4 29 44-13 35 22-44 15Z" fill={paint.metal} />
    <path d="m12 29 36-10 27 18-36 12Z" fill={paint.face} />
    <path d="m4 29 35 24 44-15" fill="none" stroke="var(--ccc-hardware-art-highlight)" opacity=".74" />
    {keycap === "fn"
      ? <text x="43" y="37" textAnchor="middle" transform="rotate(-10 43 37)" fill="var(--material-deep)"
        fontFamily="var(--ccc-font-sans)" fontSize="13" fontWeight="700">Fn</text>
      : <path d={keycap === "left" ? "m50 31-16 5 4-6m-4 6 8 3" : "m34 37 17-5-6-3m6 3-4 6"}
        data-material-signal="" fill="none" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />}
  </g>;
}

export function KeyboardSettingsArtwork({ kind }: { kind: "mapping" | "hotkeys" | "lighting" }) {
  return <HardwareMaterialArtwork className="ccc-keyboard-entry-art" viewBox="0 0 220 102">{paint => <>
    <ellipse data-material-shadow="" cx="110" cy="87" rx="91" ry="9" fill={paint.shadow} />
    {kind === "mapping" && <>
      <g transform="translate(12 28)"><Keycap paint={paint} keycap="left" /></g>
      <g transform="translate(126 12)"><Keycap paint={paint} keycap="right" /></g>
      <path d="m91 47 27-8-2-5 13 6-9 12-1-5-27 8Z" fill={paint.face} />
      <path d="m126 61-25 8 1 5-12-6 8-11 2 5 25-8Z" fill="var(--material-low)" />
      <path d="m94 48 24-7m-17 27 22-7" data-material-signal="" fill="none" strokeWidth="1.6" strokeLinecap="round" />
    </>}
    {kind === "hotkeys" && <>
      <path d="m130 68 21-4v10l24 7-25 9-39-9 19-7Z" fill={paint.metal} />
      <path d="m111 81 39 9 25-9v4l-25 9-39-9Z" fill="var(--material-low)" />
      <path d="M78 27q0-5 6-6l107-14 12 6v51l-114 14-11-6Z" fill={paint.glass} />
      <path d="m90 29 113-16v51L90 78a5 5 0 0 1-5-5V34a5 5 0 0 1 5-5Z" fill={paint.metal} />
      <path d="m93 34 103-14v38L93 72Z" fill={paint.glass} />
      <path d="m117 45 56-8v11l-56 8Z" fill={paint.face} />
      <path d="m124 49 17-2m5 0 17-3" data-material-signal="" fill="none" strokeWidth="2" strokeLinecap="round" />
      <g transform="translate(16 42) scale(.76)"><Keycap paint={paint} keycap="fn" /></g>
      <path d="m73 63 16-6m-5-3 5 3-4 5" data-material-signal="" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </>}
    {kind === "lighting" && <>
      <path d="m16 47 151-30 37 29v12L53 90 16 61Z" fill={paint.glass} />
      <path d="m16 47 151-30 37 29L53 78Z" fill={paint.metal} />
      <path d="m24 47 142-26 29 23L54 73Z" fill={paint.glass} />
      <g transform="matrix(1 -.20 .74 .57 34 46)">
        {["var(--ccc-display-art-ice)", "var(--ccc-display-art-violet)", "var(--ccc-hardware-art-board-light)"].map((color, zone) =>
          <g key={color} transform={`translate(${zone * 47} 0)`} fill={color}>
            <rect width="41" height="36" rx="3" opacity=".7" />
            <path d="M7 11h6m6 0h5m6 0h4M7 24h6m6 0h5m6 0h4"
              stroke="var(--ccc-hardware-art-highlight)" strokeWidth="2.5" strokeLinecap="round" opacity=".85" />
          </g>)}
      </g>
      <path d="m16 47 37 31 151-32" fill="none" stroke="var(--ccc-hardware-art-highlight)" opacity=".68" />
      <path d="m55 83 44-9m5-1 44-9m5-1 44-9" data-material-signal="" fill="none" strokeWidth="1.5" opacity=".85" />
    </>}
  </>}</HardwareMaterialArtwork>;
}
