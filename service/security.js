// Security agent (PRD §9.5): real-time rules on every purchase attempt.
// Pure function: evaluate() returns what to do; checkout.js carries it out (freeze, alert, reissue).
const MIN = 60;

// action: "block" = refuse this purchase only; "freeze" = refuse and freeze the card (needs "Was this you?").
const RULES = {
  velocity: { action: "freeze", text: "3 purchase attempts within 5 minutes" },
  wrong_cvv: { action: "freeze", text: "Repeated wrong CVV/expiry entries" },
  unusual_amount: { action: "block", text: "Amount is more than 3x your usual purchase" },
  new_merchant_large: { action: "block", text: "New merchant and amount above half of your limit" },
  overdue: { action: "block", text: "A payment is overdue" },
  over_purchase_cap: { action: "block", text: "Above your per-purchase cap" },
  over_daily_cap: { action: "block", text: "Above your daily cap" },
  night_lock: { action: "block", text: "Card is locked at this hour" },
  blocked_merchant: { action: "block", text: "Merchant is on your blocked list" },
};

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * ctx: {
 *   amount (USDT number), merchant, now (sec),
 *   limit (USDT number), overdue (bool),
 *   attempts: [{ at, merchant, amount, outcome }]   // previous attempts on this card (any outcome)
 *   purchases: [{ at, merchant, amount }]           // approved purchases only
 *   trustedMerchants: [string]                      // merchants the user confirmed ("yes, me")
 *   rules: { perPurchaseCap, dailyCap, nightLock: {fromHour,toHour}, blockedMerchants:[] }   // user rules (F28)
 * }
 */
function evaluate(ctx) {
  const hits = [];
  const { amount, merchant, now, limit, overdue = false, attempts = [], purchases = [], trustedMerchants = [], rules = {} } = ctx;
  const m = merchant.toLowerCase();

  // 3rd attempt (counting this one) inside 5 minutes.
  const recent = attempts.filter((a) => now - a.at <= 5 * MIN);
  if (recent.length + 1 >= 3) hits.push("velocity");

  if (attempts.filter((a) => a.outcome === "wrong_cvv" && now - a.at <= 30 * MIN).length >= 3) hits.push("wrong_cvv");

  const prior = purchases.map((p) => p.amount);
  if (prior.length >= 2 && amount > 3 * median(prior)) hits.push("unusual_amount");

  const known = new Set([...purchases.map((p) => p.merchant.toLowerCase()), ...trustedMerchants.map((x) => x.toLowerCase())]);
  if (!known.has(m) && amount > 0.5 * limit) hits.push("new_merchant_large");

  if (overdue) hits.push("overdue");

  if (rules.perPurchaseCap != null && amount > rules.perPurchaseCap) hits.push("over_purchase_cap");
  if (rules.dailyCap != null) {
    const today = purchases.filter((p) => now - p.at < 86400).reduce((s, p) => s + p.amount, 0);
    if (today + amount > rules.dailyCap) hits.push("over_daily_cap");
  }
  if (rules.nightLock) {
    const h = new Date(now * 1000).getUTCHours();
    const { fromHour, toHour } = rules.nightLock;
    const inside = fromHour <= toHour ? h >= fromHour && h < toHour : h >= fromHour || h < toHour;
    if (inside) hits.push("night_lock");
  }
  if ((rules.blockedMerchants || []).map((x) => x.toLowerCase()).includes(m)) hits.push("blocked_merchant");

  if (!hits.length) return { decision: "allow", hits: [], freeze: false };
  const freeze = hits.some((h) => RULES[h].action === "freeze");
  return { decision: "block", hits, freeze, reasons: hits.map((h) => RULES[h].text) };
}

module.exports = { evaluate, RULES, median };
