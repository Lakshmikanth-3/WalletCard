// Checkout (PRD §9.3): card details in -> verify -> security agent -> pool pays merchant -> plan created.
// Also owns alert handling ("Was this you?").
const { ethers } = require("ethers");
const { evaluate } = require("./security");
const { buildPlan, dueDatesFor, feeFor } = require("./plan");
const { buildRepaySession } = require("./altana");

const fmt = (v) => ethers.formatUnits(v, 6);
const DAY = 86400;

class CheckoutError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// merchants: registered WalletCard merchants (lowercase addresses/ids). They count as known to the
// security agent; anything else is a "new merchant".
// feeBps/feeTo: platform fee (basis points of the purchase) paid by the pool to the platform address
// and added to the card's debt, so it is repaid with the last instalment. No feeTo = no fee.
function createCheckout({ pool, store, vault, clock, notify = () => {}, planOpts = {}, merchants = [], feeBps = 0, feeTo = null }) {
  const mutate = (fn) => {
    const db = store.load();
    for (const k of ["purchases", "plans", "attempts", "alerts", "rules", "trusted"]) db[k] = db[k] || (k === "rules" || k === "trusted" ? {} : []);
    const out = fn(db);
    store.save(db);
    return out;
  };

  const raiseAlert = (cardId, fields) =>
    mutate((db) => {
      const alert = { id: db.alerts.length + 1, cardId, at: clock(), status: "open", ...fields };
      db.alerts.push(alert);
      try { // a broken channel must never break checkout
        const p = notify(alert);
        if (p && p.catch) p.catch(() => {});
      } catch {}
      return alert;
    });
  const record = (cardId, a) => mutate((db) => void db.attempts.push({ cardId, at: clock(), ...a }));

  function isOverdue(db, cardId, now) {
    return db.plans.some(
      (p) => p.cardId === cardId && p.status !== "closed" && p.instalments.some((i) => i.status === "missed" || (i.status === "due" && now > i.dueAt))
    );
  }

  async function checkout({ pan, expiry, cvv, merchant, amount, plan: choice }) {
    if (!ethers.isAddress(merchant || "")) throw new CheckoutError(400, "bad merchant address");
    let amt;
    try {
      amt = ethers.parseUnits(String(amount), 6);
    } catch {
      throw new CheckoutError(400, "bad amount");
    }
    if (amt <= 0n) throw new CheckoutError(400, "bad amount");
    const now = clock();
    let dueDates;
    try {
      dueDates = dueDatesFor(choice, now, planOpts);
    } catch (e) {
      throw new CheckoutError(400, e.message);
    }

    // 1. Card details.
    const v = vault.verify({ pan, expiry, cvv });
    if (!v.ok) {
      if (v.cardId) {
        record(v.cardId, { merchant, amount: Number(fmt(amt)), outcome: "wrong_cvv" });
        if (v.newlyLocked) {
          await (await pool.freeze(v.cardId, "card locked: repeated wrong details")).wait();
          const alert = raiseAlert(v.cardId, { rule: ["wrong_cvv"], reasons: ["3 wrong CVV/expiry entries: card locked and frozen"], merchant, amount: Number(fmt(amt)), action: "freeze" });
          throw new CheckoutError(403, "card locked", { alertId: alert.id });
        }
      }
      throw new CheckoutError(402, v.reason);
    }
    const cardId = v.cardId;
    const card = await pool.cards(cardId);
    if (card.frozen) {
      record(cardId, { merchant, amount: Number(fmt(amt)), outcome: "frozen" });
      throw new CheckoutError(403, "card is frozen");
    }

    // 2. Security agent.
    const db = store.load();
    const mine = (xs) => (xs || []).filter((x) => x.cardId === cardId);
    const verdict = evaluate({
      amount: Number(fmt(amt)),
      merchant,
      now,
      limit: Number(fmt(card.limit)),
      overdue: isOverdue({ plans: db.plans || [] }, cardId, now),
      attempts: mine(db.attempts),
      purchases: mine(db.purchases).map((p) => ({ at: p.at, merchant: p.merchant, amount: p.amount })),
      trustedMerchants: [...merchants, ...((db.trusted || {})[cardId] || [])],
      rules: (db.rules || {})[cardId] || {},
    });
    record(cardId, { merchant, amount: Number(fmt(amt)), outcome: verdict.decision === "allow" ? "allowed" : "blocked" });
    if (verdict.decision === "block") {
      if (verdict.freeze) await (await pool.freeze(cardId, "security agent: " + verdict.hits.join(","))).wait();
      const alert = raiseAlert(cardId, { rule: verdict.hits, reasons: verdict.reasons, merchant, amount: Number(fmt(amt)), action: verdict.freeze ? "freeze" : "block" });
      throw new CheckoutError(403, "blocked by security agent", { reasons: verdict.reasons, frozen: verdict.freeze, alertId: alert.id });
    }

    // 3. One open plan at a time (repayment progress is tracked per plan).
    if ((db.plans || []).some((p) => p.cardId === cardId && p.status !== "closed")) throw new CheckoutError(409, "finish your current plan first");
    let fee = feeTo && ethers.isAddress(feeTo) ? feeFor(amt, feeBps) : 0n;
    if (amt + fee > (await pool.available(cardId))) throw new CheckoutError(402, "over limit or pool cannot cover it" + (fee ? " (including the platform fee)" : ""));

    // 4. Pool pays the merchant now; the card owes the amount.
    const ref = ethers.id(`${cardId}:${now}:${merchant}`);
    const tx = await pool.payFor(cardId, merchant, amt, ref);
    await tx.wait();
    // 5. Platform fee: paid to the platform now, added to the debt, repaid with the last instalment.
    let feeTx = null;
    if (fee > 0n) {
      try {
        feeTx = await pool.payFor(cardId, feeTo, fee, ethers.id(`fee:${cardId}:${now}`));
        await feeTx.wait();
      } catch (e) {
        console.error("platform fee not charged:", e.shortMessage || e.message); // never plan more than is owed
        fee = 0n;
        feeTx = null;
      }
    }
    const owedAfter = card.owed + amt + fee; // computed, not re-read: a lagging RPC node may still show the old debt
    const repaid = await pool.totalRepaid(cardId);

    const plan = mutate((d) => {
      const p = { id: d.plans.length + 1, ...buildPlan({ cardId, owed: owedAfter, now, repaid, dueDates, fee }), choice, feeTx: feeTx && feeTx.hash };
      d.plans.push(p);
      d.purchases.push({ cardId, merchant, amount: Number(fmt(amt)), txHash: tx.hash, at: now, planId: p.id, humanHash: ethers.keccak256(card.humanId) }); // dispute kit: who authorised it, as a hash
      return p;
    });
    const gaps = plan.instalments.map((i, k) => i.dueAt - (k ? plan.instalments[k - 1].dueAt : now));
    const session = buildRepaySession({
      cardPool: await pool.getAddress(),
      token: await pool.token(),
      cardId,
      instalment: plan.cap,
      count: plan.instalments.length,
      periodSec: Math.min(...gaps),
      expiresAt: plan.lastDue + 2 * DAY, // PRD F19: last due date + 2 days
    });
    return { tx: tx.hash, cardId, plan, session };
  }

  /** "Was this you?" Yes -> trust merchant, unfreeze. No -> reissue the card, keep it frozen. */
  async function respond(alertId, answer) {
    const db = store.load();
    const alert = (db.alerts || []).find((a) => a.id === alertId);
    if (!alert) throw new CheckoutError(404, "no such alert");
    if (alert.status !== "open") throw new CheckoutError(409, "already answered");
    if (answer === "yes") {
      mutate((d) => {
        d.trusted[alert.cardId] = [...new Set([...(d.trusted[alert.cardId] || []), alert.merchant.toLowerCase()])];
        d.alerts.find((a) => a.id === alertId).status = "confirmed";
      });
      vault.unlock(alert.cardId);
      if ((await pool.cards(alert.cardId)).frozen) await (await pool.unfreeze(alert.cardId)).wait();
      return { status: "confirmed" };
    }
    if (answer === "no") {
      if (!(await pool.cards(alert.cardId)).frozen) await (await pool.freeze(alert.cardId, "user reported fraud")).wait();
      const fresh = vault.reissue(alert.cardId);
      await (await pool.reissue(alert.cardId)).wait();
      mutate((d) => void (d.alerts.find((a) => a.id === alertId).status = "fraud"));
      return { status: "fraud", newCard: fresh };
    }
    throw new CheckoutError(400, "answer must be yes or no");
  }

  return { checkout, respond, isOverdue };
}

module.exports = { createCheckout, CheckoutError };
