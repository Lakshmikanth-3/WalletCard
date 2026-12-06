// Pure instalment-plan math (amounts are bigint base units, 6 decimals).
const WEEK = 7 * 86400;
const MONTH = 30 * 86400;

const ALLOWED = { full: [1], weekly: [2, 4], monthly: [2, 3, 6], date: [1] };

/** The same day and time `n` calendar months later (UTC); a day the month lacks becomes its last day. */
function addMonths(sec, n) {
  const d = new Date(sec * 1000);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.getTime() / 1000;
}

/**
 * Turn the user's choice into due dates (PRD F18).
 * choice: { type: "full"|"weekly"|"monthly"|"date", parts?, date? (unix sec) }
 * opts.weekSec / opts.monthSec let demo mode compress time (F23).
 */
function dueDatesFor(choice, now, { weekSec = WEEK, monthSec = MONTH, maxDateSec = 180 * 86400 } = {}) {
  const { type, parts = 1, date } = choice || {};
  if (!ALLOWED[type]) throw new Error("plan type must be full, weekly, monthly or date");
  if (!ALLOWED[type].includes(parts)) throw new Error(`${type} plans allow ${ALLOWED[type].join(" or ")} part(s)`);
  if (type === "full") return [now + monthSec]; // statement date: pay in full one period later
  if (type === "date") {
    if (!Number.isInteger(date) || date <= now) throw new Error("chosen date must be in the future");
    if (date > now + maxDateSec) throw new Error("chosen date is too far away");
    return [date];
  }
  // Altana spend caps reset on the UTC calendar month, so real monthly dues must fall one per calendar
  // month (30-day steps can put two in one, and the second repayment would be refused).
  if (type === "monthly" && monthSec === MONTH) return Array.from({ length: parts }, (_, i) => addMonths(now, i + 1));
  const step = type === "weekly" ? weekSec : monthSec;
  return Array.from({ length: parts }, (_, i) => now + step * (i + 1));
}

/** Platform fee in base units: `bps` of the purchase (200 = 2%). Collected with the last instalment. */
function feeFor(amount, bps) {
  return bps > 0 ? (amount * BigInt(bps)) / 10000n : 0n;
}

// `owed` already includes `fee` (it is on-chain debt); the fee sits only in the last instalment.
function buildPlan({ cardId, owed, count, periodSec, now, repaid = 0n, dueDates, fee = 0n }) {
  const dates = dueDates || (count ? Array.from({ length: count }, (_, i) => now + periodSec * (i + 1)) : null);
  if (!dates) throw new Error("dueDates or count required");
  const n = dates.length;
  if (![1, 2, 3, 4, 6].includes(n)) throw new Error("count must be 1, 2, 3, 4 or 6");
  if (!dueDates && ![1, 2, 4].includes(n)) throw new Error("count must be 1, 2 or 4");
  if (owed <= 0n) throw new Error("nothing owed");
  if (fee < 0n || fee >= owed) throw new Error("bad fee");
  const per = (owed - fee) / BigInt(n);
  const last = owed - per * BigInt(n - 1); // remainder and the platform fee go to the last instalment
  const instalments = dates.map((dueAt, i) => ({
    n: i + 1,
    amount: (i === n - 1 ? last : per).toString(),
    cumulative: (i === n - 1 ? owed : per * BigInt(i + 1)).toString(),
    dueAt,
    status: "due",
  }));
  // `last` is the largest instalment, so it is the session spend cap.
  return { cardId: Number(cardId), startOwed: owed.toString(), startRepaid: repaid.toString(), instalments, status: "active", cap: last.toString(), lastDue: dates[n - 1], fee: fee.toString() };
}

module.exports = { buildPlan, dueDatesFor, feeFor, ALLOWED, WEEK, MONTH };
