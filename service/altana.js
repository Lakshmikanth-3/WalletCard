// Altana session-key policy for auto-repayment.
//
// OPEN QUESTIONS (PRD §16 Q1, Q2): exact grantSession params on Celo and whether the
// allowlist can name a function. Read docs.altana.network/sdk/grant-session and map this
// policy onto it.
//
// CardPool.repay pulls funds (transferFrom), so two calls must be allowed:
//   1. USD₮.approve(CardPool, instalment)
//   2. CardPool.repay(cardId, instalment)
function buildRepaySession({ cardPool, token, cardId, instalment, count, periodSec, expiresAt }) {
  return {
    allowlist: [
      { to: token, selector: "approve(address,uint256)", args: { spender: cardPool } },
      { to: cardPool, selector: "repay(uint256,uint256)", args: { cardId } },
    ],
    spendCap: { token, amount: String(instalment), period: periodSec },
    maxCalls: count * 2 + 2, // each instalment is approve + repay; spare calls for pay-when-paid retries
    expiresAt,
  };
}

// Off-chain model of the policy (what Altana's KeyStore is expected to enforce onchain).
// Returns null if the call is allowed, or a reason string.
function checkCall(session, { to, selector, amount, cardId, spender, now, spentThisPeriod = 0n }) {
  if (now > session.expiresAt) return "expired";
  const rule = session.allowlist.find((r) => r.to.toLowerCase() === to.toLowerCase() && r.selector === selector);
  if (!rule) return "not allowlisted";
  if (rule.args.cardId !== undefined && Number(cardId) !== Number(rule.args.cardId)) return "wrong card";
  if (rule.args.spender && String(spender).toLowerCase() !== rule.args.spender.toLowerCase()) return "wrong spender";
  if (BigInt(amount) + spentThisPeriod > BigInt(session.spendCap.amount)) return "over cap";
  return null;
}

module.exports = { buildRepaySession, checkCall };
