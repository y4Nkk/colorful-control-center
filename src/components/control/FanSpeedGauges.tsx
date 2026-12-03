import { useId } from "react";
import { FAN_LABELS, type FanId, type HardwareSnapshot, type RpmFan } from "../../api/client";
import { HARDWARE_HISTORY_GAP_MS } from "../../app/useHardwareHistory";
import { SeriesGradient } from "../SeriesGradient";
import { fmtInt } from "./format";
import { FanImpeller } from "./FanImpeller";
import { timeTrace } from "./plot";
import { TelemetryBackdrop } from "./TelemetryBackdrop";

const RPM_PER_THOUSAND = 1_000;
const MINIMUM_SCALE_RPM = 4_000;
const TREND_SECONDS = 60;
const TREND_WINDOW_MS = TREND_SECONDS * 1_000;
const CENTER_X = 90;
const CENTER_Y = 82;
const START_ANGLE = -225;
const SWEEP = 270;
const RADIUS = 61;

function dialPoint(angle: number, radius: number) {
  const radians = angle * Math.PI / 180;
  return [
    Number((CENTER_X + radius * Math.cos(radians)).toFixed(2)),
    Number((CENTER_Y + radius * Math.sin(radians)).toFixed(2)),
  ] as const;
}

const dialTrack = `M${dialPoint(START_ANGLE, RADIUS).join(" ")} A${RADIUS} ${RADIUS} 0 1 1 ${dialPoint(START_ANGLE + SWEEP, RADIUS).join(" ")}`;

function validRpm(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value) && value >= 0;
}

function speedScale(ids: readonly FanId[], ratedFans: readonly RpmFan[], samples: readonly HardwareSnapshot[]) {
  let highest = MINIMUM_SCALE_RPM;
  for (const fan of ratedFans) {
    if (ids.includes(fan.id) && validRpm(fan.maximumRpm)) highest = Math.max(highest, fan.maximumRpm);
  }
  for (const sample of samples) {
    for (const id of ids) {
      const rpm = sample.fan[id]?.rpm;
      if (validRpm(rpm)) highest = Math.max(highest, rpm);
    }
  }
  return Math.ceil(highest / RPM_PER_THOUSAND);
}

function DialTicks({ maximum, band }: { maximum: number; band: number | null }) {
  const labelStep = Math.ceil(maximum / 10);
  const divisions = labelStep === 1 ? 4 : 2;
  const interval = labelStep / divisions;
  const marks = Array.from({ length: Math.ceil(maximum / interval) }, (_, index) => index * interval);
  const values = new Set([...marks, maximum]);
  if (band !== null) values.add(band);
  return <g>{[...values].sort((a, b) => a - b).map(value => {
    const selected = value === band;
    const major = selected || value === maximum || value % labelStep === 0;
    const angle = START_ANGLE + SWEEP * value / maximum;
    const [x1, y1] = dialPoint(angle, major ? 66 : 68);
    const [x2, y2] = dialPoint(angle, 71);
    const [x, y] = dialPoint(angle, 80);
    const showLabel = major && (selected || band === null || Math.abs(value - band) >= labelStep * .7);
    return <g key={value} data-band={selected || undefined}>
      <line className="ccc-fan-dial-tick" data-major={major || undefined} x1={x1} y1={y1} x2={x2} y2={y2} />
      {selected && <rect className="ccc-fan-dial-band" x={x - (String(value).length + 1) * 5} y={y - 10}
        width={(String(value).length + 1) * 10} height="20" rx="8" />}
      {showLabel && <text className="ccc-fan-dial-scale" x={x} y={y}>{value}</text>}
    </g>;
  })}</g>;
}

function FanSpeedDial({ name, rpm, maximum, stale, active }: {
  name: string;
  rpm: number | null;
  maximum: number;
  stale: boolean;
  active: boolean;
}) {
  const gradient = useId();
  const measured = rpm !== null;
  const speed = measured ? rpm / RPM_PER_THOUSAND : 0;
  const portion = speed / maximum;
  const readout = measured ? fmtInt(rpm) : "—";
  const thousands = readout.length > 3 ? readout.slice(0, -3) : readout;
  const remainder = readout.length > 3 ? readout.slice(-3) : "";
  return <div className="ccc-fan-dial" role={measured ? "meter" : "img"}
    aria-label={measured ? `${name} ${stale ? "上次转速" : "实测转速"}` : `${name} 转速未读取`}
    aria-valuemin={measured ? 0 : undefined} aria-valuemax={measured ? maximum : undefined}
    aria-valuenow={measured ? speed : undefined} aria-valuetext={measured ? `${readout} RPM` : undefined}
    data-stale={stale && measured || undefined}>
    <div className="ccc-fan-dial-reading ccc-mono" aria-hidden="true">
      <span className="ccc-fan-dial-value">{thousands}{remainder && <span className="ccc-fan-dial-tail">{remainder}</span>}</span>
      {stale && measured && <span className="ccc-fan-dial-stale ccc-control-caption">上次转速</span>}
    </div>
    <svg viewBox="-12 -12 204 180" aria-hidden="true" focusable="false">
      <defs><SeriesGradient id={gradient} x2="95%" y2="28%" /></defs>
      <path className="ccc-fan-dial-track" d={dialTrack} />
      {portion > 0 && <path className="ccc-fan-dial-fill" d={dialTrack} stroke={`url(#${gradient})`}
        pathLength="100" strokeDasharray={`${portion * 100} 100`} />}
      <DialTicks maximum={maximum} band={measured ? Math.floor(speed) : null} />
      <FanImpeller rpm={rpm} running={active && !stale && speed > 0} seriesPaint={`url(#${gradient})`} />
      {measured &&
        <path className="ccc-fan-dial-needle" d="m145 82 6-3.3v6.6Z"
          transform={`rotate(${START_ANGLE + SWEEP * portion} ${CENTER_X} ${CENTER_Y})`} />
      }
    </svg>
  </div>;
}

function FanSpeedTrend({ id, samples, start, maximumRpm, stale }: {
  id: FanId;
  samples: readonly HardwareSnapshot[];
  start: number;
  maximumRpm: number;
  stale: boolean;
}) {
  const points = samples.map(sample => {
    const rpm = sample.fan[id]?.rpm;
    return { atMs: sample.sampledAtMs, value: validRpm(rpm) ? rpm : null };
  });
  const trace = timeTrace(points, { min: 0, max: maximumRpm }, start, TREND_WINDOW_MS, HARDWARE_HISTORY_GAP_MS);
  const caption = `近 ${TREND_SECONDS} 秒转速`;
  const status = !trace.positions.length ? "暂无读数" : stale ? "截至上次采样" : null;
  return <figure className="ccc-fan-trend" data-stale={stale || undefined} role="img"
    aria-label={[`${FAN_LABELS[id]} ${caption}`, status].filter(Boolean).join(" · ")}>
    <div className="ccc-fan-trend-plot" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <path className="ccc-fan-trend-baseline" d="M0 100H100" vectorEffect="non-scaling-stroke" />
        {trace.area && <path className="ccc-fan-trend-area" d={trace.area} />}
        {trace.line && <path className="ccc-fan-trend-line" d={trace.line} vectorEffect="non-scaling-stroke" />}
      </svg>
      {trace.markers.map(({ atMs, x, y }) => <span key={atMs} className="ccc-fan-trend-point"
        style={{ left: `${x}%`, top: `${y}%` }} />)}
    </div>
    <figcaption>{caption}{status && ` · ${status}`}</figcaption>
  </figure>;
}

export function FanSpeedGauges({ ids, live, ratedFans, samples, stale, active }: {
  ids: readonly FanId[];
  live: HardwareSnapshot | null;
  ratedFans: readonly RpmFan[];
  samples: readonly HardwareSnapshot[];
  stale: boolean;
  active: boolean;
}) {
  const maximum = speedScale(ids, ratedFans, samples);
  const end = live?.sampledAtMs ?? 0;
  const start = end - TREND_WINDOW_MS;
  const recent = samples.filter(sample => sample.sampledAtMs >= start && sample.sampledAtMs <= end);
  return <div className="ccc-fan-speed">
    <h3>风扇转速</h3>
    {ids.length ? <div className="ccc-fan-speed-grid">
      {ids.map(id => {
        const name = FAN_LABELS[id], reading = live?.fan[id];
        const rpm = validRpm(reading?.rpm) ? reading.rpm : null;
        const temp = reading?.tempC ?? null;
        return <div key={id} className="ccc-fan-speed-card" data-palette={`dial-${id}`} role="group" aria-label={`${name} 实况`}>
          <TelemetryBackdrop />
          <div className="ccc-fan-speed-heading">
            <h4 className="ccc-fan-name">{name}</h4>
            <dl className="ccc-fan-speed-temperature">
              <dt>{stale && temp !== null ? "上次温度" : "温度"}</dt>
              <dd className="ccc-mono">{temp === null ? "—" : <>{fmtInt(temp)} <span>°C</span></>}</dd>
            </dl>
          </div>
          <div className="ccc-fan-speed-instrument">
            <FanSpeedDial name={name} rpm={rpm} maximum={maximum} stale={stale} active={active} />
            <FanSpeedTrend id={id} samples={recent} start={start} maximumRpm={maximum * RPM_PER_THOUSAND} stale={stale} />
          </div>
        </div>;
      })}
    </div> : <p className="ccc-control-caption">{samples.length ? "暂无转速读数" : "等待采样"}</p>}
  </div>;
}
