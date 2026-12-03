// Find the owner's chat from their /start, save ALERT_TELEGRAM_CHAT_ID, and send one test alert.
// Usage: node scripts/telegram-setup.js <telegram_username>. The token is never printed.
require("dns").setDefaultResultOrder("ipv4first");
const fs = require("fs");
let env = fs.readFileSync(".env", "utf8");
// Normalise the setting's name if it was typed in a different case.
env = env.replace(/^[ \t]*telegram_bot_token[ \t]*=/im, "TELEGRAM_BOT_TOKEN=");
fs.writeFileSync(".env", env);
require("dotenv").config();
const { createNotifier } = require("../service/notifier");
const { memoryStore } = require("../service/store");
const { retryNetwork } = require("../service/retry");

const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
const wanted = (process.argv[2] || "").replace(/^@/, "").toLowerCase();

(async () => {
  if (!/^\d{6,}:[\w-]{30,}$/.test(token)) {
    console.log(token ? "TELEGRAM_BOT_TOKEN is set but does not look like a bot token." : "TELEGRAM_BOT_TOKEN is empty in .env (did you press Ctrl+S?)");
    process.exit(1);
  }
  const api = (method) => retryNetwork(async () => (await fetch(`https://api.telegram.org/bot${token}/${method}`)).json(), { deadline: Date.now() + 40000, delayMs: 3000 });
  const me = await api("getMe");
  if (!me.ok) return console.log("Telegram rejected the token:", me.description);
  console.log("bot: @" + me.result.username);
  const upd = await api("getUpdates");
  const chats = (upd.result || []).map((u) => u.message).filter((m) => m && m.chat.type === "private");
  const mine = chats.reverse().find((m) => (m.from.username || "").toLowerCase() === wanted);
  if (!mine) return console.log(`No private message from @${wanted} found (${chats.length} private message(s) seen). Open the bot, press Start or send "hi", then run this again.`);
  env = fs.readFileSync(".env", "utf8");
  const line = "ALERT_TELEGRAM_CHAT_ID=" + mine.chat.id;
  env = /^ALERT_TELEGRAM_CHAT_ID=.*$/m.test(env) ? env.replace(/^ALERT_TELEGRAM_CHAT_ID=[^\r\n]*/m, line) : env.trimEnd() + "\n" + line + "\n";
  fs.writeFileSync(".env", env);
  console.log("chat found for @" + wanted + " and saved to .env");
  const notifier = createNotifier({ store: memoryStore(), telegram: { token }, fallback: { telegramChatId: String(mine.chat.id) }, appUrl: "" });
  const sent = await notifier.notify({ id: 0, cardId: 1, action: "freeze", amount: 15, merchant: "TEST-MERCHANT (this is a test)", reasons: ["TEST ALERT: 3 purchase attempts within 5 minutes"] });
  console.log("test alert:", JSON.stringify(sent));
})().catch((e) => console.log("ERR", String(e.message).replace(token, "<token>").slice(0, 200)));
