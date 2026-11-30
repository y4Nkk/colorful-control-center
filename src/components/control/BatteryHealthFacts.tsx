import { useState } from "react";
import type { BatteryHealthReport } from "../../api/client";
import { Button } from "../Button";
import { DetailsDialog } from "../DetailsDialog";
import { FactList, FactStatus } from "../FactList";

const status = { notPresent: "未检测到电池", discharging: "正在放电", idle: "未充放电", charging: "正在充电" };
const wh = (value: number | null) => value === null ? "未知" : (value / 1000).toFixed(1) + " Wh";

export function BatteryHealthFacts({ report, reread }: { report: BatteryHealthReport; reread: () => void }) {
  const [before, setBefore] = useState<number | null>(null);
  const { designMwh, fullMwh, remainingMwh, chargeRateMw } = report;
  const health = designMwh && fullMwh !== null ? Math.round(fullMwh / designMwh * 100) + "%" : "未知";
  return <>
    <FactList label="Windows 电池报告" compact facts={[
      { label: "电池状态", icon: "battery", value: <FactStatus>{report.status ? status[report.status] : "未知"}</FactStatus> },
      ...(report.status === "notPresent" ? [] : [
        { label: "设计容量", value: wh(designMwh) },
        { label: "满充容量", value: wh(fullMwh) },
        { label: "剩余容量", value: wh(remainingMwh) },
        { label: "满充与设计容量比", value: health },
        { label: "充放电功率", value: chargeRateMw === null ? "未知" : (chargeRateMw / 1000).toFixed(1) + " W" },
      ]),
    ]} />
    {report.status !== "notPresent" && <div className="ccc-actions ccc-module-control-end">
      <DetailsDialog title="电池校准指引" label="查看校准指引">
        <ol>
          <li>记录当前满充容量。</li>
          <li>按设备厂商提供的校准步骤操作，期间可查看系统报告的充放电状态。</li>
          <li>完成后重新读取电池报告并对照满充容量。容量变化反映电量计的估算。</li>
        </ol>
        {before !== null && <FactList layout="comparison" compact facts={[
          { label: "满充容量", current: wh(before), value: wh(fullMwh) },
        ]} />}
        <div className="ccc-actions">
          <Button variant="secondary" disabled={fullMwh === null} onClick={() => setBefore(fullMwh)}>记录校准前读数</Button>
          <Button variant="ghost" icon="refresh" onClick={reread}>重新读取电池报告</Button>
        </div>
      </DetailsDialog>
    </div>}
  </>;
}
