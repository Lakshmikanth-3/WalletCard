// Send one test fraud alert by email using the SMTP settings in .env. Passwords are never printed.
require("dns").setDefaultResultOrder("ipv4first");
require("dotenv").config();
const nodemailer = require("nodemailer");
const { createNotifier } = require("../service/notifier");
const { memoryStore } = require("../service/store");

const e = process.env;
(async () => {
  const missing = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "ALERT_EMAIL"].filter((k) => !(e[k] || "").trim());
  if (missing.length) return console.log("missing in .env (did you press Ctrl+S?):", missing.join(", "));
  const pass = /gmail/i.test(e.SMTP_HOST) ? e.SMTP_PASS.replace(/\s+/g, "") : e.SMTP_PASS; // Google shows app passwords with spaces
  const transport = nodemailer.createTransport({ host: e.SMTP_HOST.trim(), port: Number(e.SMTP_PORT || 587), secure: e.SMTP_SECURE === "true", auth: { user: e.SMTP_USER.trim(), pass } });
  const notifier = createNotifier({ store: memoryStore(), email: { transport, from: (e.SMTP_FROM || e.SMTP_USER).trim() }, fallback: { email: e.ALERT_EMAIL.trim() } });
  const r = await notifier.notify({ id: 0, cardId: 1, action: "freeze", amount: 15, merchant: "TEST-MERCHANT (this is a test)", reasons: ["TEST ALERT: 3 purchase attempts within 5 minutes"] });
  console.log("test email:", JSON.stringify(r.map((x) => ({ channel: x.channel, ok: x.ok, error: x.error && x.error.slice(0, 220) }))));
})().catch((x) => console.log("ERR", String(x.message).slice(0, 220)));
