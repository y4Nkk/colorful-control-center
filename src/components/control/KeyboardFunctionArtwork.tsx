import type { KeyboardValues } from "../../api/client";

type Legend = "fn" | "win";

function Keycap({ legend, x, small = false }: { legend: Legend; x: number; small?: boolean }) {
  const width = small ? 27 : 43;
  const height = small ? 21 : 32;
  return <g transform={`translate(${x} ${small ? 13.5 : 7})`}>
    <rect width={width} height={height} rx={small ? 4 : 6} fill="var(--device-art-face)" />
    <g transform={`translate(${width / 2} ${height / 2})`} fill="var(--device-art-ink)" stroke="none">
      {legend === "fn"
        ? <text y={small ? 5 : 6.5} textAnchor="middle" fontSize={small ? 15 : 20} fontWeight="700" fontFamily="var(--ccc-font-sans)">Fn</text>
        : <path transform={small ? "scale(.78)" : undefined} d="M-8-8h7v7h-7zm9 0h7v7H1zM-8 1h7v7h-7zm9 0h7v7H1z" />}
    </g>
  </g>;
}

function Lock({ enabled }: { enabled: boolean | null }) {
  const shackle = enabled === false ? "M49 25v-6a6 6 0 0 1 12 0" : "M49 25v-6a6 6 0 0 1 12 0v6";
  return <>
    <path d={shackle} strokeDasharray={enabled === null ? "3 4" : undefined} />
    <rect x="44" y="25" width="22" height="16" rx="4" fill={enabled ? "var(--device-art-accent)" : "var(--device-art-face)"} />
    <path d={enabled === null ? "M52 33h6" : "M55 31.5v3.5"} stroke={enabled ? "var(--device-art-face)" : undefined} />
  </>;
}

export function KeyboardFunctionArtwork({ setting, enabled }: { setting: keyof KeyboardValues; enabled: boolean | null }) {
  return <svg className="ccc-keyboard-function-art ccc-device-illustration" viewBox="0 0 72 48"
    aria-hidden="true" focusable="false" data-device-illustration={setting} data-device-state={enabled === null ? "unknown" : enabled ? "on" : "off"}>
    {setting === "fnWinSwap" ? <>
      <Keycap legend={enabled ? "win" : "fn"} x={4} small />
      <Keycap legend={enabled ? "fn" : "win"} x={41} small />
      <g stroke={enabled ? "var(--device-art-accent)" : undefined}>
        <path d="M19 7h33M53 41H20" strokeDasharray={enabled === null ? "4 4" : undefined} />
        <path d="m48 3 4 4-4 4m-24 26-4 4 4 4" />
      </g>
    </> : <>
      <Keycap legend={setting === "fnLocked" ? "fn" : "win"} x={5} />
      <Lock enabled={enabled} />
    </>}
  </svg>;
}
