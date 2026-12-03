import { memo, useCallback, useMemo, useState, type CSSProperties } from "react";
import { Button } from "../Button";
import { ColorSwatch } from "../ColorSwatch";
import { ScrollArea } from "../ScrollArea";
import { Surface } from "../Surface";
import { Tooltip } from "../Tooltip";
import { perkeyLayout } from "../../lib/perkey-layout";
import type { PerkeyDevice, RgbColor } from "../../api/client";
import { hexOf } from "../../lib/color";
import { KeyboardDeck, keyboardDeckViewBox } from "./KeyboardDeck";
import { LightingColorEditor } from "./LightingColorEditor";

const newSelection = (deviceKey: string) => ({ deviceKey, selected: [] as number[], matrix: false, paint: { r: 10, g: 108, b: 245 } });

export function usePerkeyKeycapEditor(device: PerkeyDevice | null) {
  const layout = useMemo(() => device && perkeyLayout(device), [device]);
  const deviceKey = JSON.stringify(device);
  const [state, setState] = useState(() => newSelection(deviceKey));
  if (state.deviceKey !== deviceKey) setState(newSelection(deviceKey));
  const setSelected = (selected: number[]) => setState(previous => ({ ...previous, selected }));
  const select = useCallback((ids: number[], multiple: boolean) => {
    setState(previous => {
      const selection = previous.selected;
      const selected = !multiple ? ids : ids.every(key => selection.includes(key))
        ? selection.filter(key => !ids.includes(key)) : [...new Set([...selection, ...ids])];
      return { ...previous, selected };
    });
  }, []);
  return { layout, selected: state.selected, matrix: state.matrix, paint: state.paint, select, setSelected,
    setPaint: (paint: RgbColor) => setState(previous => ({ ...previous, paint })),
    toggleMatrix: () => setState(previous => ({ ...previous, matrix: !previous.matrix })) };
}

type KeycapEditor = ReturnType<typeof usePerkeyKeycapEditor>;

export const PerkeyKeycaps = memo(function PerkeyKeycaps({ colors, layout, selected, matrix, select, level, disabled }: {
  colors: RgbColor[]; level: number; disabled: boolean;
} & Pick<KeycapEditor, "layout" | "selected" | "matrix" | "select">) {
  const keycaps = !!layout && !matrix;
  return <div className="ccc-perkey-static">
    {!layout && <p className="ccc-control-caption">键帽布局尚未识别，按灯位编辑。</p>}
    {keycaps ? <ScrollArea aria-label="键帽颜色草稿">
      <div className="ccc-perkey-case" style={{ "--perkey-light": level / 4 } as CSSProperties}>
        <svg viewBox={keyboardDeckViewBox(layout.width, layout.height)} preserveAspectRatio="none" aria-hidden="true">
          <KeyboardDeck width={layout.width} height={layout.height} />
        </svg>
        <div className="ccc-perkey-board" style={{ aspectRatio: `${layout.width} / ${layout.height}` }}>
          {layout.keys.map(key => <Tooltip key={key.id} content={`${key.label} · ${key.leds.length} 个灯位`}>
            <Button variant="keycap" className="ccc-perkey-cap" disabled={disabled}
              aria-label={`${key.label} · 灯位 ${key.leds.map(id => `${Math.floor(id / 20) + 1}-${id % 20 + 1}`).join("、")}`}
              aria-pressed={key.leds.every(id => selected.includes(id))}
              style={{ left: `${key.x / layout.width * 100}%`, top: `${key.y / layout.height * 100}%`, width: `${key.width / layout.width * 100}%`, height: `${key.height / layout.height * 100}%` }}
              onClick={event => select(key.leds, event.ctrlKey || event.metaKey)}>
              <span className="ccc-perkey-legend">{key.legend}</span>
              <span className="ccc-perkey-colors" aria-hidden="true">{key.leds.map(id => <span key={id} style={{ background: hexOf(colors[id]) }} />)}</span>
            </Button>
          </Tooltip>)}
        </div>
      </div>
    </ScrollArea> : <Surface as="div" variant="inset" className="ccc-perkey-grid" aria-label="灯位矩阵草稿">
      {colors.map((color, i) => <Button variant="swatch" key={i} aria-label={`灯位 ${Math.floor(i / 20) + 1}-${i % 20 + 1}`}
        aria-pressed={selected.includes(i)} disabled={disabled} onClick={event => select([i], event.ctrlKey || event.metaKey)}>
        <ColorSwatch color={color} fill />
      </Button>)}
    </Surface>}
  </div>;
});

export function PerkeyKeycapTools({ editor, count, disabled }: { editor: KeycapEditor; count: number; disabled: boolean }) {
  return <div className="ccc-actions ccc-perkey-tools">
    <Button variant="ghost" size="compact" disabled={disabled}
      onClick={() => editor.setSelected(Array.from({ length: count }, (_, index) => index))}>全选灯位</Button>
    <Button icon="delete" variant="ghost" size="compact" disabled={disabled || editor.selected.length === 0}
      onClick={() => editor.setSelected([])}>清除选择</Button>
    {editor.layout && <Button variant="ghost" size="compact" disabled={disabled} onClick={editor.toggleMatrix}>
      {editor.matrix ? "显示键帽" : "显示灯位矩阵"}</Button>}
  </div>;
}

export function PerkeyColors({ colors, editor, disabled, onChange }: {
  colors: RgbColor[]; editor: KeycapEditor; disabled: boolean; onChange: (colors: RgbColor[]) => void;
}) {
  const { selected, paint, setPaint } = editor;
  return <>
    <p className="ccc-control-caption" role="status">已选 {selected.length} 个灯位 · Ctrl / ⌘ 多选</p>
    <LightingColorEditor label="逐键颜色" color={paint} disabled={disabled} onChange={setPaint} />
    <div className="ccc-actions">
      <Button variant="secondary" size="compact" disabled={disabled || selected.length === 0}
        onClick={() => onChange(colors.map((color, index) => selected.includes(index) ? paint : color))}>填充所选键</Button>
    </div>
  </>;
}
