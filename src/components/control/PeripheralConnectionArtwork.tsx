import { useId } from "react";
import type { PeripheralBatteryDevice } from "../../api/client";
import { Icon } from "../Icon";

export function PeripheralConnectionArtwork({ connection }: Pick<PeripheralBatteryDevice, "connection">) {
  const id = useId();
  const bluetooth = connection === "bluetooth";
  const usb = connection === "usb";
  return <svg className="ccc-peripheral-connection-art" viewBox="0 0 164 104" aria-hidden="true" focusable="false"
    data-connection-art={connection}>
    <defs>
      <linearGradient id={`${id}-face`} x2=".8" y2="1">
        <stop stopColor={bluetooth ? "var(--ccc-content)" : "var(--ccc-hardware-art-highlight)"} />
        <stop offset="1" stopColor={bluetooth
          ? "color-mix(in srgb, var(--peripheral-accent) 42%, var(--ccc-content))"
          : "var(--ccc-hardware-art-metal)"} />
      </linearGradient>
      {!bluetooth && <linearGradient id={`${id}-body`} x2=".9" y2=".5">
        <stop stopColor={usb ? "var(--ccc-hardware-art-edge)" : "var(--ccc-hardware-art-chip)"} />
        <stop offset="1" stopColor={usb ? "var(--ccc-hardware-art-board)" : "var(--ccc-hardware-art-metal-shade)"} />
      </linearGradient>}
    </defs>
    <ellipse cx="83" cy="93" rx={bluetooth ? 39 : 60} ry="5" fill="var(--ccc-hardware-art-shadow)" opacity=".13" />
    <g transform="rotate(-14 82 53)">
      {bluetooth ? <>
        <rect x="46" y="20" width="72" height="73" rx="18" fill="var(--peripheral-accent)" opacity=".28" />
        <rect x="45" y="15" width="73" height="73" rx="18" fill={`url(#${id}-face)`} stroke="var(--ccc-hairline)" />
        <g transform="translate(62 32) scale(1.95)"><Icon name="bluetooth" size={20} /></g>
      </> : <>
        {usb && <path d="M7 53h28" stroke="var(--ccc-hardware-art-edge)" strokeWidth="10" strokeLinecap="round" />}
        <rect x="20" y="31" width="126" height="51" rx="8" fill="var(--ccc-hardware-art-metal-shade)" />
        <rect x="19" y="25" width="126" height="51" rx="8" fill={`url(#${id}-face)`} stroke="var(--ccc-hardware-art-metal-shade)" />
        <path d="M27 25h50v51H27a8 8 0 0 1-8-8V33a8 8 0 0 1 8-8Z" fill={`url(#${id}-body)`} />
        <path d="M79 27v47M86 28h48" stroke="var(--ccc-hardware-art-highlight)" opacity=".55" />
        <path d="M107 42h20m-20 19h20" stroke="var(--ccc-hardware-art-chip)" strokeWidth="4" opacity=".72" />
      </>}
    </g>
  </svg>;
}
