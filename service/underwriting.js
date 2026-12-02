// Underwriting agent (PRD §9.2): wallet history -> score 300-900 and limit.
// Rules are transparent; the top factors are explained to the user.
//
// History shape (amounts are bigint base units, 6 decimals; ts in seconds):
//   { incoming: [{ amount, ts, from }], outgoing: [{ amount, ts, to }],
//     balances: [{ ts, balance }]   // sampled balance points
//     firstSeen: ts }
const DAY = 86400;
const MONTH = 30 * DAY;
const WINDOW_MONTHS = 6;
const INCOME_THRESHOLD = 20_000000n; // an inflow >= 20 USDT counts toward a "regular income" month
const ROUND_TRIP_WINDOW = 7 * DAY;

const WEIGHTS = { income: 0.3, balance: 0.2, age: 0.1, netflow: 0.15, repayment: 0.25 };
const TIERS = [
  { min: 800, limit: 100 },
  { min: 700, limit: 50 },
  { min: 600, limit: 20 },
  { min: 500, limit: 5 },
  { min: 0, limit: 0 },
];
const num = (v) => Number(v) / 1e6;

/** Drop self-transfers, pool/service flows and round-trips (anti-gaming, F9). */
function cleanHistory(history, { ownWallets = [], exclude = [] } = {}) {
  const skip = new Set([...ownWallets, ...exclude].map((a) => a.toLowerCase()));
  const incoming = history.incoming.filter((t) => !skip.has(t.from.toLowerCase()));
  const outgoing = history.outgoing.filter((t) => !skip.has(t.to.toLowerCase()));
  // Round trip: money received from X and sent back to X within a week for a similar amount.
  const roundTrip = new Set();
  for (const i of incoming) {
    for (const o of outgoing) {
      if (o.to.toLowerCase() !== i.from.toLowerCase()) continue;
      const near = Math.abs(o.ts - i.ts) <= ROUND_TRIP_WINDOW;
      const similar = Math.abs(num(o.amount) - num(i.amount)) <= 0.05 * num(i.amount);
      if (near && similar) {
        roundTrip.add(i);
        roundTrip.add(o);
      }
    }
  }
  return {
    ...history,
    incoming: incoming.filter((t) => !roundTrip.has(t)),
    outgoing: outgoing.filter((t) => !roundTrip.has(t)),
    removed: history.incoming.length + history.outgoing.length - incoming.length - outgoing.length + roundTrip.size,
  };
}

function scoreWallet({ history, now, repayment = { onTime: 0, late: 0, missed: 0 }, ownWallets = [], exclude = [], poolAvailable = Infinity }) {
  const h = cleanHistory(history, { ownWallets, exclude });
  const since = now - WINDOW_MONTHS * MONTH;
  const inc = h.incoming.filter((t) => t.ts >= since);
  const out = h.outgoing.filter((t) => t.ts >= since);

  // Months observed (at least 1, at most 6): from first activity.
  const ageDays = h.firstSeen ? Math.max(0, (now - h.firstSeen) / DAY) : 0;
  const monthsObserved = Math.min(WINDOW_MONTHS, Math.max(1, Math.ceil(ageDays / 30)));

  // 1. Regular income: months (of the last 6) with an inflow >= threshold.
  const incomeMonths = new Set(inc.filter((t) => t.amount >= INCOME_THRESHOLD).map((t) => Math.floor((now - t.ts) / MONTH)));
  const incomeScore = Math.min(incomeMonths.size, WINDOW_MONTHS) / WINDOW_MONTHS;

  const incomeTotal = inc.reduce((s, t) => s + num(t.amount), 0);
  const spendTotal = out.reduce((s, t) => s + num(t.amount), 0);
  const monthlyIncome = incomeTotal / monthsObserved;
  const monthlySpend = spendTotal / monthsObserved;

  // 2. Average balance vs monthly spending.
  const bal = (h.balances || []).filter((b) => b.ts >= now - 3 * MONTH);
  const avgBalance = bal.length ? bal.reduce((s, b) => s + num(b.balance), 0) / bal.length : 0;
  const balanceScore = Math.min(avgBalance / Math.max(monthlySpend, 1), 2) / 2;

  // 3. Wallet age (full marks at 180 days).
  const ageScore = Math.min(ageDays / 180, 1);

  // 4. Net flow.
  const netScore = incomeTotal > 0 ? Math.max(0, Math.min((incomeTotal - spendTotal) / incomeTotal, 1)) : 0;

  // 5. WalletCard repayment history (neutral 0.5 when new; missed counts double).
  const { onTime, late, missed } = repayment;
  const denom = onTime + late + 2 * missed;
  const repayScore = denom === 0 ? 0.5 : onTime / denom;

  const parts = {
    income: incomeScore * WEIGHTS.income,
    balance: balanceScore * WEIGHTS.balance,
    age: ageScore * WEIGHTS.age,
    netflow: netScore * WEIGHTS.netflow,
    repayment: repayScore * WEIGHTS.repayment,
  };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  const score = Math.round(300 + 600 * total);

  const tier = TIERS.find((t) => score >= t.min).limit;
  const incomeCap = Math.floor(0.3 * monthlyIncome);
  const limit = Math.max(0, Math.min(tier, incomeCap, Math.floor(poolAvailable)));

  const labels = {
    income: `Income arrived in ${incomeMonths.size} of the last ${WINDOW_MONTHS} months`,
    balance: `Average balance ${avgBalance.toFixed(0)} USDT vs ${monthlySpend.toFixed(0)} USDT monthly spending`,
    age: `Wallet active for ${Math.round(ageDays)} days`,
    netflow: `Net flow ${(incomeTotal - spendTotal).toFixed(0)} USDT over ${monthsObserved} month(s)`,
    repayment: denom === 0 ? "No WalletCard repayment history yet (neutral)" : `${onTime} on-time, ${late} late, ${missed} missed repayments`,
  };
  const factors = Object.keys(parts)
    .map((k) => ({ factor: k, points: Math.round(parts[k] * 600), max: Math.round(WEIGHTS[k] * 600), text: labels[k] }))
    .sort((a, b) => b.points - a.points);

  return { score, limit, tierLimit: tier, incomeCap, monthlyIncome, factors, topFactors: factors.slice(0, 3), ignoredTransfers: h.removed };
}

// ---- Reading real history from Celo (stablecoin Transfer logs) --------------------------------
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const pad = (a) => "0x" + a.toLowerCase().replace("0x", "").padStart(64, "0");

/**
 * Pull Transfer logs for the given wallets. `fromBlock` bounds the scan; chunking keeps within RPC limits.
 * Balance samples are replayed from transfers (balance at each transfer).
 */
async function fetchHistory({ provider, token, wallets, fromBlock, toBlock, chunk = 5000, blockTime = async (n) => (await provider.getBlock(n)).timestamp }) {
  const set = new Set(wallets.map((w) => w.toLowerCase()));
  const incoming = [], outgoing = [];
  const tsCache = new Map();
  const tsOf = async (n) => (tsCache.has(n) ? tsCache.get(n) : tsCache.set(n, await blockTime(n)).get(n));
  const end = toBlock ?? (await provider.getBlockNumber());
  for (const w of set) {
    for (let from = fromBlock; from <= end; from += chunk) {
      const to = Math.min(from + chunk - 1, end);
      for (const [dir, topics] of [["in", [TRANSFER, null, pad(w)]], ["out", [TRANSFER, pad(w)]]]) {
        const logs = await provider.getLogs({ address: token, fromBlock: from, toBlock: to, topics });
        for (const l of logs) {
          const f = "0x" + l.topics[1].slice(26), t = "0x" + l.topics[2].slice(26);
          const rec = { amount: BigInt(l.data), ts: await tsOf(l.blockNumber), from: f, to: t };
          (dir === "in" ? incoming : outgoing).push(rec);
        }
      }
    }
  }
  const all = [...incoming.map((t) => ({ ts: t.ts, d: t.amount })), ...outgoing.map((t) => ({ ts: t.ts, d: -t.amount }))].sort((a, b) => a.ts - b.ts);
  let run = 0n;
  const balances = all.map((e) => ({ ts: e.ts, balance: (run += e.d) < 0n ? 0n : run }));
  return { incoming, outgoing, balances, firstSeen: all.length ? all[0].ts : 0 };
}

module.exports = { scoreWallet, cleanHistory, fetchHistory, TIERS, WEIGHTS, MONTH, DAY };
