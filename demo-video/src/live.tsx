import React from "react";
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import steps from "./steps.json";
import live from "./live.json";
import timingLive from "./timing-live.json";
import { Background, Glass, Headline, Label, Subtitles, Tag, clamp, sp, GREEN, FONT, MONO } from "./ui";

const FPS = 30;
const show = (t: string) => t.replace(/U S D T/g, "USDT");

/** Live recording cut into steps; each step is sped up (or slowed slightly) to fit its narration. */
export const liveSegments = (() => {
  const st = steps as { t: number; label: string }[];
  const segs: { from: number; frames: number; srcStart: number; rate: number; caption: string; text: string; voice: number }[] = [];
  let from = 0;
  for (let i = 0; i < st.length - 1; i++) {
    const j = (live as { match: string }[]).findIndex((l) => st[i].label.startsWith(l.match) || st[i].label.includes(l.match));
    if (j < 0) continue;
    const raw = st[i + 1].t - st[i].t;
    const want = (timingLive as number[])[j] + 0.9;
    const rate = Math.min(12, Math.max(0.8, raw / want));
    const frames = Math.round((raw / rate) * FPS);
    segs.push({ from, frames, srcStart: Math.round(st[i].t * FPS), rate, caption: (live as any)[j].caption, text: (live as any)[j].text, voice: j });
    from += frames;
  }
  return segs;
})();
export const liveFrames = liveSegments.reduce((a, s) => a + s.frames, 0);

export const Live: React.FC<{ frames: number }> = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {liveSegments.map((s, i) => (
        <Sequence key={i} from={s.from} durationInFrames={s.frames}>
          <OffthreadVideo src={staticFile("live.mp4")} startFrom={s.srcStart} playbackRate={s.rate} muted style={{ width: "100%", height: "100%" }} />
          <Sequence from={4}><Audio src={staticFile(`voice/live-${s.voice}.wav`)} /></Sequence>
          <div style={{ position: "absolute", left: 28, top: 96, width: 280, display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
            <div style={{ fontFamily: MONO, fontSize: 16, letterSpacing: 2, color: "#03140c", background: GREEN, borderRadius: 999, padding: "6px 14px", fontWeight: 700 }}>LIVE · CELO SEPOLIA</div>
            <div style={{ fontFamily: FONT, fontSize: 28, lineHeight: 1.2, fontWeight: 700, color: "#fff", background: "#0b1220e6", border: "1px solid #3d8bff66", borderRadius: 12, padding: "10px 14px" }}>{s.caption}</div>
            {s.rate > 1.3 ? <div style={{ fontFamily: MONO, fontSize: 15, color: "#9fb3d9", background: "#000000b0", borderRadius: 8, padding: "4px 10px" }}>played at {s.rate.toFixed(1)}x</div> : null}
          </div>
          <Subtitles text={show(s.text)} frames={s.frames} lead={4} />
        </Sequence>
      ))}
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", opacity: interpolate(f, [0, 15], [1, 0], clamp), background: "#050914" }} />
    </AbsoluteFill>
  );
};

/** Real Telegram and email alerts (the builder's email address is covered). */
export const Alerts: React.FC<{ frames: number }> = () => {
  const f = useCurrentFrame();
  const mails: [string, number, number, number, number, number, number, number][] = [
    // file, width, height, cover x, cover y, cover w, cover h, crop top (original pixels)
    ["mail-new.png", 646, 280, 70, 132, 250, 24, 76],
    ["mail-meeting.png", 669, 238, 68, 118, 255, 24, 58],
    ["mail-approve.png", 603, 250, 74, 124, 248, 24, 66],
  ];
  const W = 840;
  const tops = mails.reduce<number[]>((a, m, i) => [...a, i ? a[i - 1] + (mails[i - 1][2] - mails[i - 1][7]) * (W / mails[i - 1][1]) + 18 : 175], []);
  return (
    <AbsoluteFill>
      <Background tint="#2aa3ff" />
      <div style={{ position: "absolute", left: 140, top: 175, width: 560, opacity: sp(f, 5), transform: `translateY(${(1 - sp(f, 5)) * 40}px)` }}>
        <Label style={{ marginBottom: 12, color: "#9fd0ff" }}>Telegram · walletcard.bot</Label>
        <Img src={staticFile("proof/telegram.png")} style={{ width: 560, borderRadius: 18, boxShadow: "0 40px 90px #000c", border: "2px solid #ffffff22" }} />
      </div>
      {mails.map(([src, w, h, cx, cy, cw, ch, crop], i) => {
        const p = sp(f, 40 + i * 45);
        const s = W / w;
        return (
          <div key={src} style={{ position: "absolute", left: 860, top: tops[i], width: W, opacity: p, transform: `translateX(${(1 - p) * 80}px)` }}>
            {i === 0 ? <Label style={{ position: "absolute", top: -34, color: "#9fd0ff" }}>Email · Gmail</Label> : null}
            <div style={{ position: "relative", width: W, height: (h - crop) * s, overflow: "hidden", borderRadius: 16, boxShadow: "0 30px 70px #000b", border: "2px solid #ffffff22", background: "#fff" }}>
              <Img src={staticFile("proof/" + src)} style={{ width: W, position: "absolute", top: -crop * s }} />
              <div style={{ position: "absolute", left: cx * s, top: (cy - crop) * s, width: cw * s, height: ch * s, background: "#e8eaed", borderRadius: 6, display: "grid", placeItems: "center", fontFamily: FONT, fontSize: 17, color: "#5f6368" }}>WalletCard alerts</div>
            </div>
          </div>
        );
      })}
      <Headline text="Real alerts: Telegram and email" y={60} size={52} />
    </AbsoluteFill>
  );
};

/** Real Blockscout pages for the key transactions. */
export const Explorer: React.FC<{ frames: number }> = ({ frames }) => {
  const f = useCurrentFrame();
  // [file, label, dy]: dy = 48 when Blockscout shows a sponsored line above the title
  const items: [string, string, number][] = [
    ["livepay.png", "Live payment from this demo: the pool paid the shop 1 USDT", 0],
    ["fee.png", "The 2% platform fee, paid on-chain", 0],
    ["x402.png", "x402: a Self-verified agent paid 0.01 USDC for card status", 48],
    ["revoke.png", "Altana: the repayment session revoked in one transaction", 48],
    ["release.png", "Business loan: the locked loan released by the lender only", 48],
  ];
  const per = frames / items.length;
  const i = Math.min(items.length - 1, Math.floor(f / per));
  const lf = f - i * per;
  const p = sp(f, i * per, 20);
  const z = interpolate(lf, [0, per], [1.0, 1.12], clamp);
  return (
    <AbsoluteFill>
      <Background />
      <div style={{ position: "absolute", left: 160, top: 170, width: 1600, height: 760, borderRadius: 20, overflow: "hidden", border: "2px solid #ffffff2a", boxShadow: "0 50px 120px #000c", opacity: p, transform: `perspective(1600px) rotateX(${(1 - p) * 8}deg)` }}>
        <div style={{ position: "absolute", left: -200, top: -60 - items[i][2] * 0.95, width: 1920, height: 1080, transform: `scale(${0.95 * z})`, transformOrigin: "30% 35%" }}>
          <Img src={staticFile("explorer/" + items[i][0])} style={{ width: 1920, height: 1080 }} />
          {/* cover Blockscout's third-party ads */}
          {items[i][2] ? <div style={{ position: "absolute", left: 260, top: 112, width: 1660, height: 46, background: "#fff" }} /> : null}
          <div style={{ position: "absolute", left: 260, top: 536 + items[i][2], width: 1660, height: 112, background: "#fff" }} />
        </div>
      </div>
      <Tag text={`${i + 1} / ${items.length} · celo-sepolia.blockscout.com`} color="#9fb3d9" style={{ left: 160, top: 950 }} />
      <div style={{ position: "absolute", left: 160, right: 160, top: 100, fontFamily: FONT, fontSize: 40, fontWeight: 700, color: "#fff", opacity: p }}>{items[i][1]}</div>
      <Label style={{ position: "absolute", left: 160, top: 60, color: GREEN }}>Proof in the block explorer</Label>
    </AbsoluteFill>
  );
};
