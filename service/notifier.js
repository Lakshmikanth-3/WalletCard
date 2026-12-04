// Alerts (PRD F27): fraud alerts go out by Telegram AND email. One channel failing never blocks the
// other, and never breaks checkout. Messages are plain text and carry no card number or CVV.
//
// Contacts are per card (db.contacts[cardId] = { email, telegramChatId }). Optional fallbacks
// (the operator's own chat/email) receive a copy, handy for the demo.
const crypto = require("crypto");

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const LINK_TTL_SEC = 15 * 60;

function describe(alert, appUrl) {
  const head = alert.action === "freeze" ? "Your WalletCard was FROZEN" : "A WalletCard purchase was BLOCKED";
  return [
    `${head}.`,
    `Amount: ${alert.amount} USDT`,
    `Merchant: ${alert.merchant}`,
    `Why: ${(alert.reasons || []).join("; ")}`,
    "",
    "Was this you? Open the app and answer Yes or No." + (appUrl ? `\n${appUrl}` : ""),
    "If it was not you, answer No: your card number is replaced and the old one stops working.",
  ].join("\n");
}

/**
 * telegram: { token, fetch? }       email: { transport (nodemailer-like), from }
 * fallback: { email?, telegramChatId? }
 */
function createNotifier({ store, clock = () => Math.floor(Date.now() / 1000), telegram, email, fallback = {}, appUrl = "", fetchImpl = globalThis.fetch, log = () => {} }) {
  const load = () => {
    const db = store.load();
    db.contacts = db.contacts || {};
    db.telegramLinks = db.telegramLinks || {};
    return db;
  };

  async function sendTelegram(chatId, text) {
    const r = await fetchImpl(`https://api.telegram.org/bot${telegram.token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }), // no parse_mode: plain text only
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) throw new Error(`telegram ${r.status}: ${j.description || "failed"}`);
  }

  async function sendEmail(to, subject, text) {
    await email.transport.sendMail({ from: email.from, to, subject, text });
  }

  /** Send an alert on every configured channel. Resolves with what happened; never throws. */
  async function notify(alert) {
    const c = load().contacts[alert.cardId] || {};
    const text = describe(alert, appUrl);
    const subject = alert.action === "freeze" ? "WalletCard frozen: was this you?" : "WalletCard purchase blocked: was this you?";
    const jobs = [];
    const chats = [...new Set([c.telegramChatId, fallback.telegramChatId].filter(Boolean).map(String))];
    const mails = [...new Set([c.email, fallback.email].filter(Boolean))];
    if (telegram) for (const id of chats) jobs.push({ channel: "telegram", to: id, run: () => sendTelegram(id, text) });
    if (email) for (const to of mails) jobs.push({ channel: "email", to, run: () => sendEmail(to, subject, text) });
    const settled = await Promise.allSettled(jobs.map((j) => j.run()));
    return settled.map((s, i) => {
      const r = { channel: jobs[i].channel, ok: s.status === "fulfilled" };
      if (!r.ok) {
        r.error = String(s.reason && s.reason.message || s.reason);
        log(`alert ${alert.id}: ${r.channel} failed: ${r.error}`);
      }
      return r;
    });
  }

  /** Plain message to given addresses/chats (lender or borrower notices). Never throws. */
  async function send({ emails = [], chats = [], subject, text }) {
    const jobs = [];
    if (telegram) for (const id of [...new Set(chats.filter(Boolean).map(String))]) jobs.push(() => sendTelegram(id, text));
    if (email) for (const to of [...new Set(emails.filter(Boolean))]) jobs.push(() => sendEmail(to, subject, text));
    const settled = await Promise.allSettled(jobs.map((j) => j()));
    settled.forEach((s) => s.status === "rejected" && log("notice failed: " + (s.reason && s.reason.message)));
    return settled.map((s) => s.status === "fulfilled");
  }

  function setEmail(cardId, address) {
    if (!EMAIL_RE.test(address || "") || address.length > 254) throw new Error("bad email");
    const db = load();
    db.contacts[cardId] = { ...db.contacts[cardId], email: address };
    store.save(db);
  }

  /** One-time code the user sends to the bot ("/start <code>") to link their chat. */
  function createTelegramLink(cardId, botUsername) {
    const db = load();
    for (const [k, v] of Object.entries(db.telegramLinks)) if (v.exp < clock()) delete db.telegramLinks[k];
    const code = crypto.randomBytes(9).toString("base64url");
    db.telegramLinks[code] = { cardId, exp: clock() + LINK_TTL_SEC };
    store.save(db);
    return { code, url: botUsername ? `https://t.me/${botUsername}?start=${code}` : null, expiresInSec: LINK_TTL_SEC };
  }

  /** Process Telegram updates (long-poll). Returns the next offset. */
  async function handleUpdates(updates) {
    let next = 0;
    for (const u of updates) {
      next = Math.max(next, u.update_id + 1);
      const m = u.message;
      const match = m && m.chat && m.chat.type === "private" && /^\/start\s+([\w-]{8,32})$/.exec(m.text || "");
      if (!match) continue;
      const db = load();
      const link = db.telegramLinks[match[1]];
      if (!link || link.exp < clock()) {
        await sendTelegram(m.chat.id, "That link expired. Create a new one in the WalletCard app.").catch(() => {});
        continue;
      }
      delete db.telegramLinks[match[1]]; // single use
      db.contacts[link.cardId] = { ...db.contacts[link.cardId], telegramChatId: String(m.chat.id) };
      store.save(db);
      await sendTelegram(m.chat.id, `WalletCard ${link.cardId} is linked. You will get fraud alerts here.`).catch(() => {});
    }
    return next;
  }

  async function poll(offset) {
    const r = await fetchImpl(`https://api.telegram.org/bot${telegram.token}/getUpdates?timeout=25&offset=${offset}`);
    const j = await r.json();
    if (!j.ok) throw new Error("telegram getUpdates failed");
    return (await handleUpdates(j.result)) || offset;
  }

  async function botUsername() {
    const j = await (await fetchImpl(`https://api.telegram.org/bot${telegram.token}/getMe`)).json();
    return j.ok ? j.result.username : null;
  }

  return { notify, send, setEmail, createTelegramLink, handleUpdates, poll, botUsername, describe: (a) => describe(a, appUrl), channels: { telegram: !!telegram, email: !!email } };
}

module.exports = { createNotifier, EMAIL_RE };
