import type { BuiltinProfileId } from "../../api/client";
import { HardwareMaterialArtwork } from "../control/HardwareMaterialArtwork";

const palettes: Record<BuiltinProfileId, "quiet" | "eco" | "performance"> = {
  quietOffice: "quiet",
  mobileBattery: "eco",
  pluggedGaming: "performance",
};

const controller = "M48 38h42q22 0 30 22l7 19q3 10-6 12-5 1-10-4L98 75H43L29 87q-5 5-10 4-9-2-6-12l7-19q8-22 28-22Z";

export function BuiltinProfileArtwork({ profile }: { profile: BuiltinProfileId }) {
  return <HardwareMaterialArtwork className="ccc-builtin-profile-art" palette={palettes[profile]}
    viewBox="0 0 220 108">{paint => <>
    <ellipse data-material-shadow="" cx="114" cy="96" rx="92" ry="10" fill={paint.shadow} />
    {profile === "quietOffice" && <>
      <path d="m126 21 41-8 20 14v45l-61 12Z" fill="var(--material-deep)" />
      <path d="m120 18 45-9 19 14v46l-64 12Z" fill={paint.face} />
      <path d="M165 9v17l19-3Z" fill={paint.metal} />
      <path d="m133 33 17-3m-17 14 37-7m-37 19 37-7" fill="none" stroke="var(--material-deep)"
        strokeWidth="1.8" strokeLinecap="round" opacity=".58" />
      <path d="m37 43 91-14 6 5v43L43 91l-6-6Z" fill="var(--material-deep)" />
      <path d="m42 43 92-14v47L42 93Z" fill={paint.metal} />
      <path d="m47 48 81-14v37L47 85Z" fill={paint.glass} />
      <path d="m56 57 17-3m-17 10 42-8m-42 15 29-6" fill="none" stroke="var(--material-light)"
        strokeWidth="2" strokeLinecap="round" opacity=".8" />
      <path d="m42 89 92-16 25 9-94 19L31 95Z" fill={paint.metal} />
      <path d="m31 95 34 6 94-19v4l-94 19-34-7Z" fill="var(--material-low)" />
      <path d="m48 92 86-16 12 5-84 16Z" fill="var(--material-deep)" opacity=".68" />
    </>}
    {profile === "mobileBattery" && <>
      <path d="m18 44 132-21 26 19v21L44 85 16 65Z" fill={paint.glass} />
      <path d="m17 42 133-23 26 22L44 65Z" fill={paint.face} />
      <path d="m174 49 15-3q5 0 5 4v6l-20 3Z" fill={paint.metal} />
      <path d="m43 65 132-24v20L43 84Z" fill={paint.glass} />
      <path d="m17 42 27 23 132-24m-130 35 125-23" fill="none" stroke="var(--material-light)" opacity=".7" />
      <g transform="matrix(1 -.18 .63 .57 35 42)" fill="var(--material-light)">
        <rect width="26" height="24" rx="4" opacity=".86" />
        <rect x="31" width="26" height="24" rx="4" opacity=".86" />
        <rect x="62" width="26" height="24" rx="4" opacity=".86" />
      </g>
      <path d="M193 30c-10 2-20 0-18-8 3-9 18-8 24-17 4 13 1 22-6 25Z" fill={paint.face} />
      <path d="M171 40c8-10 15-16 23-21" data-material-signal="" fill="none" strokeWidth="2" strokeLinecap="round" />
    </>}
    {profile === "pluggedGaming" && <>
      <path d="M97 39V25q0-12 12-12h43q15 0 15 15v16" fill="none" stroke="var(--material-deep)" strokeWidth="6" strokeLinecap="round" />
      <path d="M95 39V25q0-12 12-12h43q15 0 15 15v16" fill="none" stroke="var(--material-mid)" strokeWidth="2" strokeLinecap="round" />
      <g transform="translate(0 13) matrix(1 -.16 .14 1 0 0)">
        <path d={controller} transform="translate(2 6)" fill={paint.glass} />
        <path d={controller} fill={paint.face} />
        <path d="M32 47q8-8 17-8h40q14 0 22 11m-86 9-6 21" fill="none" stroke="var(--material-light)" opacity=".76" strokeWidth="1.5" />
        <path d="M38 58h9v-8h7v8h8v7h-8v8h-7v-8h-9Z" fill={paint.glass} />
        <g fill="var(--material-deep)">
          <circle cx="91" cy="54" r="3.8" /><circle cx="99" cy="62" r="3.8" />
          <circle cx="83" cy="62" r="3.8" /><circle cx="91" cy="70" r="3.8" />
        </g>
        <path d="M66 66h9" fill="none" stroke="var(--material-light)" strokeWidth="2.3" strokeLinecap="round" />
      </g>
      <path d="m154 41 27-4 9 7v16l-28 7-8-7Z" fill={paint.glass} />
      <path d="m154 41 27-4 9 7-28 7Z" fill={paint.metal} />
      <path d="m162 51 28-7v16l-28 7Z" fill={paint.face} />
      <path d="M166 66l4-1v10l-4 1Zm12-3 4-1v10l-4 1Z" fill="var(--ccc-hardware-art-gold)" />
      <path d="m196 55 9-5m-8 13 10-1" data-material-signal="" fill="none" strokeWidth="2" strokeLinecap="round" />
    </>}
  </>}</HardwareMaterialArtwork>;
}
