# WalletCard v4: phases, tests and a worked example

Run from `C:\HACK\celo` (capital `C:`): `npm test`, or `npm run test:phaseN` for one phase.
**122 tests passing** on a local chain. Nothing is deployed and nothing has run against the real Self or Altana.

## Phases

| # | Phase | PRD | Files | Tests |
|---|---|---|---|---|
| 1 | Card pool contract (+ `payFor` checkout, `reissue`) | F31-F34 | `contracts/CardPool.sol` | 8 |
| 2 | Identity: one verified person = one card | F2-F4 | `service/self.js` | 5 |
| 3 | Plans (full / weekly / monthly / date) and session policy | F18-F19, F24 | `service/plan.js`, `altana.js` | 19 |
| 4 | Scheduler: on time / late / missed, freeze, limit growth | F12, F22 | `service/scheduler.js` | 6 |
| 5 | (folded into 10: the API changed with the v4 checkout) | | | |
| 6 | Card vault: number, CVV, expiry, encryption, lockout, re-issue | F5-F7 | `service/vault.js` | 8 |
| 7 | Underwriting agent: score and limit from wallet history | F8-F12 | `service/underwriting.js` | 10 |
| 8 | Security agent: rules, block, freeze | F25-F26, F28 | `service/security.js` | 13 |
| 9 | Payment agent: session executor, auto-repay, pay-when-paid | F20-F22 | `service/payment-agent.js` | 11 |
| 10 | Checkout + API: the full journeys (W1-W8) | F14, F16-F17, F27, F30 | `service/checkout.js`, `app.js` | 21 |
| 11 | Fraud alerts: Telegram + email, per-card contacts, one-time Telegram link | F27 | `service/notifier.js` | 15 |
| 12 | Attribution tag on every mainnet transaction | hackathon rule | `service/tagged-wallet.js` | 6 |
| 13 | Live integrations: Self, Altana, x402 | F1, F15, F35-F36 | | not started |
| 14 | Deploy and pilot | | `scripts/deploy.js` | not started |

## Worked example: Arun, freelance developer

| Step | What happens | Owed | Limit |
|---|---|---|---|
| Connect | Wallet shows 300 USDT income for 6 months, 150 spent a month, ~200 balance | 0 | |
| Card | Self check passes. Score **740**. Card `9...` + CVV + expiry issued once | 0 | **50** |
| Buy | 40 USDT dev tool at a registered merchant, "4 weekly". Merchant is paid at once | 40 | 50 |
| Week 1-4 | Agent repays 10 each Monday inside the session cap | 30, 20, 10, 0 | 50 |
| Done | Re-scored with 4 on-time repayments | 0 | **90** |

Fraud night (Meera's card): the first 15 USDT purchase at an unknown store passes. A second is refused because a plan is already open (409). The third attempt inside 5 minutes is **blocked, the card is frozen and an alert is raised**. She answers "No", gets a new number, and the stolen one stops working.

## Differences from the PRD text (decided while building)

1. **Fraud demo:** PRD says "3 purchases blocked" in §4 and "more than 3 attempts" in §9.5. Built: the **3rd** attempt in 5 minutes is blocked; the first two are decided on their own merits.
2. **Arun's 40 USDT first purchase:** the "new merchant over half the limit" rule would block it. Built: **registered WalletCard merchants** (`MERCHANTS`) count as known.
3. **One open plan at a time** per card. A second purchase gets 409 until the plan ends. (Repayment progress is tracked per plan.)
4. **Limit after 4 on-time repayments is 90, not 80:** it follows the formula (tier 100, capped at 30% of income = 90).

## Known gaps

1. **Altana is not connected.** `payment-agent.js` runs against a local model of the session policy (cap, allowlist, expiry, revoke). The service logs that auto-repayment is off. Needs `grantSession` docs.
2. **Self registry functions are assumed** (`isVerifiedAgent`, `getHumanId`), not confirmed.
3. **Underwriting reads history over RPC**, bounded by `LOOKBACK_BLOCKS`. A real 6-month history needs an explorer/indexer API.
4. **x402 is not built:** the paid card-status check and agent purchases through the Celo facilitator (F15, F35-F36).
5. **Alert channels need your credentials** (Telegram bot token, SMTP login). Without them the service logs the alert and sends nothing.
6. **Pay-when-paid has no income watcher.** `onIncoming` is tested; nothing calls it from chain events yet.
7. **If the scheduler is down,** an on-time payment can be marked late when it is next seen.
8. **Single server holds the vault key** (`VAULT_KEY`). Fine for a pilot, not for production.
