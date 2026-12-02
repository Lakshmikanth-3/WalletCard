// The REAL Altana session-key executor (proven on Celo Sepolia in scripts/altana-sepolia-demo.mjs).
// Same interface as the local model in payment-agent.js, so runDue / onIncoming work unchanged:
//   executor.repay(cardId, amount) -> tx hash     executor.revoke() -> tx hash
//
// Design (verified live on Celo Sepolia, scripts/altana-cap-test.mjs):
//   1. the cardholder's admin signer approves CardPool once for the plan total (a normal call), then
//   2. the session key may call ONLY CardPool.repay(uint256,uint256) ({ to, signature } = both must match),
//      with a spend cap that also counts what CardPool pulls via transferFrom, and an expiry, and
//   3. relay fees are paid from the session, so it also gets a daily cap on a fee token.
const { ethers } = require("ethers");

const NATIVE = "0x0000000000000000000000000000000000000000";

/** The SDK is ESM-only; load it lazily so this CommonJS service can still require() this file. */
const loadSdk = () => import("@altananetwork/sdk");

function createAltanaExecutor({ client, wallet, adminSigner, session, pool, poolAbi }) {
  if (!ethers.isAddress(pool)) throw new Error("pool address required");
  const iface = new ethers.Interface(poolAbi);
  return {
    kind: "altana",
    session,
    async repay(cardId, amount) {
      const data = iface.encodeFunctionData("repay", [cardId, amount]);
      const r = await client.execute({ session, calls: [{ to: pool, data }] });
      return r.transactionHash;
    },
    async revoke() {
      const r = await client.revokeSession({ wallet, signer: adminSigner, session });
      if (r.status !== "revoked") throw new Error("revoke did not complete: " + JSON.stringify(r.legs ?? r.status));
      return r.transactionHash;
    },
  };
}

/**
 * Set up auto-repayment for one plan: approve the plan total, then grant the limited session.
 * plan: { total (bigint), cap (bigint, per period), period: "day"|"week"..., expiry (unix sec) }
 */
async function grantRepaySession({ client, wallet, adminSigner, sessionSigner, token, pool, tokenAbi, plan, feeToken = NATIVE }) {
  const approve = new ethers.Interface(tokenAbi).encodeFunctionData("approve", [pool, plan.total]);
  await client.execute({ wallet, signer: adminSigner, calls: [{ to: token, data: approve }] });
  const grant = await client.grantSession({
    wallet,
    signer: adminSigner,
    permissions: { calls: [{ to: pool, signature: "repay(uint256,uint256)" }], spend: [{ limit: plan.cap, period: plan.period ?? "day", token }] },
    expiry: plan.expiry,
    sessionSigner,
    feeToken,
  });
  if (grant.status && grant.status !== "granted") throw new Error("grant failed: " + JSON.stringify(grant.legs ?? grant.status));
  return grant.session ?? grant;
}

/**
 * A client whose every transaction carries our attribution code (celo_..., from `loops project get`).
 * Codes are lowercase letters, digits and underscores, up to 32 characters; the SDK tags each execute
 * with "altana,<code>". Check the first mainnet tx with parseAttribution before counting on it.
 */
async function makeClient({ network = "testnet", appCode, agentIdentity } = {}) {
  const sdk = await loadSdk();
  const chain = network === "mainnet" ? sdk.CELO : sdk.CELO_SEPOLIA;
  if (appCode && !/^[a-z0-9_]{1,32}$/.test(appCode)) throw new Error("appCode must be lowercase letters, digits and underscores, up to 32 characters");
  return sdk.createClient({ chains: [chain], appCode, ...(agentIdentity ? { agentIdentity } : {}) });
}

module.exports = { createAltanaExecutor, grantRepaySession, makeClient, loadSdk, NATIVE };
