// Payment agent (PRD §9.4): repays instalments from the user's wallet through a capped,
// expiring, revocable session key; and repays early when income arrives.
//
// The executor is the thing that actually sends transactions "as the session". Production =
// Altana relay (not wired yet, see altana.js). createSessionExecutor below is a LOCAL model that
// enforces the same policy (allowlist, per-period cap, expiry, revocation) in front of a signer,
// so every rule can be tested without Altana.
const { checkCall } = require("./altana");

function createSessionExecutor({ pool, token, signer, session, clock }) {
  const state = { revoked: false, calls: 0, spends: [] }; // spends: [{ at, amount }]
  const poolAddr = () => pool.getAddress();
  const tokenAddr = () => token.getAddress();

  function guard(call) {
    if (state.revoked) throw new Error("session revoked");
    if (state.calls >= session.maxCalls) throw new Error("session call limit reached");
    const now = clock();
    const spent = state.spends.filter((s) => now - s.at < session.spendCap.period).reduce((a, s) => a + s.amount, 0n);
    const why = checkCall(session, { ...call, now, spentThisPeriod: call.selector.startsWith("repay") ? spent : 0n });
    if (why) throw new Error("session policy: " + why);
  }

  return {
    state,
    revoke() {
      state.revoked = true;
    },
    async repay(cardId, amount) {
      const [p, t] = [await poolAddr(), await tokenAddr()];
      guard({ to: t, selector: "approve(address,uint256)", amount, spender: p });
      guard({ to: p, selector: "repay(uint256,uint256)", amount, cardId });
      await (await token.connect(signer).approve(p, amount)).wait();
      const tx = await pool.connect(signer).repay(cardId, amount);
      await tx.wait();
      state.calls += 2;
      state.spends.push({ at: clock(), amount });
      return tx.hash;
    },
  };
}

const hasFunds = async (token, wallet, amount) => (await token.balanceOf(wallet)) >= amount;

/**
 * Run due instalments. `executorFor(cardId)` returns the session executor for that card (or null).
 * Insufficient balance: retry once after 24h (F22); the scheduler marks it missed after the grace period.
 */
async function runDue({ pool, token, store, executorFor, walletFor, now, log = () => {} }) {
  const db = store.load();
  const done = [];
  for (const plan of db.plans.filter((p) => p.status === "active" || p.status === "defaulted")) {
    const ex = executorFor(plan.cardId);
    if (!ex) continue;
    const paid = (await pool.totalRepaid(plan.cardId)) - BigInt(plan.startRepaid);
    const inst = plan.instalments.find((i) => i.status === "due" && BigInt(i.cumulative) > paid);
    if (!inst || inst.dueAt > now) continue;
    if (inst.retryAt && now < inst.retryAt) continue;
    const card = await pool.cards(plan.cardId);
    const amount = BigInt(inst.cumulative) - paid;
    const pay = amount < card.owed ? amount : card.owed;
    if (pay === 0n) continue;
    if (!(await hasFunds(token, walletFor(plan.cardId), pay))) {
      if (!inst.retried) {
        inst.retried = true;
        inst.retryAt = now + 86400;
        log(`card ${plan.cardId}: instalment ${inst.n} low balance, retry in 24h`);
      }
      continue;
    }
    try {
      done.push({ cardId: plan.cardId, n: inst.n, tx: await ex.repay(plan.cardId, pay) });
      log(`card ${plan.cardId}: agent repaid instalment ${inst.n}`);
    } catch (e) {
      log(`card ${plan.cardId}: repayment refused: ${e.message}`);
    }
  }
  store.save(db);
  return done;
}

/**
 * "Pays when you get paid" (F21): when money arrives, repay the next instalment early.
 * Never exceeds what the session allows; a refusal is logged and skipped.
 */
async function onIncoming({ pool, store, executor, cardId, amount, log = () => {} }) {
  const db = store.load();
  const plan = db.plans.find((p) => p.cardId === cardId && (p.status === "active" || p.status === "defaulted"));
  if (!plan) return null;
  const paid = (await pool.totalRepaid(cardId)) - BigInt(plan.startRepaid);
  const inst = plan.instalments.find((i) => i.status === "due" && BigInt(i.cumulative) > paid);
  if (!inst) return null;
  const card = await pool.cards(cardId);
  let pay = BigInt(inst.cumulative) - paid;
  if (pay > amount) pay = amount;
  if (pay > card.owed) pay = card.owed;
  if (pay <= 0n) return null;
  try {
    const tx = await executor.repay(cardId, pay);
    log(`card ${cardId}: paid ${pay} early on income`);
    return { tx, amount: pay };
  } catch (e) {
    log(`card ${cardId}: early repayment skipped: ${e.message}`);
    return null;
  }
}

module.exports = { createSessionExecutor, runDue, onIncoming };
