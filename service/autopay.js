// Auto-repay agent: for each open plan of a card whose holder is our Altana wallet it
//   1. sets up a limited session once (admin approves the plan total, then a session limited to
//      CardPool.repay with a spend cap, an expiry and a fee cap), saving it with the plan, and
//   2. every tick repays the instalments that are due through that session (service/payment-agent.js).
//
// SAFETY: this agent holds the cardholder's ADMIN key, so it exists for the testnet demo only.
// It refuses mainnet. On mainnet the person grants the session themselves and the agent only ever
// holds the session key.
const { ethers } = require("ethers");
const { grantRepaySession, createAltanaExecutor } = require("./altana-executor");
const { runDue, onIncoming } = require("./payment-agent");

// Altana periods sit on the UTC calendar (a week starts Monday), so match the period to the plan.
function periodFor(plan, override) {
  if (override) return override;
  const t = plan.choice && plan.choice.type;
  return t === "weekly" ? "week" : t === "monthly" ? "month" : "year";
}

function createAutopay({ sdk, pool, token, store, adminKey, sessionKey, poolAbi, tokenAbi, network = "testnet", appCode, periodOverride, log = () => {}, clock = () => Math.floor(Date.now() / 1000) }) {
  if (network === "mainnet") throw new Error("autopay holds the cardholder's admin key and is testnet only; on mainnet the person grants the session");
  if (!adminKey || !sessionKey) throw new Error("ALTANA_USER_KEY and ALTANA_SESSION_KEY are required");

  const executors = new Map(); // cardId -> executor
  const busy = new Set();
  let client, wallet, adminSigner, sessionSigner, poolAddr, tokenAddr;

  async function init() {
    if (client) return;
    client = sdk.createClient({ chains: [network === "mainnet" ? sdk.CELO : sdk.CELO_SEPOLIA], appCode });
    adminSigner = sdk.signerFromPrivateKey(adminKey);
    sessionSigner = sdk.signerFromPrivateKey(sessionKey);
    wallet = await client.createWallet({ signer: adminSigner });
    [poolAddr, tokenAddr] = [await pool.getAddress(), await token.getAddress()];
  }

  const setSession = (planId, serialized) => {
    const db = store.load();
    const p = db.plans.find((x) => x.id === planId);
    if (p) {
      p.session = serialized;
      store.save(db);
    }
  };

  async function ensureSessions() {
    await init();
    for (const plan of store.load().plans.filter((p) => p.status === "active" || p.status === "defaulted")) {
      if (executors.has(plan.cardId) || busy.has(plan.id)) continue;
      const card = await pool.cards(plan.cardId);
      if (card.holder.toLowerCase() !== wallet.address.toLowerCase()) continue; // not our wallet's card
      busy.add(plan.id);
      try {
        let session;
        if (plan.session) {
          session = sdk.deserializeSession(plan.session, sessionSigner); // after a restart
        } else {
          const calendar = periodFor(plan, periodOverride);
          // A short calendar period (demo) must cover every instalment due in it, so cap the whole plan.
          const cap = calendar === "week" || calendar === "month" ? BigInt(plan.cap) : BigInt(plan.startOwed);
          session = await grantRepaySession({
            client, wallet, adminSigner, sessionSigner, token: tokenAddr, pool: poolAddr, tokenAbi,
            plan: { total: BigInt(plan.startOwed), cap, period: calendar, expiry: plan.lastDue + 2 * 86400 },
          });
          setSession(plan.id, sdk.serializeSession(session));
          log(`plan ${plan.id}: session granted (${calendar}, cap ${cap})`);
        }
        executors.set(plan.cardId, createAltanaExecutor({ client, wallet, adminSigner, session, pool: poolAddr, poolAbi }));
      } catch (e) {
        log(`plan ${plan.id}: could not set up the session: ${e.message}`); // retried on the next tick
      } finally {
        busy.delete(plan.id);
      }
    }
  }

  return {
    get wallet() { return wallet; },
    ensureSessions,
    async tick(now = clock()) {
      await ensureSessions();
      return runDue({ pool, token, store, executorFor: (id) => executors.get(id), walletFor: () => wallet.address, now, log });
    },
    /** Money arrived in the wallet: repay the next instalment early, inside the session's cap. */
    async onIncome(cardId, amount) {
      await ensureSessions();
      const executor = executors.get(cardId);
      return executor ? onIncoming({ pool, store, executor, cardId, amount, log }) : null;
    },
    async revoke(cardId) {
      const ex = executors.get(cardId);
      if (!ex) throw new Error("no session for this card");
      const tx = await ex.revoke();
      executors.delete(cardId);
      return tx;
    },
  };
}

module.exports = { createAutopay, periodFor };
