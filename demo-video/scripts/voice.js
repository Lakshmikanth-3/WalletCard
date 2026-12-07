// Makes one narration WAV per scene and per live-demo step with the Windows built-in voice (offline).
// Writes public/voice/*.wav, src/timing.json (scenes) and src/timing-live.json (live steps), in seconds.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const scenes = require("../src/script.json").filter((s) => s.text);
const live = require("../src/live.json");
const outDir = path.join(root, "public", "voice");
fs.mkdirSync(outDir, { recursive: true });

const wavSeconds = (file) => {
  const b = fs.readFileSync(file);
  const byteRate = b.readUInt32LE(28);
  let i = 12;
  while (i < b.length) { const id = b.toString("ascii", i, i + 4), size = b.readUInt32LE(i + 4); if (id === "data") return size / byteRate; i += 8 + size; }
  return 0;
};
const say = (name, text) => {
  const file = path.join(outDir, name + ".wav"), txt = path.join(outDir, name + ".txt");
  fs.writeFileSync(txt, text);
  const q = (p) => p.replace(/'/g, "''");
  execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Speech; $v = New-Object System.Speech.Synthesis.SpeechSynthesizer; $v.SelectVoice('Microsoft Zira Desktop'); $v.Rate = 1; $v.SetOutputToWaveFile('${q(file)}'); $v.Speak([IO.File]::ReadAllText('${q(txt)}')); $v.Dispose()`]);
  return Math.round(wavSeconds(file) * 100) / 100;
};

const timing = {};
for (const s of scenes) { timing[s.id] = say(s.id, s.text); console.log(s.id, timing[s.id] + "s"); }
fs.writeFileSync(path.join(root, "src", "timing.json"), JSON.stringify(timing, null, 2));

const tl = live.map((l, i) => { const sec = say("live-" + i, l.text); console.log("live-" + i, sec + "s"); return sec; });
fs.writeFileSync(path.join(root, "src", "timing-live.json"), JSON.stringify(tl, null, 2));
