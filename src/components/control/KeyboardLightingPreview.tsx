import type { CSSProperties } from "react";
import type { RgbColor } from "../../api/client";
import { KEYBOARD_SCHEMATIC } from "../../lib/perkey-layout";
import { hexOf } from "../../lib/color";
import { KeyboardDeck, keyboardDeckViewBox, KeyboardDisplayKey } from "./KeyboardDeck";

const { keys, width, height } = KEYBOARD_SCHEMATIC;

export function KeyboardLightingPreview({ zones, brightness, maximum, selected, breathing, decorative }: {
  zones: ReadonlyArray<{ color: RgbColor | null; enabled: boolean }>;
  brightness: number | null; maximum: number; selected?: number; breathing?: boolean; decorative?: boolean;
}) {
  const status = brightness === null ? "保存值未读取" : brightness === 0 ? "背光关闭" : null;
  const zoneWidth = width / zones.length;
  return <div className="ccc-lighting-board">
    {!decorative && status && <span className="ccc-lighting-board-status">{status}</span>}
    <svg className="ccc-lighting-board-keys" role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "全键盘背光示意"} aria-hidden={decorative || undefined} data-breath={breathing || undefined}
      viewBox={keyboardDeckViewBox(width, height)}>
      <KeyboardDeck width={width} height={height} />
      {zones.map((zone, index) => {
        const color = zone.color && hexOf(zone.color);
        const level = brightness === null || zone.enabled ? brightness : 0;
        const intensity = color ? (level ?? 0) / maximum : 0;
        const caps = keys.filter(key => Math.floor((key.x + key.width / 2) / zoneWidth) === index);
        return <g key={index} className="ccc-lighting-board-zone" aria-hidden="true"
          data-keyboard-zone={index} data-zone-color={color ?? "firmware"} data-zone-brightness={level}
          data-selected={selected === index} style={{ "--key-light": color ?? "transparent",
            "--key-intensity": intensity } as CSSProperties}>
          {color && intensity > 0 && <g className="ccc-lighting-board-glow">
            {caps.map(k => <rect key={k.id} className="ccc-lighting-key-rim" x={k.x} y={k.y} width={k.width}
              height={k.height} rx="9" fill="none" strokeWidth="2" />)}
          </g>}
          {caps.map(k => <KeyboardDisplayKey key={k.id} cap={k} />)}
        </g>;
      })}
    </svg>
  </div>;
}
