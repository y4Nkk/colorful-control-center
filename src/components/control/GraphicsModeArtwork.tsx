import { useId } from "react";

type GraphicsRoute = "integrated" | "discrete" | "hybrid" | "dynamic";
type NodeKind = "integrated" | "discrete" | "display" | "switch";
type RouteNode = [kind: NodeKind, x: number, y: number];

const nodeNames = { integrated: "集显", discrete: "独显", display: "屏幕", switch: "切换" };
const layouts: Record<GraphicsRoute, { height: number; nodes: RouteNode[]; paths: string[]; label: string }> = {
  integrated: { height: 63, nodes: [["integrated", 43, 22], ["display", 173, 22]],
    paths: ["M62 22H149"], label: "集显输出到屏幕" },
  discrete: { height: 63, nodes: [["discrete", 43, 22], ["display", 173, 22]],
    paths: ["M62 22H149"], label: "独显输出到屏幕" },
  hybrid: { height: 63, nodes: [["discrete", 33, 22], ["integrated", 108, 22], ["display", 183, 22]],
    paths: ["M52 22H84", "M127 22H159"], label: "独显渲染，经集显输出到屏幕" },
  dynamic: { height: 113, nodes: [["integrated", 33, 22], ["discrete", 33, 72], ["switch", 108, 47], ["display", 183, 47]],
    paths: ["M52 22H66Q77 22 77 35Q77 47 84 47", "M52 72H66Q77 72 77 59Q77 47 84 47", "M127 47H159"],
    label: "集显与独显可动态切换输出到屏幕" },
};

function SignalNodeFace({ kind }: { kind: NodeKind }) {
  if (kind === "integrated") return <>
    <path d="M-8-8h16v16H-8zM-5-11v3m5-3v3m5-3v3M-5 8v3m5-3v3m5-3v3M-11-5h3m-3 5h3m-3 5h3m16-10h3m-3 5h3m-3 5h3" />
    <rect x="-4" y="-4" width="8" height="8" rx="1.2" fill="var(--ccc-display-art-ice)" />
  </>;
  if (kind === "discrete") return <>
    <rect x="-12" y="-7" width="24" height="14" rx="3" fill="var(--ccc-display-art-depth)" />
    <path d="M-7 7v3h9V7" stroke="var(--ccc-hardware-art-gold)" />
    <circle cx="-6" cy="0" r="3.3" /><circle cx="6" cy="0" r="3.3" />
  </>;
  if (kind === "display") return <>
    <rect x="-12" y="-8" width="24" height="15" rx="3" fill="var(--ccc-display-art-depth)" />
    <path d="M0 7v4m-5 0H5M-9-5H9" />
  </>;
  return <path d="M-9-4H8m-4-4 4 4-4 4m5 5h-17m4-4-4 4 4 4" />;
}

export function GraphicsModeArtwork({ route }: { route: GraphicsRoute }) {
  const id = `ccc-graphics-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const layout = layouts[route];
  const nodeFill = `url(#${id}-surface)`;
  return <svg className="ccc-graphics-route-art" viewBox={`0 0 216 ${layout.height}`} fill="none"
    role="img" aria-label={layout.label} focusable="false" data-route={route}>
    <defs>
      <linearGradient id={`${id}-surface`} x2=".86" y2="1">
        <stop stopColor="var(--ccc-display-art-metal-light)" />
        <stop offset="1" stopColor="var(--ccc-display-art-metal)" />
      </linearGradient>
      <marker id={`${id}-arrow`} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
        <path d="M0 0l6 3-6 3Z" fill="currentColor" />
      </marker>
    </defs>
    <g data-routes="true" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"
      strokeDasharray={route === "dynamic" ? "2 3" : undefined}>
      {layout.paths.map(path => <path key={path} d={path} markerEnd={`url(#${id}-arrow)`} />)}
    </g>
    {layout.nodes.map(([kind, x, y]) => <g key={kind} data-node={kind} transform={`translate(${x} ${y})`}>
      <rect x="-19" y="-16" width="38" height="32" rx="7" fill={nodeFill} stroke="var(--ccc-display-art-metal)" />
      <g stroke={kind === "discrete" || kind === "display" ? "var(--ccc-display-art-ice)" : "currentColor"}
        strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round"><SignalNodeFace kind={kind} /></g>
      <text y="30" textAnchor="middle" fill="var(--ccc-text-muted)" fontSize="9">{nodeNames[kind]}</text>
    </g>)}
  </svg>;
}
