import type { ReactNode } from "react";
import { SegmentedControl } from "../SegmentedControl";

const modeMarks: Record<string, string> = {
  同色: "M4 6h12M4 10h12M4 14h12",
  分区: "M3 5v10m5-10v10m5-10v10m4-10v10",
  静态分区: "M3 5v10m5-10v10m5-10v10m4-10v10",
  逐键静态: "M3 4h5v5H3zm9 0h5v5h-5zM3 13h5v4H3zm9 0h5v4h-5z",
  呼吸: "M2 10h3q2 0 3-4t3 0l1 6q1 4 3 0l1-2h2",
  循环: "M15.5 6A6.3 6.3 0 1 0 16 13M12 6h4V2",
  波浪: "M2 7q3-4 7 0t9 0M2 13q3-4 7 0t9 0",
  舞动: "M3 8v4m3-8v11m4-8v10m4-13v8m3-4v6",
  节奏: "M2 14h3V8h3v6h4V5h3v9h3",
  闪烁: "M10 2l1.6 5.6L17 10l-5.4 1.8L10 18l-1.8-6.2L3 10l5.2-2.4z",
  随机: "M2 5h3c4 0 6 10 10 10h3m-3-3 3 3-3 3M2 15h3l3-3m4-5 3-2h3m-3-3 3 3-3 3",
  扫描: "M2 4h4m-4 4h8M2 12h12M2 16h16",
  蛇形: "M3 5h11a2.5 2.5 0 0 1 0 5H6a2.5 2.5 0 0 0 0 5h11",
  涟漪: "M7 7a4 4 0 1 0 6 0M4 4a8 8 0 1 0 12 0",
  "Fn 提示": "M3 15V5h6M3 10h5m3 5V9m0 2c1-3 5-3 5 0v4",
  按键渐灭: "M3 4v12m4-10v9m4-7v6m4-4v3",
};

export function LightingModeChoices({ label, value, options, disabled, onChange }: {
  label: string; value: string; options: readonly { value: string; label: string }[];
  disabled?: boolean; onChange: (value: string) => void;
}) {
  return <SegmentedControl label={label} value={value} disabled={disabled} onChange={onChange} tiles
    options={options.map(option => ({ ...option, label: <span className="ccc-lighting-mode-label">
      <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20" fill="none" stroke="currentColor"
        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={modeMarks[option.label]} /></svg>
      {option.label}
    </span> }))} />;
}

export function LightingWorkbench({ modes, settings, colors }: { modes?: ReactNode; settings?: ReactNode; colors?: ReactNode }) {
  return <div className="ccc-lighting-workbench">
    {modes && <section aria-label="灯效模式"><h3>灯效模式</h3>{modes}</section>}
    {settings && <section aria-label="灯效设置"><h3>灯效设置</h3>{settings}</section>}
    {colors && <section aria-label="灯效颜色"><h3>灯效颜色</h3>{colors}</section>}
  </div>;
}
