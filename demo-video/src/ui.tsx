import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

export const NAVY = "#050914";
export const BLUE = "#3d8bff";
export const GREEN = "#38d39f";
export const RED = "#ff5a5f";
export const FONT = "'Segoe UI', 'Inter', system-ui, sans-serif";
export const MONO = "'Cascadia Mono', Consolas, monospace";

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Plain 0 -> 1 spring for frame f (safe inside loops and conditions). */
export const sp = (f: number, at = 0, damping = 18) => spring({ frame: f - at, fps: 30, config: { damping, mass: 0.9 } });

/** 0 -> 1 spring that starts at frame `at`. */
export const useIn = (at = 0, damping = 18) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: f - at, fps, config: { damping, mass: 0.9 } });
};

export const Background: React.FC<{ tint?: string }> = ({ tint = BLUE }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: `radial-gradient(1200px 700px at ${50 + Math.sin(f / 90) * 8}% 35%, ${tint}22, transparent 60%), radial-gradient(900px 600px at 85% 90%, #1b2b5a55, transparent 60%), ${NAVY}` }}>
      <AbsoluteFill
        style={{
          backgroundImage: "linear-gradient(#ffffff08 1px, transparent 1px), linear-gradient(90deg, #ffffff08 1px, transparent 1px)",
          backgroundSize: "80px 80px",
          transform: `perspective(900px) rotateX(62deg) translateY(${(f * 1.2) % 80}px) scale(2.2)`,
          transformOrigin: "50% 100%",
          opacity: 0.55,
          top: "40%",
        }}
      />
    </AbsoluteFill>
  );
};

/** Big on-screen headline. */
export const Headline: React.FC<{ text: string; at?: number; y?: number; size?: number; color?: string }> = ({ text, at = 0, y = 110, size = 64, color = "#fff" }) => {
  const p = useIn(at);
  return (
    <div style={{ position: "absolute", top: y, left: 0, right: 0, textAlign: "center", fontFamily: FONT, fontWeight: 700, fontSize: size, color, letterSpacing: -1.5, opacity: p, transform: `translateY(${(1 - p) * 30}px)`, textShadow: "0 6px 30px #0008" }}>
      {text}
    </div>
  );
};

export const Label: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div style={{ fontFamily: MONO, fontSize: 18, letterSpacing: 3, textTransform: "uppercase", color: "#9fb3d9", ...style }}>{children}</div>
);

/** Glass panel. */
export const Glass: React.FC<{ style?: React.CSSProperties; children?: React.ReactNode }> = ({ style, children }) => (
  <div style={{ background: "linear-gradient(160deg, #ffffff16, #ffffff06)", border: "1px solid #ffffff22", borderRadius: 24, boxShadow: "0 30px 80px #0009, inset 0 1px 0 #ffffff22", backdropFilter: "blur(12px)", fontFamily: FONT, color: "#fff", ...style }}>
    {children}
  </div>
);

/** A real app screenshot inside a 3D laptop-style frame, slowly drifting. */
export const Screen: React.FC<{ src: string; at?: number; x?: number; y?: number; w?: number; tilt?: number; zoom?: [number, number]; focus?: string; label?: string }> = ({ src, at = 0, x = 960, y = 560, w = 1280, tilt = 8, zoom = [1, 1.08], focus = "50% 40%", label }) => {
  const f = useCurrentFrame();
  const p = useIn(at, 20);
  const z = interpolate(f - at, [0, 240], zoom, clamp);
  const h = (w * 1080) / 1920;
  return (
    <div style={{ position: "absolute", left: x - w / 2, top: y - h / 2, width: w, height: h, perspective: 1600, opacity: p }}>
      <div style={{ width: "100%", height: "100%", transform: `rotateY(${(1 - p) * -25 + tilt * Math.sin(f / 120)}deg) rotateX(${4 + (1 - p) * 10}deg) translateZ(${(p - 1) * 200}px)`, borderRadius: 18, overflow: "hidden", border: "2px solid #ffffff2a", boxShadow: "0 50px 120px #000c, 0 0 0 10px #0b1020" }}>
        <Img src={staticFile("shots/" + src)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${z})`, transformOrigin: focus }} />
      </div>
      {label ? <Label style={{ position: "absolute", top: h + 26, left: 0, right: 0, textAlign: "center", color: "#c9d6f2" }}>{label}</Label> : null}
    </div>
  );
};

/** Stylised person (no faces to fake): head + body, optional colour and mood. */
export const Person: React.FC<{ x: number; y: number; s?: number; color?: string; mood?: "neutral" | "tired" | "happy"; bob?: number }> = ({ x, y, s = 1, color = BLUE, mood = "neutral", bob = 0 }) => {
  const f = useCurrentFrame();
  const dy = Math.sin((f + bob * 13) / 14) * 3 * (mood === "tired" ? 0.4 : 1);
  const tiltHead = mood === "tired" ? 12 : 0;
  return (
    <svg style={{ position: "absolute", left: x - 60 * s, top: y - 230 * s + dy, overflow: "visible" }} width={120 * s} height={240 * s} viewBox="0 0 120 240">
      <defs>
        <linearGradient id={`b${color}`} x1="0" x2="1"><stop offset="0" stopColor={color} /><stop offset="1" stopColor="#0d1b3d" /></linearGradient>
      </defs>
      <ellipse cx="60" cy="236" rx="44" ry="6" fill="#0008" />
      <path d="M22 230 C22 150 32 108 60 108 C88 108 98 150 98 230 Z" fill={`url(#b${color})`} />
      <g transform={`rotate(${tiltHead} 60 70)`}>
        <circle cx="60" cy="66" r="30" fill="#e9c7a6" />
        <path d="M30 60 C32 30 88 30 90 60 C80 46 44 44 30 60Z" fill="#1b1b24" />
        {mood === "happy" ? <path d="M48 76 Q60 86 72 76" stroke="#5b3a2a" strokeWidth="3" fill="none" /> : mood === "tired" ? <path d="M48 82 Q60 76 72 82" stroke="#5b3a2a" strokeWidth="3" fill="none" /> : <path d="M50 80 L70 80" stroke="#5b3a2a" strokeWidth="3" />}
        <circle cx="49" cy="64" r="3" fill="#2a1a12" /><circle cx="71" cy="64" r="3" fill="#2a1a12" />
      </g>
    </svg>
  );
};

/** The WalletCard card face in CSS 3D. */
export const Card3D: React.FC<{ x: number; y: number; w?: number; at?: number; spin?: boolean; limit?: string; sample?: boolean }> = ({ x, y, w = 560, at = 0, spin = true, limit = "50 USDT", sample = true }) => {
  const f = useCurrentFrame();
  const p = useIn(at, 14);
  const h = w * 0.63;
  const ry = spin ? interpolate(p, [0, 1], [-160, 0]) + Math.sin((f - at) / 40) * 12 : 0;
  return (
    <div style={{ position: "absolute", left: x - w / 2, top: y - h / 2, width: w, height: h, perspective: 1400, opacity: p }}>
      <div style={{ width: "100%", height: "100%", transform: `rotateY(${ry}deg) rotateX(${8 + Math.cos(f / 50) * 4}deg)`, borderRadius: w * 0.05, background: "radial-gradient(120% 140% at 20% 10%, #3a3f4c, #121419 55%, #050608)", boxShadow: "0 40px 90px #000c, inset 0 1px 0 #ffffff30", position: "relative", overflow: "hidden", fontFamily: FONT, color: "#fff" }}>
        <div style={{ position: "absolute", inset: 0, background: `linear-gradient(115deg, transparent ${30 + ((f * 0.8) % 80)}%, #ffffff22 ${38 + ((f * 0.8) % 80)}%, transparent ${46 + ((f * 0.8) % 80)}%)` }} />
        <div style={{ position: "absolute", left: w * 0.07, top: w * 0.06, fontWeight: 700, fontSize: w * 0.06 }}>WalletCard</div>
        <div style={{ position: "absolute", right: w * 0.07, top: w * 0.07, fontFamily: MONO, fontSize: w * 0.026, color: "#aab" }}>{sample ? "SAMPLE CARD" : "TESTNET"}</div>
        <div style={{ position: "absolute", left: w * 0.07, top: h * 0.36, width: w * 0.12, height: w * 0.09, borderRadius: 8, background: "linear-gradient(135deg,#f6d98b,#b8892f)" }} />
        <div style={{ position: "absolute", left: w * 0.07, top: h * 0.58, fontFamily: MONO, fontSize: w * 0.055, letterSpacing: 2 }}>9402 1185 7730 4219</div>
        <div style={{ position: "absolute", left: w * 0.07, bottom: h * 0.08, fontFamily: MONO, fontSize: w * 0.03, color: "#ccd" }}>ARUN KUMAR · 12/29</div>
        <div style={{ position: "absolute", right: w * 0.07, bottom: h * 0.08, fontFamily: MONO, fontSize: w * 0.03, color: "#ccd" }}>LIMIT {limit}</div>
      </div>
    </div>
  );
};

/** Subtitles: narration split by sentence, timed by length. */
export const Subtitles: React.FC<{ text: string; frames: number; lead?: number }> = ({ text, frames, lead = 6 }) => {
  const f = useCurrentFrame();
  const parts = text.match(/[^.!?]+[.!?]+/g) || [text];
  const total = parts.reduce((a, s) => a + s.length, 0);
  const usable = frames - lead - 20;
  let t = lead, cur = parts[0];
  for (const s of parts) { const d = (s.length / total) * usable; if (f >= t) cur = s; t += d; }
  return (
    <div style={{ position: "absolute", bottom: 46, left: 200, right: 200, textAlign: "center" }}>
      <span style={{ fontFamily: FONT, fontSize: 34, lineHeight: 1.35, color: "#fff", background: "#000000b0", padding: "8px 18px", borderRadius: 10, boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }}>{cur.trim()}</span>
    </div>
  );
};

export const Logo: React.FC<{ x: number; y: number; size?: number; at?: number }> = ({ x, y, size = 160, at = 0 }) => {
  const p = useIn(at, 12);
  return <Img src={staticFile("logo.png")} style={{ position: "absolute", left: x - size / 2, top: y - size / 2, width: size, height: size, opacity: p, transform: `scale(${0.6 + 0.4 * p}) rotate(${(1 - p) * -20}deg)`, filter: "drop-shadow(0 0 40px #3d8bff66)" }} />;
};

export const Tag: React.FC<{ text: string; color?: string; style?: React.CSSProperties }> = ({ text, color = "#9fb3d9", style }) => (
  <div style={{ position: "absolute", fontFamily: MONO, fontSize: 18, letterSpacing: 2, color, border: `1px solid ${color}66`, borderRadius: 999, padding: "6px 14px", background: "#0008", ...style }}>{text}</div>
);
