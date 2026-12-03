import { HardwareMaterialArtwork } from "./HardwareMaterialArtwork";

const airframe = "M60 7c5 0 7 6 7 12v13l28 17v8l-28-8v13l11 7v5l-18-4-18 4v-5l11-7V49l-28 8v-8l28-17V19c0-6 2-12 7-12Z";

export function AirplaneArtwork({ enabled }: { enabled: boolean | null }) {
  const state = enabled === null ? "unknown" : enabled ? "on" : "off";
  return <HardwareMaterialArtwork className="ccc-airplane-artwork" viewBox="0 0 120 84"
    device="airplane" state={state}>{paint => <>
    <ellipse data-material-shadow="" cx="65" cy="71" rx="39" ry="7" fill={paint.shadow} />
    {enabled && <path data-airplane-trail="" data-material-signal="" d="m15 56 12-9m-6 18 15-11"
      fill="none" strokeWidth="2.5" strokeLinecap="round" />}
    <g transform="rotate(40 60 42)">
      <path d={airframe} transform="translate(2 4)" fill="var(--material-deep)" />
      <path d={airframe} fill={enabled ? paint.face : paint.metal}
        stroke="var(--material-deep)" strokeWidth="1" strokeLinejoin="round"
        strokeDasharray={enabled === null ? "3 3" : undefined} />
      <path d="M58 19c1-4 3-4 4 0v7h-4Z" fill={paint.glass} />
      <path d="M58 30v25m-29-3 23-11m15 0 22 11" fill="none"
        stroke="var(--ccc-hardware-art-highlight)" strokeWidth="1.4" opacity=".85" />
    </g>
  </>}</HardwareMaterialArtwork>;
}
