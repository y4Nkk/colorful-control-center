import { useCallback, useEffect, useRef } from "react";

const blades = [0, 72, 144, 216, 288];
const blade = "M5-16C7-33 20-60 42-67C52-70 64-67 67-58C69-51 64-44 56-40C43-34 37-25 27-17C20-11 14-10 10-12C7-12 5-14 5-16Z";

export function FanImpeller({ rpm, running, seriesPaint }: { rpm: number | null; running: boolean; seriesPaint: string }) {
  const wheel = useRef<SVGGElement>(null);
  const rate = Math.min(5, 0.45 + (rpm ?? 0) / 1700);
  const setRate = useCallback(() => {
    // Adjust the existing rotation in place to keep its angle across samples.
    wheel.current?.getAnimations()[0]?.updatePlaybackRate(rate);
  }, [rate]);
  useEffect(setRate, [setRate, running]);

  return <g transform="translate(90 82)">
    <circle r="51" fill="currentColor" opacity=".12" />
    <circle r="49.5" fill="none" stroke="currentColor" opacity=".11" />
    <g ref={wheel} className="ccc-fan-impeller" data-running={running || undefined} onAnimationStart={setRate}>
      {blades.map(angle => <path key={angle} transform={`rotate(${angle - 9}) scale(.51)`}
        d={blade} fill={seriesPaint} stroke="currentColor" strokeWidth=".7" strokeOpacity=".28" />)}
    </g>
    <circle r="11" fill="currentColor" />
    <circle r="7" fill={seriesPaint} stroke="var(--ccc-content)" strokeOpacity=".4" />
  </g>;
}
