import { HardwareMaterialArtwork, type MaterialPaint } from "./HardwareMaterialArtwork";

type TouchpadState = "on" | "off" | "unknown";
type MicrophoneState = "available" | "muted" | "partial" | "unknown";
type Props = { kind: "touchpad"; state: TouchpadState } | { kind: "microphone"; state: MicrophoneState };

function TouchpadArtwork({ state, paint }: { state: TouchpadState; paint: MaterialPaint }) {
  return <>
    <ellipse data-material-shadow="" cx="64" cy="68" rx="44" ry="6" fill={paint.shadow} />
    <path d="M8 29q0-4 5-5L80 8q4-1 7 2l25 24v10L41 65 9 39Z" fill="var(--material-deep)" />
    <path d="m10 29 73-18 29 23L41 55Z" fill={paint.metal} />
    <path d="m18 29 64-16 22 19-64 17Z" fill={paint.glass} />
    <path d="m47 49 60-16-2 6-60 17Z" fill={paint.face} />
    <path d="m72 44-1 5M12 30l29 24 69-20" fill="none" stroke="var(--ccc-hardware-art-highlight)" opacity=".76" />
    {state === "on" ? <g data-touch-point="" data-material-signal="" fill="none" strokeWidth="2.4" strokeLinecap="round">
      <path d="M43 35q10-1 16-7" />
      <ellipse cx="65" cy="25" rx="5" ry="3" fill="var(--ccc-display-art-ice)" opacity=".8" />
    </g> : <path d={state === "off" ? "m48 37 22-15" : "m51 32 13-3"} data-material-signal=""
      fill="none" strokeWidth="2.6" strokeLinecap="round" />}
  </>;
}

function MicrophoneArtwork({ state, paint }: { state: MicrophoneState; paint: MaterialPaint }) {
  return <>
    <ellipse data-material-shadow="" cx="58" cy="79" rx="34" ry="6" fill={paint.shadow} />
    <path d="M52 64h10v8l15 4v5H36v-5l16-4Z" fill={paint.glass} />
    <path d="M36 76h41v3H36Z" fill={paint.metal} />
    <path d="M35 39v6a22 22 0 0 0 44 0v-6" fill="none" stroke="var(--material-deep)" strokeWidth="6" strokeLinecap="round" />
    <path d="M34 39v5a22 22 0 0 0 44 0v-5" fill="none" stroke={paint.metal} strokeWidth="4.5" strokeLinecap="round" />
    <rect x="44" y="6" width="29" height="48" rx="14.5" fill="var(--material-deep)" />
    <rect x="40" y="5" width="29" height="47" rx="14.5" fill={paint.metal} />
    <rect x="44" y="10" width="21" height="30" rx="10.5" fill={paint.glass} />
    <path d="M48 18h13m-14 5h15m-15 5h15m-14 5h13" fill="none"
      stroke="var(--ccc-hardware-art-highlight)" opacity=".52" strokeLinecap="round" />
    <path d="M48 45h13" fill="none" stroke="var(--material-low)" strokeWidth="2" strokeLinecap="round" />
    {state === "muted" ? <path d="m34 55 45-44" data-material-signal="" fill="none" strokeWidth="4" strokeLinecap="round" />
      : state === "unknown" ? <path d="M88 32h13" data-material-signal="" fill="none" strokeWidth="2.8" strokeLinecap="round" />
      : <g data-mic-waves="" data-material-signal="" fill="none" strokeWidth="2.6" strokeLinecap="round">
        <path d="M84 25q8 9 0 18" />
        {state === "available" && <path d="M94 17q14 18 0 34" opacity=".68" />}
      </g>}
  </>;
}

export function InputDeviceVisual({ kind, state }: Props) {
  return <HardwareMaterialArtwork className="ccc-device-art" viewBox={kind === "touchpad" ? "0 0 120 76" : "0 0 120 86"}
    device={kind} state={state}>{paint => kind === "touchpad"
      ? <TouchpadArtwork state={state} paint={paint} />
      : <MicrophoneArtwork state={state} paint={paint} />}</HardwareMaterialArtwork>;
}
