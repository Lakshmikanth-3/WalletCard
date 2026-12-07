import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import script from "./script.json";
import timing from "./timing.json";
import { Subtitles, clamp } from "./ui";
import { Problem, Intro, Escrow, Reveal } from "./scenes";
import { Live, Alerts, Explorer, liveFrames } from "./live";

export const FPS = 30;
const PAD = 1.4; // seconds of breathing room after each narration
const SCENES: Record<string, React.FC<{ frames: number }>> = { problem: Problem, intro: Intro, live: Live, alerts: Alerts, explorer: Explorer, escrow: Escrow, reveal: Reveal };
const MIN: Record<string, number> = { reveal: 24, escrow: 16, alerts: 16, explorer: 20 };

export const plan = (() => {
  let from = 0;
  return (script as { id: string; text: string }[]).map((s) => {
    const frames = s.id === "live" ? liveFrames : Math.round(Math.max((timing as Record<string, number>)[s.id] + PAD, MIN[s.id] || 0) * FPS);
    const item = { ...s, from, frames };
    from += frames;
    return item;
  });
})();
export const totalFrames = plan.reduce((a, p) => a + p.frames, 0) + 30;

/** Fade in and out at the edges of each scene. */
const Shell: React.FC<{ frames: number; children: React.ReactNode }> = ({ frames, children }) => {
  const f = useCurrentFrame();
  const o = interpolate(f, [0, 12, frames - 12, frames], [0, 1, 1, 0], clamp);
  return <AbsoluteFill style={{ opacity: o }}>{children}</AbsoluteFill>;
};

export const WalletCardDemo: React.FC = () => (
  <AbsoluteFill style={{ background: "#050914" }}>
    {plan.map((p) => {
      const Scene = SCENES[p.id];
      return (
        <Sequence key={p.id} from={p.from} durationInFrames={p.frames} name={p.id}>
          <Shell frames={p.frames}><Scene frames={p.frames} /></Shell>
          {p.text ? <Sequence from={6}><Audio src={staticFile(`voice/${p.id}.wav`)} /></Sequence> : null}
          {p.text ? <Subtitles text={p.text} frames={p.frames} lead={6} /> : null}
        </Sequence>
      );
    })}
  </AbsoluteFill>
);
