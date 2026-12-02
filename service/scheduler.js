// Checks instalment plans against the chain on every tick:
//  - repaid by due date (+grace) -> on time, score up, limit may rise
//  - overdue -> freeze card
//  - fully repaid -> close plan, unfreeze
const { limitFor } = require("./score");

const GRACE_SEC = 3600;
const U = (n) => BigInt(n) * 1000000n;

// rescore(cardId, stats) -> new limit (bigint) or null; defaults to the simple tier table.
async function tick({ pool, store, now, log = () => {}, graceSec = GRACE_SEC, rescore = null }) {
  const db = store.load();
  for (const plan of db.plans.filter((p) => p.status === "active" || p.status === "defaulted")) {
    let card = await pool.cards(plan.cardId);
    // Tracked locally: re-reading right after our own write can return a stale node's value.
    let onTime = Number(card.onTimeRepayments);
    let limit = card.limit;
    // Lifetime repayments, so new purchases during a plan do not distort progress.
    const paidSoFar = (await pool.totalRepaid(plan.cardId)) - BigInt(plan.startRepaid);
    for (const inst of plan.instalments) {
      if (inst.status !== "due") continue;
      if (paidSoFar >= BigInt(inst.cumulative)) {
        inst.status = now <= inst.dueAt + graceSec ? "paid_on_time" : "paid_late";
        if (inst.status === "paid_on_time") {
          await (await pool.recordOnTime(plan.cardId)).wait();
          onTime += 1;
          const newLimit = rescore ? await rescore(plan.cardId, { onTime }) : U(limitFor(onTime));
          if (newLimit != null && newLimit > limit) {
            await (await pool.setLimit(plan.cardId, newLimit)).wait();
            limit = newLimit;
          }
        }
        log(`card ${plan.cardId}: instalment ${inst.n} ${inst.status}`);
      } else if (now > inst.dueAt + graceSec) {
        card = await pool.cards(plan.cardId);
        if (!card.frozen) await (await pool.freeze(plan.cardId, "missed instalment")).wait();
        inst.status = "missed";
        log(`card ${plan.cardId}: instalment ${inst.n} missed -> frozen`);
      }
    }
    card = await pool.cards(plan.cardId);
    if (paidSoFar >= BigInt(plan.startOwed)) {
      plan.status = "closed";
      if (card.frozen) await (await pool.unfreeze(plan.cardId)).wait();
    } else if (plan.instalments.some((i) => i.status === "missed")) {
      plan.status = "defaulted"; // still watched, so repaying later unfreezes the card
    }
  }
  store.save(db);
  return db;
}

module.exports = { tick, GRACE_SEC };
