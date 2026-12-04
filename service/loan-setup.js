// Builds the loans service for a server: where lender and borrower notices go.
const { createLoans } = require("./loans");

function makeLoans({ desk, store, checkSelf, notifier, env = process.env, clock, graceSec }) {
  if (!desk) return null;
  const lenderEmails = [env.LENDER_EMAIL || env.ALERT_EMAIL].filter(Boolean);
  const lenderChats = [env.LENDER_TELEGRAM_CHAT_ID || env.ALERT_TELEGRAM_CHAT_ID].filter(Boolean);
  const notifyParty = (m) =>
    notifier
      ? notifier.send(m.to === "lender" ? { emails: lenderEmails, chats: lenderChats, subject: m.subject, text: m.text } : { emails: [m.email], subject: m.subject, text: m.text })
      : null;
  return createLoans({ desk, store, checkSelf, notifyParty, clock, graceSec });
}

module.exports = { makeLoans };
