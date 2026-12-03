# WalletCard: phases and status (3 Dec 2026)

Run from `C:\HACK\celo` (capital `C:`): `npm test` (154 tests), or `npm run test:phaseN` for one phase.
Local tests run on an in-process chain. "Live" means proven on Celo Sepolia (testnet). **Nothing is on mainnet.**

| # | Phase | Files | Tests | Status |
|---|---|---|---|---|
| 1 | Card pool contract | `contracts/CardPool.sol` | yes | Done. **Live** on Sepolia |
| 2 | Identity (Self check, human nullifier, expiry, revocation) | `service/self.js` | yes | Done; **live** against the real Self registry on Sepolia (agent 111 accepted, unregistered refused with 403) |
| 3 | Plans, session policy model | `service/plan.js`, `altana.js` | yes | Done |
| 4 | Scheduler (on time, late, missed, freeze, limits) | `service/scheduler.js` | yes | Done |
| 6 | Card vault | `service/vault.js` | yes | Done |
| 7 | Underwriting | `service/underwriting.js` | yes | Done (reads history over RPC; demo score on testnet) |
| 8 | Security agent | `service/security.js` | yes | Done |
| 9 | Payment agent (local session model) | `service/payment-agent.js` | yes | Done |
| 10 | Checkout and API | `service/checkout.js`, `app.js` | yes | Done. **Live** over HTTP on Sepolia |
| 11 | Alerts (Telegram and email) | `service/notifier.js` | yes | Code done; not tried with real credentials |
| 12 | Attribution tag on service transactions | `service/tagged-wallet.js` | yes | Done |
| 13 | Lagging-RPC fixes | `service/chain-read.js` | yes | Done |
| 14 | Paid x402 score, Self check first | `service/paid-score.js`, `self-verifier.js` | yes | **Live on Sepolia end to end**: real SelfAgentVerifier refuses unsigned and unregistered agents (401), verified agent 111 pays 0.01 USDC via Celo's facilitator and gets the score |
| 15 | Real Altana executor | `service/altana-executor.js` | yes | Done; the flow is **live** in `scripts/altana-*.mjs` |
| 16 | Auto-repay agent wired into the server | `service/autopay.js` | yes | Done; **live on Sepolia** (`scripts/autopay-live-test.mjs`: grants its own session, repays each instalment, 5.0 to 0.0); testnet only (`AUTOPAY_DEMO=1`) |
| 17b | Pays when you get paid (income watcher wired into the server) | `service/income-watcher.js` | yes | Done; **live on Sepolia** (`scripts/income-live.mjs`: income arrives, an instalment is repaid a week early) |
| UI | Black, dotted-background web app with a swinging card | `web/index.html` | script-checked | Done |
| - | Self registration script | `scripts/self-register.mjs` | - | **Done**: agent 111 registered on Sepolia with a mock passport |
| 17 | Mainnet deploy, Altana wallet, Self and x402 on mainnet | `scripts/deploy.js` | - | **Not started** (waiting for "go mainnet") |
| 18 | Real testers, backer, named user | - | - | **Not started** (people) |
| 19 | Demo video, X post, Loops submission | - | - | **Not started** |

## Live on Celo Sepolia (proven, not just tested)
- Card pool: card opened, merchant paid, repayment, service-only guard (`scripts/smoke-testnet.js`).
- Altana: approve once, a session limited to `CardPool.repay`, repay, off-list calls refused, revoke stops the agent (`scripts/altana-sepolia-demo.mjs`).
- Altana cap: a 10 USDT repay is refused under a 5 USDT cap; exactly 5 passes (`scripts/altana-cap-test.mjs`).
- Whole API: fresh wallet, signed card request, checkout with a plan (`scripts/api-sepolia-check.js`).

- Two agents, one person: agents 111 and 112 share a human id, one card, one limit and one debt; `sybilLimit(1)` refuses the second, `sybilLimit(3)` accepts it (`scripts/two-agents-live.js`).

## Public testnet site
- **https://walletcard-xi.vercel.app** (Vercel + Upstash Redis). Verified on the public address: unsigned and unregistered agents 401, verified agent 111 gets 402, pays 0.01 USDC and gets the score. Telegram webhook set. The scheduler needs an outside timer calling POST /internal/tick with the bearer secret.

## Known gaps
1. **Mainnet Self registration** needs a real document (Aadhaar PDF, passport or ID card).
2. **Underwriting** reads history over RPC (slow). A real 6-month history needs an explorer API.
3. **Income watcher** runs only with the testnet auto-repay agent (`AUTOPAY_DEMO=1`).
4. **Auto-repay holds the admin key** on the server, so it is testnet only. On mainnet the person grants the session.
5. **Hosting:** the endpoint must stay online 7 to 11 Dec for judges; not decided.
6. **Alerts** need a Telegram token and SMTP login.
7. **Organisers' answers** still open: tag on x402 payments, and whether Self's registry satisfies the ERC-8004 field.

See `HACKATHON.md` for the rules, links, verified facts and the checklist against the track requirements.
