// Writes .env.vercel (git-ignored): ONLY what the public testnet app needs, to paste into Vercel's
// "Environment Variables" box. Never includes the deployer key or any cardholder/agent keys.
const fs = require("fs");
const crypto = require("crypto");
require("dotenv").config();
const e = process.env;
const take = ["SERVICE_KEY", "VAULT_KEY", "X402_API_KEY", "SELLER_PAY_TO", "TELEGRAM_BOT_TOKEN", "ALERT_TELEGRAM_CHAT_ID", "ALERT_EMAIL", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "CARDPOOL_ADDRESS", "TOKEN_ADDRESS"];
const fixed = { NETWORK: "celoSepolia", SELF_MODE: "registry", SELF_REGISTRY: "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379", SELF_SYBIL_LIMIT: "3", UNDERWRITE_DEMO: "1", PUBLIC: "1" };
const old = fs.existsSync(".env.vercel") ? require("dotenv").parse(fs.readFileSync(".env.vercel")) : {};
fixed.CRON_SECRET = old.CRON_SECRET || crypto.randomBytes(24).toString("hex");
fixed.TELEGRAM_WEBHOOK_SECRET = old.TELEGRAM_WEBHOOK_SECRET || crypto.randomBytes(24).toString("hex");
const lines = Object.entries(fixed).map(([k, v]) => `${k}=${v}`);
const missing = [];
for (const k of take) {
  const v = (e[k] || "").trim();
  if (v) lines.push(`${k}=${v}`);
  else missing.push(k);
}
fs.writeFileSync(".env.vercel", lines.join("\n") + "\n");
console.log("wrote .env.vercel with", lines.length, "settings.", missing.length ? "Still empty: " + missing.join(", ") : "Nothing missing.");
