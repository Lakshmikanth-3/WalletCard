// Upload the settings in .env.vercel to the linked Vercel project (production). Values are never printed.
const fs = require("fs");
const { spawnSync } = require("child_process");
const dotenv = require("dotenv");

const vars = dotenv.parse(fs.readFileSync(".env.vercel"));
let ok = 0;
const failed = [];
for (const [name, value] of Object.entries(vars)) {
  if (!/^[A-Z0-9_]+$/.test(name)) continue;
  const r = spawnSync(`vercel env add ${name} production --force`, { shell: true, input: value, encoding: "utf8", timeout: 60000 });
  if (r.status === 0) ok++;
  else failed.push(name + ": " + String(r.stderr || r.stdout).replace(value, "<value>").split("\n").filter((l) => /error/i.test(l))[0]);
}
console.log("added", ok, "of", Object.keys(vars).length);
if (failed.length) console.log(failed.join("\n"));
