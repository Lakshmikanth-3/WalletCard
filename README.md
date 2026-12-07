# WalletCard

**Credit for people, controlled capital for businesses.**

WalletCard puts a no-collateral credit card inside a Celo wallet. There is one card per verified human. A repayment agent pays each instalment from the person's own Altana wallet, under limits the person sets. Businesses that need more can get a loan approved by a lender. The money sits in escrow and is paid only to suppliers the lender approved.

- Live demo: https://walletcard-xi.vercel.app
- App: https://walletcard-xi.vercel.app/#/app/card
- Hackathon: *Agents Open for Business* (Loops House × Celo)
- Tracks: **Self Agent ID: Verified Agent Payments** and **Altana Smart Agentic Wallets**

---

## In one sentence

A freelancer with steady wallet income but no bank history gets a small card in minutes. Self Agent ID makes sure that one person can never open many cards with many wallets. An Altana session key lets an agent repay the card from the person's own wallet: it can only repay, only up to a cap, and the person can revoke it in one transaction.

## The problem

A freelancer, delivery rider or shop owner can earn steadily into a wallet and still get no credit, because they have no bank history and no collateral. Lending to them on-chain has two risks:

1. **Sybil credit:** one person opens ten cards with ten wallets and defaults on all of them.
2. **Agent overreach:** an agent that repays for you usually needs full access to your money.

WalletCard fixes the first with **Self Agent ID**: limits are set per human, not per wallet. It fixes the second with **Altana**: a scoped, capped, expiring and revocable session key.

## Who it is for

| User | Job WalletCard does | What it saves |
|---|---|---|
| Everyday person (freelancer, gig worker) | A small card (up to 50 USD₮) for things they need now, paid back in weekly or monthly instalments | No collateral, no bank visit. Repayment happens automatically from their own wallet |
| Small business that needs more | A business loan from a lender, held in escrow and paid only to approved suppliers | Capital without handing over control. The lender can see the money can't be misused |
| Merchant's agent | Pays per request over x402 for a person's score or card status | Instant credit check. Served only to Self-verified agents |

## How it works

| Step | What happens | Sponsor tech |
|---|---|---|
| 1. Verify | The person proves they are a unique human. Every wallet and agent of that human maps to **one** card, one limit and one debt | **Self Agent ID** |
| 2. Score | An underwriting agent scores wallet history (income regularity, repayments, balance, net flow, age) and sets a small limit | |
| 3. Buy | Checkout verifies the card, the security agent checks the purchase, and the pool pays the merchant now | Celo, USD₮ |
| 4. Repay | The repayment agent pays each instalment from the person's **own** Altana wallet. Its session key may call only `CardPool.repay`, up to a cap per period, until an expiry. One transaction revokes it | **Altana** |
| 5. Protect | Quick repeat attempts, wrong CVVs, unusual amounts and new merchants are blocked. The card freezes and the owner is alerted by Telegram or email | |
| 6. Sell data to agents | Merchants' agents buy a person's score or card status per request. Only Self-verified agents are served | **x402** + Self |
| 7. Business loans | A lender reviews the application, writes the rules, and funds an escrow that pays only approved suppliers. A payment to anyone else locks the loan, and only the lender can release it | Celo |

### One entry point

The app asks one question: **"How much do you need?"**
- If the amount plus the fee fits the card limit, you go straight to checkout with the amount filled in.
- If it doesn't fit, you go to the business-loan form with the amount filled in. A stepper then tracks the loan: Applied → Meeting → Approved → Funded → Repaid.

### Pricing

- **No interest.**
- A **2% platform fee** is added to the card debt at checkout and collected with the **last** instalment. Example: a 20 USD₮ purchase in 4 weekly instalments is 5 + 5 + 5 + 5.40.
- Business loans carry only the lender's own terms. The LoanDesk contract adds nothing.

## How Self Agent ID changes who gets served

The check is central to the service:

| Request | Result |
|---|---|
| No Self signature | **401**: refused before anything else runs |
| Signed by an agent whose human is **not** verified | **401 / 403**: refused, no card, no data |
| Signed by a verified agent, not paid yet | **402**: x402 payment requirements |
| Signed by a verified agent, paid over x402 | **200**: score or card status served |
| Second agent of the **same** human | Same card, same limit, same debt. It cannot open a second card |

Code:
- [service/self-verifier.js#L18](service/self-verifier.js#L18): Self Agent ID check, with a limit on agents per human
- [service/app.js#L98](service/app.js#L98): no card without a Self-verified human
- [service/paid-score.js](service/paid-score.js): x402 paid score and card status, gated by Self

Try the refusal yourself:

```bash
curl -i https://walletcard-xi.vercel.app/card/0x2132FC5a26681946a55cc3ebb98641816dEC22fF/status
# HTTP/1.1 401: no Self-signed agent, nothing served
```

## How the Altana agent is kept in its lane

The person grants the session with **their own key**, either on the passkey page [web/altana.html](web/altana.html) or with the CLI. The admin key never leaves their device. The agent only ever holds the limited session key.

| Limit | Value |
|---|---|
| Allowed call | `CardPool.repay(uint256,uint256)` on the pool address, nothing else |
| Spend cap | Per token, per period (day, week or month), set by the person |
| Expiry | Set by the person (default 7 days) |
| Revoke | One transaction. The revoked key can never be registered again |

If the agent goes over the cap or calls anything else, the call reverts on-chain before it runs. This was tested in [scripts/altana-cap-test.mjs](scripts/altana-cap-test.mjs).

```bash
node scripts/altana-grant.mjs grant --cap 5 --period week --days 30   # repay-only session
node scripts/altana-grant.mjs show                                    # print the limits
node scripts/altana-grant.mjs erc8004                                 # ERC-8004 agent id
node scripts/altana-grant.mjs revoke                                  # stop the agent in one tx
# add --mainnet (with ENV_FILE=.env.mainnet) for Celo mainnet
```

## Where each integration lives

| What | File |
|---|---|
| Self Agent ID check (agents per human) | [service/self-verifier.js](service/self-verifier.js), [service/self.js](service/self.js) |
| Card issue, checkout, instalment plans, fee | [service/app.js](service/app.js), [service/checkout.js](service/checkout.js), [service/plan.js](service/plan.js) |
| Underwriting score | [service/underwriting.js](service/underwriting.js), [service/score.js](service/score.js) |
| Security agent (velocity, CVV, amount, merchant) | [service/security.js](service/security.js) |
| x402 paid endpoints | [service/paid-score.js](service/paid-score.js) |
| Altana repay-only session | [service/altana-executor.js](service/altana-executor.js), [service/autopay.js](service/autopay.js), [scripts/altana-grant.mjs](scripts/altana-grant.mjs), [web/altana.html](web/altana.html) |
| ERC-8021 attribution tag on every transaction | [service/tagged-wallet.js](service/tagged-wallet.js) (server), `sendTx` in [web/index.html](web/index.html) (browser), `appCode` (Altana) |
| Alerts (Telegram, email) | [service/notifier.js](service/notifier.js) |
| Contracts | [contracts/CardPool.sol](contracts/CardPool.sol), [contracts/LoanDesk.sol](contracts/LoanDesk.sol) |
| Web app (single page) | [web/index.html](web/index.html) |
| Serverless entry (Vercel) | [api/index.js](api/index.js) |

## Architecture

```
 Person / agent ──Self-signed request──▶ WalletCard service (Express / Vercel)
                                           │  Self Agent ID check ── no human → 401
                                           │  underwriting → limit
                                           │  security agent → allow / freeze + alert
                                           │  x402 (Celo facilitator) for paid data
                                           ▼
                                   CardPool.sol  (USD₮ pool: payFor, repay, limits)
                                           ▲
   Person's Altana wallet ──session key (repay only, cap, expiry)──┘

   Business ──apply──▶ Lender ──fund──▶ LoanDesk.sol escrow ──▶ approved suppliers only
                                                    └─ other payee → locked, lender-only release
```

Every transaction carries the ERC-8021 attribution tag `celo_7650b0ccabb0`.

## Quick tour for judges (3 minutes)

1. Open https://walletcard-xi.vercel.app/#/app/card. Before you connect, a **sample card** shows what an issued card looks like.
2. Type an amount in **"How much do you need?"**. Small amounts go to checkout with the 2% fee shown. Large amounts go to the business-loan form.
3. Open **Loan**, apply, and watch the stepper. Open **Lender** to review, approve and fund. Paying a supplier that isn't approved locks the loan.
4. Run the `curl` above to see an unverified agent turned away.
5. Look at the Sepolia transactions in **Evidence** below.

## Run it locally

Needs Node 22.

```bash
npm install --legacy-peer-deps
npm test                 # 214 tests: contracts, plans, security, Self, Altana, x402, loans, fees
cp .env.example .env     # fill in your keys (never commit .env)
npm start                # http://localhost:8787
node scripts/ui-test.js  # headless browser check against the local server
```

Deploy:

```bash
npm run deploy:sepolia                                  # CardPool on Celo Sepolia
ENV_FILE=.env.mainnet npm run deploy:mainnet            # CardPool on Celo mainnet
node scripts/deploy-loandesk.js                         # LoanDesk (business loans)
```

Main settings in `.env`:

| Variable | Meaning |
|---|---|
| `RPC_URL`, `DEPLOYER_KEY` | Celo RPC and the service wallet |
| `CARDPOOL_ADDRESS`, `TOKEN_ADDRESS`, `LOANDESK_ADDRESS` | Deployed contracts |
| `SELF_REGISTRY`, `SELF_SYBIL_LIMIT` | Self Agent ID registry and agents allowed per human (2 on mainnet: both share one card and limit) |
| `X402_API_KEY`, `SELLER_PAY_TO` | x402 facilitator key and the address paid for data |
| `ALTANA_USER_KEY` | Your own Altana admin key (CLI only, never on a server) |
| `ATTRIBUTION_CODE`, `ATTRIBUTION_DATA_SUFFIX` | ERC-8021 tag |
| `PLATFORM_FEE_BPS`, `PLATFORM_FEE_ADDRESS` | Platform fee (200 = 2%) and where it goes |
| `VAULT_KEY` | 32-byte key that encrypts card details at rest |
| `TELEGRAM_BOT_TOKEN`, `SMTP_*` | Alert channels (optional) |

## Evidence (Celo Sepolia)

- Altana session revoke: [0xe1ea…322d](https://celo-sepolia.blockscout.com/tx/0xe1eadd9a52b6d02238017c23de7fb9f330ec9d58a06320a6db35ec9ac694322d)
- x402 paid card status settlement: [0x9a85…361a](https://celo-sepolia.blockscout.com/tx/0x9a852c03aee80e08cb7705d3ce756b4aec85b0cf21ed3afabdab970a7814361a)
- Lender-only release of a locked business loan: [0x9f40…8f8f](https://celo-sepolia.blockscout.com/tx/0x9f40c339b995ef27ae0d07fa3ada3d7267a101201e182f8a831f65c871608f8f)
- ERC-8004 agent **1226** on the Sepolia registry: [mint tx](https://celo-sepolia.blockscout.com/tx/0x753b38462b85ff14976007027d9d1b950404d54689e3fa5142d1b81ed488a107)
- 2% platform fee on a live checkout (2 USD₮ purchase, card debt +2.04): [merchant 0xbcba…50f6](https://celo-sepolia.blockscout.com/tx/0xbcba405ff5e253003db466c842fcc579f777dca0b5e188b9cd81cfb51c4f50f6), [fee 0x5252…8e2e](https://celo-sepolia.blockscout.com/tx/0x5252caee02fa16fe4649f063ade6c44944afd9d1c77af21d2204652458358e2e) (`node scripts/fee-live.js`)
- Two Self agents (111 and 112) of one person share one card, limit and debt: agent 111 spends 5 USD₮, and agent 112 sees the same card 5 with the same shared debt and limit ([0x511f…c7b5](https://celo-sepolia.blockscout.com/tx/0x511f397348eeef1ed4ef3216b6a250bbc0c2e22beb7d64380eeb6c94321cc7b5), `node scripts/two-agents-live.js`). With a limit of 1 agent per person, the second agent is refused: `401 Human has 2 agents (max 1)`

## Mainnet status

| Item | Status |
|---|---|
| CardPool / LoanDesk deployed on Celo mainnet | _pending_ |
| Self Agent ID (mainnet registry `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944`) agentId | _pending_ |
| Altana wallet and session grant tx | _pending_ |
| Altana revoke tx | _pending_ |
| x402 payment tx | _pending_ |
| ERC-8004 agentId (registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`) | _pending_ |

This table will be filled with transaction links once the mainnet deployment runs.

## Tests

214 tests in 22 phases ([test/](test/)): contract rules, identity and agents per human, plans and the fee, the security agent, alerts, attribution tagging, x402 + Self, the Altana executor and autopay, retries, income watching, serverless storage and business loans. Run with `npm test`, or one phase with `npm run test:phase22`.

## Limits and honesty

- On testnet the score is a fixed demo score, labelled **"not a real assessment"**, because new test wallets have no history. Demo scoring cannot be turned on for mainnet.
- Card numbers are mock values on a test rail with no card network. A real credit product would need lender licensing, KYC/AML and consumer-credit review.
- Business-loan rules are enforced by the LoanDesk contract itself. Altana is used for card repayment, not for loan spending.
- Lending without collateral can lose money, so limits are kept tiny (up to 50 USD₮) and the pool small.
- The service never holds a person's Altana admin key on mainnet. The person grants and revokes the session themselves.

