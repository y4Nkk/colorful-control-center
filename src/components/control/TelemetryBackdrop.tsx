import { useId } from "react";

export function TelemetryBackdrop({ color = "var(--ccc-series-from)", fadeFromTop = false }: {
  color?: string;
  fadeFromTop?: boolean;
}) {
  const gradient = useId();
  return <svg className="ccc-telemetry-backdrop" viewBox="0 0 100 100" preserveAspectRatio="none"
    aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={gradient} x1="0" y1="0" x2={fadeFromTop ? "0" : "1"} y2="1">
        <stop stopColor={color} stopOpacity={fadeFromTop ? ".05" : "0"} />
        <stop offset="1" stopColor={color} stopOpacity={fadeFromTop ? "0" : ".20"} />
      </linearGradient>
    </defs>
    <rect width="100" height="100" fill={`url(#${gradient})`} />
  </svg>;
}
