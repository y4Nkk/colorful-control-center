import { memo, useId, useState, type PointerEvent } from "react";
import { SeriesGradient } from "../SeriesGradient";
import { fmtClock } from "./format";
import type { PlotPoint, timeTrace } from "./plot";

interface TrendSeries {
  id: string;
  trace: ReturnType<typeof timeTrace>;
}

interface TrendTick {
  position: number;
  label: string;
}

interface TrendChartProps {
  label: string;
  minutes: number;
  gapPercent: number;
  series: TrendSeries;
  ticks: readonly TrendTick[];
  formatValue: (value: number) => string;
  empty?: string;
}

function closestSample(positions: readonly PlotPoint[], position: number, tolerance: number) {
  let sample: PlotPoint | null = null;
  let distance = tolerance;
  for (const point of positions) {
    const offset = Math.abs(point.x - position);
    if (point.x < 0 || point.x > 100 || offset > distance) continue;
    sample = point;
    distance = offset;
  }
  return sample;
}

const TrendPaths = memo(function TrendPaths({ series }: { series: TrendSeries }) {
  const line = useId();
  const fade = useId();
  if (!series.trace.line) return null;
  return <g>
    <defs>
      <SeriesGradient id={line} gradientUnits="userSpaceOnUse" x1="0" x2="100" y1="0" y2="0" />
      {series.trace.area && <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="var(--ccc-series-from)" stopOpacity=".24" />
        <stop offset="1" stopColor="var(--ccc-series-to)" stopOpacity=".03" />
      </linearGradient>}
    </defs>
    {series.trace.area && <path className="ccc-trend-area" d={series.trace.area} fill={`url(#${fade})`} />}
    <path className="ccc-trend-line" stroke={`url(#${line})`} d={series.trace.line} data-series={series.id} vectorEffect="non-scaling-stroke" />
  </g>;
});

const TrendMarkers = memo(function TrendMarkers({ series }: Pick<TrendChartProps, "series">) {
  return series.trace.markers.map(marker => <span key={marker.atMs} className="ccc-trend-marker" aria-hidden="true"
    style={{ left: `${marker.x}%`, top: `${marker.y}%` }} />);
});

function TrendTooltip({ sample, formatValue }: {
  sample: PlotPoint;
  formatValue: TrendChartProps["formatValue"];
}) {
  return <div className="ccc-trend-hover" aria-hidden="true">
    <span className="ccc-trend-hover-point"
      style={{ left: `${sample.x}%`, top: `${sample.y}%` }} />
    <div className="ccc-trend-tooltip" data-side={sample.x > 55 ? "start" : "end"}>
      <time className="ccc-mono">{fmtClock(sample.atMs)}</time>
      <strong className="ccc-mono">{formatValue(sample.value)}</strong>
    </div>
  </div>;
}

export function TrendChart({ label, minutes, gapPercent, series, ticks, formatValue, empty }: TrendChartProps) {
  const [position, setPosition] = useState<number | null>(null);
  const sample = position == null ? null : closestSample(series.trace.positions, position, gapPercent / 2);
  const trackPointer = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    setPosition(bounds.width ? (event.clientX - bounds.left) / bounds.width * 100 : null);
  };
  return <div className="ccc-trend-chart" role="img" aria-label={empty ? `${label}，${empty}` : label}>
    <div className="ccc-trend-caption" aria-hidden="true"><strong>温度趋势</strong><span>近 {minutes} 分钟</span></div>
    <div className="ccc-trend-plot" onPointerMove={trackPointer}
      onPointerLeave={() => setPosition(null)} onPointerCancel={() => setPosition(null)}>
      <svg className="ccc-trend-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {ticks.map(({ position: y, label: tick }) => <path key={tick}
          className="ccc-trend-grid" d={`M0 ${y.toFixed(3)}H100`} vectorEffect="non-scaling-stroke" />)}
        <TrendPaths series={series} />
        {sample && <path className="ccc-trend-cursor" d={`M${sample.x.toFixed(3)} 0V100`} vectorEffect="non-scaling-stroke" />}
      </svg>
      {ticks.map(tick => <span key={tick.label} className="ccc-trend-tick ccc-mono"
        style={{ top: `${tick.position}%` }} aria-hidden="true">{tick.label}</span>)}
      <TrendMarkers series={series} />
      {empty && <span className="ccc-trend-empty">{empty}</span>}
      {sample && <TrendTooltip sample={sample} formatValue={formatValue} />}
    </div>
  </div>;
}
