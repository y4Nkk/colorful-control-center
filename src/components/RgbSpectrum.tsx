import { useId } from "react";

const hueColor = (hue: number) => `hsl(${hue} 100% 50%)`;
export function HueSpectrum({ vertical = false }: { vertical?: boolean }) {
  const gradient = useId();
  return <svg className="ccc-rgb-spectrum" viewBox="0 0 360 12" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <defs><linearGradient id={gradient} x2={vertical ? 0 : 1} y2={vertical ? 1 : 0} colorInterpolation="sRGB">
      {[0, 60, 120, 180, 240, 300, 360].map(hue => <stop key={hue} offset={hue / 360} stopColor={hueColor(hue)} />)}
    </linearGradient></defs>
    <rect width="360" height="12" fill={`url(#${gradient})`} />
  </svg>;
}

export function SaturationSpectrum({ hue }: { hue: number }) {
  const id = useId();
  return <svg className="ccc-rgb-spectrum" viewBox="0 0 100 50" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={`${id}-saturation`}>
        <stop stopColor="white" /><stop offset="1" stopColor={hueColor(hue)} />
      </linearGradient>
      <linearGradient id={`${id}-value`} x2="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stopColor="black" stopOpacity="0" /><stop offset="1" stopColor="black" />
      </linearGradient>
    </defs>
    <rect width="100" height="50" fill={`url(#${id}-saturation)`} />
    <rect width="100" height="50" fill={`url(#${id}-value)`} />
  </svg>;
}
