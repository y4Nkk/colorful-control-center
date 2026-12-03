import type { CSSProperties } from "react";
import type { PerkeyDevice, PerkeyValues } from "../../api/client";
import { hexOf } from "../../lib/color";
import { perkeyLayout } from "../../lib/perkey-layout";
import { KeyboardDeck, keyboardDeckViewBox, KeyboardDisplayKey } from "./KeyboardDeck";

const matrix = Array.from({ length: 120 }, (_, id) => ({ id, x: id % 20 * 32, y: Math.floor(id / 20) * 28,
  width: 29, height: 25, legend: "" }));

export function PerkeyPatternArtwork({ device, values }: { device: PerkeyDevice; values: PerkeyValues }) {
  const layout = perkeyLayout(device), { pattern, enabled, brightness } = values;
  const colors = "color" in pattern ? [pattern.color] : pattern.kind === "scan" ? pattern.colors : null;
  return <div className="ccc-lighting-board">
    <svg className="ccc-lighting-board-keys" role="img" aria-label={layout ? "逐键灯效配置示意" : "逐键灯位矩阵示意"}
      viewBox={layout ? keyboardDeckViewBox(layout.width, layout.height) : "0 0 640 168"}>
      {layout && <KeyboardDeck width={layout.width} height={layout.height} />}
      {(layout?.keys ?? matrix).map((key, index) => {
        const color = colors?.[index % colors.length];
        return <g key={key.id} className="ccc-lighting-board-zone" aria-hidden="true" style={{
          "--key-light": color ? hexOf(color) : "transparent",
          "--key-intensity": enabled && color ? brightness / 4 : 0,
        } as CSSProperties}><KeyboardDisplayKey cap={key} /></g>;
      })}
    </svg>
    {!layout && <span className="ccc-lighting-board-status">布局未识别，显示灯位矩阵。</span>}
  </div>;
}
