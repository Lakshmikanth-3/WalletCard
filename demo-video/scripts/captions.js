// Writes out/walletcard-demo.srt, STORYBOARD.md and VOICEOVER.md from the same timing the video uses.
const fs = require("fs"), path = require("path");
const script = require("../src/script.json"), timing = require("../src/timing.json");
const steps = require("../src/steps.json"), live = require("../src/live.json"), timingLive = require("../src/timing-live.json");
const FPS = 30, PAD = 1.4, MIN = { reveal: 24, escrow: 16, alerts: 16, explorer: 20 };
const ts = (s) => { const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`; };
const show = (t) => t.replace(/U S D T/g, "USDT");

// Same cut as src/live.tsx: one segment per recorded step, sped up to fit its narration.
const liveSegs = [];
for (let i = 0; i < steps.length - 1; i++) {
  const j = live.findIndex((l) => steps[i].label.startsWith(l.match) || steps[i].label.includes(l.match));
  if (j < 0) continue;
  const raw = steps[i + 1].t - steps[i].t, rate = Math.min(12, Math.max(0.8, raw / (timingLive[j] + 0.9)));
  liveSegs.push({ dur: Math.round((raw / rate) * FPS) / FPS, caption: live[j].caption, text: show(live[j].text) });
}

let t = 0, n = 1, srt = "";
const cue = (start, dur, text, lead) => {
  const parts = text.match(/[^.!?]+[.!?]+/g) || [text];
  const total = parts.reduce((a, p) => a + p.length, 0), usable = dur - lead - 20 / FPS;
  let c = start + lead;
  for (const p of parts) { const d = (p.length / total) * usable; srt += `${n++}\n${ts(c)} --> ${ts(c + d)}\n${p.trim()}\n\n`; c += d; }
};
const visuals = {
  problem: "Bank building, a queue of people, forms piling up, a spinning clock, a phone showing 'Under review'. The forms fly away at the end.",
  intro: "A phone with wallet history rows. Data lines flow into the WalletCard logo. 'Built on Celo' tag.",
  alerts: "The real Telegram bot chat (new applications, loan locked) and three real Gmail alerts (new application, meeting, approval). The sender address is covered.",
  explorer: "Five real Celo Sepolia Blockscout pages, one after another: the live 1 USDT payment from this recording, the 2% fee, an x402 payment, the Altana session revoke, the lender's release. Third-party ads are covered.",
  escrow: "A 3D escrow vault with 30 USDT. Payment to an approved supplier goes through. Payment to an unknown address is blocked and the vault turns red: LOCKED. Lender alert, then released by the lender.",
  reveal: "Eight parts orbit the logo, each with one job. Two paths: personal credit and business funding. The real Proof on-chain page. Final logo, tagline, website, and the 'testnet, not a licensed bank' line.",
};
let sb = "# WalletCard demo video: storyboard\n\n| # | Time | Scene | On-screen text | Visuals |\n|---|---|---|---|---|\n";
let vo = "# WalletCard demo video: voiceover script\n\n";
let k = 1;
for (const s of script) {
  if (s.id === "live") {
    for (const seg of liveSegs) {
      cue(t, seg.dur, seg.text, 4 / FPS);
      sb += `| ${k++} | ${ts(t).slice(3, 8)}–${ts(t + seg.dur).slice(3, 8)} | Live: ${seg.caption} | ${seg.caption} | Screen recording of the real app on Celo Sepolia, with the cursor. |\n`;
      vo += `## ${k - 1}. Live: ${seg.caption}\n\n${seg.text}\n\n`;
      t += seg.dur;
    }
    continue;
  }
  const dur = Math.round(Math.max(timing[s.id] + PAD, MIN[s.id] || 0) * FPS) / FPS;
  cue(t, dur, s.text, 6 / FPS);
  sb += `| ${k++} | ${ts(t).slice(3, 8)}–${ts(t + dur).slice(3, 8)} | ${s.title} | ${s.captions.join(" / ")} | ${visuals[s.id]} |\n`;
  vo += `## ${k - 1}. ${s.title}\n\n${s.text}\n\n`;
  t += dur;
}
fs.mkdirSync(path.join(__dirname, "..", "out"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "..", "out", "walletcard-demo.srt"), srt);
sb += `\nTotal: about ${Math.round(t + 1)} seconds. Voiceover text: src/script.json and src/live.json (also in VOICEOVER.md).\n`;
fs.writeFileSync(path.join(__dirname, "..", "STORYBOARD.md"), sb);
fs.writeFileSync(path.join(__dirname, "..", "VOICEOVER.md"), vo);
console.log("srt, storyboard and voiceover written; total", Math.round(t), "s");
