import type { RgbColor } from "../../api/client";
import { sameColor } from "../../lib/color";
import { Button } from "../Button";
import { ColorPickerEditor } from "../ColorPickerEditor";
import { ColorSwatch } from "../ColorSwatch";
import { Tooltip } from "../Tooltip";

const quickColors = [
  { name: "红", color: { r: 255, g: 48, b: 68 } }, { name: "橙", color: { r: 255, g: 142, b: 41 } },
  { name: "黄", color: { r: 255, g: 213, b: 37 } }, { name: "绿", color: { r: 47, g: 206, b: 102 } },
  { name: "青", color: { r: 37, g: 219, b: 225 } }, { name: "蓝", color: { r: 63, g: 133, b: 245 } },
  { name: "紫", color: { r: 128, g: 76, b: 239 } }, { name: "粉", color: { r: 251, g: 94, b: 171 } },
  { name: "白", color: { r: 255, g: 255, b: 255 } }, { name: "黑", color: { r: 0, g: 0, b: 0 } },
];

export function LightingColorEditor({ label, color, disabled, onChange }: {
  label: string; color: RgbColor; disabled?: boolean; onChange: (color: RgbColor) => void;
}) {
  return <div role="group" aria-label={label} className="ccc-lighting-color-editor">
    <ColorPickerEditor key={label} value={color} onChange={onChange} disabled={disabled} palette={
      <div className="ccc-lighting-palette" role="group" aria-label="常用色">
        {quickColors.map(preset => <Tooltip key={preset.name} content={preset.name + "色"}>
          <Button variant="swatch" aria-label={preset.name + "色"} aria-pressed={sameColor(color, preset.color)}
            disabled={disabled} onClick={() => onChange(preset.color)}><ColorSwatch color={preset.color} fill /></Button>
        </Tooltip>)}
      </div>
    } />
  </div>;
}
