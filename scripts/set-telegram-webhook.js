// After deploying: point the Telegram bot at the site.  node scripts/set-telegram-webhook.js https://your-app.vercel.app
const fs = require("fs");
const dotenv = require("dotenv");
dotenv.config();
const v = dotenv.parse(fs.readFileSync(".env.vercel"));
const base = (process.argv[2] || "").replace(/\/$/, "");
if (!/^https:\/\//.test(base)) throw new Error("give the https address of the deployed app");
fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ url: base + "/internal/telegram", secret_token: v.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ["message"] }),
}).then(async (r) => console.log(await r.json()));
