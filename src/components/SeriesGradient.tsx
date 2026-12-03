import type { SVGProps } from "react";

export function SeriesGradient({ id, ...coordinates }: SVGProps<SVGLinearGradientElement> & { id: string }) {
  return <linearGradient id={id} {...coordinates}>
    <stop stopColor="var(--ccc-series-from)" />
    <stop offset="1" stopColor="var(--ccc-series-to)" />
  </linearGradient>;
}
