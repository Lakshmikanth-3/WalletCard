# Agents Open for Business: hackathon reference

Saved from the hackathon page so it can be checked against the finished project.
Loops House x Celo. Slug: `agents-open-for-business`.
Install the Loops skill: `npx loopshouse add agents-open-for-business` (done). Sign in: `loops auth login`.

> **Timezone note:** the page times are GMT. The submission deadline is **Mon 7 Dec 2026, 09:00 GMT = 14:30 IST**.

---

## 1. The brief

Build agents that do real jobs, where the world's money meets local markets.
Start with a task a real person or business needs done, build the agent that does it, and show it working
**on Celo mainnet with tagged onchain activity**.

On Celo, agents can pay per request over x402 in dollar stablecoins and local currencies, convert between
currencies onchain, sign in and check out on regular websites without seeing a card or password, show that a
real person stands behind them, and act from wallets their owners keep custody of, within limits people set.

## 2. Tracks and prizes ($5,000 total)

| Track | Sponsor | Prizes | What it wants |
|---|---|---|---|
| **Altana Smart Agentic Wallets** (our primary) | Altana | 1st $750 + 25,000 XP, 2nd $250 + 10,000 XP; product reviews earn 5,000 XP each (up to 10, one per team) | Agents acting from a **non-custodial Altana wallet** under a **session key** a person grants: spend cap, allowlist of contracts, expiry; enforced onchain and revocable in one transaction. Agents that pay their way over x402 inside that cap are in scope. |
| **Self Agent ID: Verified Agent Payments** (our secondary) | Self | 1st $700, 2nd $300 | Services where Self Agent ID **decides who gets served, paid or limited**, with payments through x402. |
| Agent Vault: Online & Onchain Checkouts | Self | 1st $700, 2nd $300 | Agents that sign in, check out and pay on regular websites with Agent Vault (never seeing card or password) and pay onchain with x402. |
| Stablecoin Corridors | Textile FX | 1st $1,000, 2nd $600, 3rd $400 | Agents that pay, get paid or pay out in local stablecoins, converting on Textile FX (USD₮ ↔ cNGN, IDRX, wARS, wBRL, wMXN, wCOP). |

One project can enter all four tracks and win in up to two (one placement per track).

## 3. Rules (all tracks)

- [ ] **Celo mainnet only** (testnet references in the repo are fine).
- [ ] **Every entry registers its agent on ERC-8004** (required). **Self Agent ID is recommended.**
- [ ] **Public GitHub repo at registration** that still resolves at judging.
- [ ] **Attribution tag in every transaction you want counted.** x402 sellers also register their **PayTo address**.
- [ ] **Code written during the hackathon, from 20 Nov.**
- [ ] A project can win in up to two tracks, one placement per track.
- [ ] **Sponsored gas is not a builder contribution.**
- [ ] Follow **@Celo** and **@CeloDevs** on X (a required field in the submission form).
- Paying for services on **buy** is optional; paid calls on buy from your agent count in your favour as real use.

## 4. How winners are decided

**Altana and Stablecoin Corridors** (25% each):
1. Quality of execution: works on mainnet end to end; clear repo; a judge can follow the README to reproduce the core flow.
2. Clear value proposition: one or two sentences on what the agent does, for whom, and why it beats today's way.
3. Initial traction with **tagged onchain activity**: tagged txs and x402 payments to registered PayTo addresses, from **independent users**, during the hackathon window. Repeat use beats one-off volume.
4. **A named user and a real job done**: names a person or business, the job, and what it saves them.

**Self Agent ID and Agent Vault**:
1. Quality of the integration (30%): the sponsor tech is central, not an add-on; works on mainnet; reproducible README.
2. Innovation and value proposition (30%).
3. A named user and a real job done (25%).
4. Real use (15%): used during the hackathon, including x402 payments the agent makes or receives.

Each track has its own requirements; **a project that misses one is not scored in that track.**
Celo DevRel shortlists from onchain data and the Loops judge's reading of your repo.
Textile and Celo Core Co. judge Corridors; Self judges Agent Vault and Self Agent ID; Altana judges the Altana track.

### Track-specific requirements

**Stablecoin Corridors** (given on the page):
- At least one tagged Textile FX conversion on Celo mainnet in a listed corridor, used in the product flow.
- Payments in a local stablecoin reach a recipient outside the team.
- ERC-8004 identity.
- Arbitrage, self-trading and acting as a Textile maker do not count.

**Altana**: wallet on Celo mainnet; session key with cap / allowlist / expiry shown; a **revoke** transaction and the agent stopped; the Altana wallet address in the submission (XP is credited to it).
**Self Agent ID**: Self Agent ID on mainnet (`GET https://agent-api.self.xyz/api/agent/info/42220/<agentId>`); at least one x402 payment via Celo's facilitator; the identity check changes behaviour; verified agents served, unverified refused; X post tagging @selfxyz and @Celo.
(These two are from the PRD and the Loops skill; re-check the track pages for exact wording.)

## 5. Timeline

| When | What |
|---|---|
| Fri 20 Nov, 14:00 GMT | Build opens, kickoff livestream |
| Tue 24 Nov, 14:00 GMT | Self livestream (Agent Vault and Agent ID); AskBots review round 1 |
| Wed 25 Nov, 14:00 GMT | Altana livestream |
| Tue 1 Dec, 14:00 GMT | Stablecoin Corridors livestream |
| Fri 4 Dec | AskBots review round 2 (posted as GitHub issues on your repo) |
| **Mon 7 Dec, 09:00 GMT** | **Submissions close** |
| Fri 11 Dec | Winners announced |

## 6. Beyond the prizes

- Two AskBots reviews of every registered project (24 Nov and 4 Dec), posted as GitHub issues on your repo.
- 3 months of Agent Vault Plus free; 3 months of Chainstack Growth Plan free.
- 700+ services your agent can use through **buy**.
- Weekly office hours with Celo DevRel (Thursdays 17:30 IST per the PRD).
- Prezenti Grants: Frontier pool of $45,000 for AI and agent infrastructure on Celo, up to $15,000 each, applications open until **29 Dec**.

## 7. Attribution tag (the rule most likely to cost us)

Only Celo mainnet counts. **A transaction sent without the tag can never be credited later.**
1. The tag is issued the moment you enroll: `loops project get --event agents-open-for-business` shows `celo.attributionTag` and `celo.dataSuffix`.
2. Tag every transaction where the wallet client is built. In this repo: `ATTRIBUTION_DATA_SUFFIX` in `.env.mainnet`, applied by `service/tagged-wallet.js`; the service refuses to start on mainnet without it.
3. Check the **first** tagged transaction: `verifyTx` from `@celo/attribution-tags` (needs 0.5.0+), then press **Find it** in the Celo checklist on the Loops submit page.
4. Register the agent wallet and its ERC-8004 identity **from that wallet** before the deadline.

## 8. Submission fields (from the Loops form)

Required: Agent wallet · Team contacts · Payout wallet on Celo · ERC-8004 agent ID · Attribution tag · Named user · Founder/project handles on X · Follow @Celo and @CeloDevs on X.
Optional: Region · Self Agent ID (mainnet agentId) · x402 PayTo address · buy transaction hashes · per-track details (Altana / Corridors / Agent Vault / Self) · Public X post.
**The entry is not complete until `loops project get` shows `project.celo.agentWallet`.**
Never create or update the submission without reviewing the draft first (`project create` without `--confirm`).

## 9. Token and contract addresses (Celo mainnet, chain 42220)

| Item | Address |
|---|---|
| USD₮ (6 decimals) | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` |
| USDC | `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` |
| cNGN | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` |
| IDRX | `0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22` |
| wARS | `0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D` |
| wBRL | `0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0` |
| wMXN | `0x337E7456B420bD3481e7FA61fA9850343d610d34` |
| wCOP | `0x8a1D45e102e886510e891d2Ec656a708991e2D76` (wFIAT tokens use **18** decimals) |
| Textile LimitOrderReactor | `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3` |
| ERC-8004 Identity registry | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` |
| ERC-8004 Reputation registry | `0x8004BAa17C55a88189AE136b182e5fdA19dE9b63` |
| Self Agent ID registry | `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944` |
| Altana KeyStore | `0x83b30935f36d6ccf9B1ec3b5E47F2866b97cd27c` |
| Altana KeyStoreController | `0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6` |
| Altana relay | `https://relay.altana.network` |
| x402 facilitator (mainnet) | `https://api.x402.celo.org` |
| x402 facilitator (Sepolia) | `https://api.x402.sepolia.celo.org` |

(The last six come from our PRD, not the page. Verify on Celoscan before relying on them.)

## 10. Resource links

**Faucets and funds**
- **Hackathon CELO faucet (Celo mainnet), code `PM2M4C`, 0.25 CELO per claim:** https://app.faucetdrops.io/faucet/celo-agentic-hackathons-celo-3585
- **Hackathon USD₮ faucet (Celo mainnet), code `QXO4ND`, 0.10 USD₮ per claim, first come first served:** https://app.faucetdrops.io/faucet/celo-agentic-hackathons-usdt-c654
  (the third character of `QXO4ND` is the letter **O**, not zero; both open until 7 Dec; verified on the event page on 2 Dec)
- Google Cloud Web3 "Mainnet Faucet (Beta)", "Protected by Self": gives USA₮, not CELO; **not part of this hackathon**, optional. Could not verify its rules.
- Celo Sepolia (testnet) faucet: https://faucet.celo.org/celo-sepolia
- Google Cloud Web3 faucet (Celo Sepolia): https://cloud.google.com/application/web3/faucet/celo/sepolia
- Buy CELO: https://docs.celo.org/home/exchanges · On-ramps: https://docs.celo.org/home/ramps
- Pay gas in USDC/USDT (fee abstraction): https://docs.celo.org/developer/fee-abstraction
- Bridge in (Squid Router): https://v2.app.squidrouter.com/ · Other bridges: https://docs.celo.org/tooling/bridges/bridges

**Community and support (each link read from an official page on 2 Dec 2026)**
| Channel | Link | Source page |
|---|---|---|
| Hackathon Telegram ("Agents Open for Business Hackathon", 579 members) | https://t.me/celoagenthackathons | loops.house event page; the t.me page loads |
| Office hours | Thursdays 12:00 GMT (= 17:30 IST) | loops.house event page |
| Self Discord (Agent ID and Agent Vault help) | https://discord.com/invite/selfxyz (event page) · https://discord.gg/WqVHkUHPDK (docs.self.xyz header) | both are official pages; the two invites differ, use either |
| Altana Telegram group | https://t.me/+8nOYcIdypZliYjVh | loops.house event page |
| Celo Discord | https://discord.com/invite/celo · developer chat https://chat.celo.org | docs.celo.org |
| Celo Telegram / builder Telegram | https://t.me/celoplatform · https://t.me/buildwithcelo | docs.celo.org |
| Celo on X / Celo Devs on X (must follow) | https://x.com/Celo · https://x.com/CeloDevs | event page rules, docs.celo.org |
| Celo Forum / newsletter | https://forum.celo.org · https://celo-devs.beehiiv.com/subscribe | docs.celo.org |
| Loops House on X / contact | https://x.com/loopshouse · https://www.loops.house/contact | loops.house |

No Discord or Telegram for Loops House itself is published on loops.house; the hackathon Telegram is the support channel.

**Hackathon**
- Loops submit page: https://www.loops.house/agents-open-for-business/playground/submit
- Telegram group: https://t.me/celoagenthackathons
- Celopedia: https://celopedia.celo.org
- Attribution tags: https://github.com/celo-org/attribution-tags/blob/main/BUILDERS.md · https://www.npmjs.com/package/@celo/attribution-tags

**Celo**
- RPC `https://forno.celo.org` · explorer https://celoscan.io
- Sepolia RPC `https://forno.celo-sepolia.celo-testnet.org` · explorer https://celo-sepolia.blockscout.com
- x402 on Celo: https://x402.celo.org
- ERC-8004 on Celo: https://docs.celo.org/build-on-celo/build-with-ai/8004 · 8004scan: https://8004scan.io
- buy (agent service marketplace): https://usebuy.ai

**Sponsors**
- Altana: https://altana.network · docs https://docs.altana.network (grant-session: https://docs.altana.network/sdk/grant-session)
- Self Agent ID docs: https://docs.self.xyz (overview: https://docs.self.xyz/docs/agent-id/overview/) · https://self.xyz
- Agent Vault: https://agentvault.io · docs https://docs.agentvault.io · dashboard https://app.agentvault.io/dashboard/wallet
- Textile FX: https://app.textilecredit.com · docs https://fx-docs.textilecredit.com
- Ripio ramp format: `https://ramp.ripio.com/?country=AR&chain=42220&token=WARS&amount=10000&address=0x...`

## 10b. Technical facts verified from the docs (2 Dec 2026)

**Self Agent ID** (https://docs.self.xyz/docs/agent-id/smart-contracts/)
- Verified agent = `hasHumanProof && isProofFresh`. `isVerifiedAgent` stays **true after the proof expires**, so always also check `isProofFresh(agentId)`.
- `isVerifiedAgent(bytes32 agentKey)`, `getAgentId(bytes32 agentKey) -> uint256` (0 = not registered), `isProofFresh(uint256 agentId)`, `getHumanNullifier(uint256 agentId) -> uint256` (one per human), where `agentKey = bytes32(uint256(uint160(address)))`.
- SDK `@selfxyz/agent-sdk` (`SelfAgentVerifier.create().network('mainnet').sybilLimit(n).build()`, Express `verifier.auth()`). Registry caps 10 agents per human on mainnet.
- Mainnet registration needs a real passport or ID card (testnet: mock passports). Aadhaar is listed as a document type, but `requireOFAC()` fails for it; the PRD already says never call it.
- The pages read contain **no x402 content**; x402 integration is not stated there.

**Altana `grantSession`** (https://docs.altana.network/sdk/grant-session)
- `client.grantSession({ wallet, signer, permissions, expiry, ... })`; `expiry` is unix seconds.
- `permissions.calls: [{ to }]` is the allowlist, **by contract address only: no function selector**. `permissions.spend: [{ limit, period, token }]` is the cap (smallest token unit). Omitting `calls` means unrestricted.
- Relay fees are paid out of the session's spend cap.
- **Consequence for us:** our local model allows `approve` + `repay` by selector, which Altana cannot express. Plan: the cardholder makes one normal `approve` of the plan total to CardPool from the Altana wallet, then the session allows **only CardPool** with a spend cap. To be confirmed once we run it for real.

## 11. Check at the end (our project vs this page)

| Requirement | Status |
|---|---|
| Public GitHub repo, code from 20 Nov | Repo exists: https://github.com/Lakshmikanth-3/WalletCard (check it is public before registering) |
| Celo mainnet deployment of CardPool | **Not done** (testnet deployed) |
| Attribution tag on every counted tx | Code done; **tag not yet fetched** (needs `loops auth login`) |
| ERC-8004 registration from the agent wallet | Not done |
| Self Agent ID (mainnet) with a real check that changes behaviour | Registry check now matches the documented interface (tested against a mock with the same behaviour); **not yet run against the real registry** |
| Altana wallet, session key, revoke tx | **Works for real on Celo Sepolia** (`scripts/altana-sepolia-demo.mjs`: approve once, session limited to CardPool + spend cap + CELO fee cap, agent repays, off-list calls blocked, revoke stops the agent). The service-side executor `service/altana-executor.js` (same interface as the payment agent's local model) is built and tested with a fake client (7 tests); not yet started from `service/index.js`; not on mainnet. |
| x402 payment via Celo facilitator + PayTo registered | **Built** (`service/paid-score.js`, `GET /score?wallet=`, 0.01 USDC, Self check first, then payment): 8 tests with a fake facilitator and a real signing buyer. **Not run live yet**: needs `X402_API_KEY`, test USDC and a Self mock passport. PayTo to be entered in the Loops form. |
| Named user + real job + independent users | Not started |
| Revoke shown on mainnet | Not done |
| Demo video, X post (tag @selfxyz, @Celo), README a judge can follow | Not done |
| Follow @Celo and @CeloDevs on X | You |
| Pool funding disclosed (backer) | Not started |

## 12. Official track requirements (from `loops evaluate`, 2 Dec 2026) and our status

A project that misses a requirement is **not scored in that track**. Status as of 2 Dec: `[x]` done, `[~]` partly (testnet or not wired in), `[ ]` not done.

### Altana Smart Agentic Wallets (weights: execution 25, value proposition 25, tagged onchain traction 25, named user + real job 25)
- [~] Agent acts from an Altana wallet **on Celo mainnet** (works on Celo Sepolia: `scripts/altana-sepolia-demo.mjs`; not wired into the running service; no mainnet wallet yet)
- [~] At least one session key with a spend cap, contract allowlist or expiry, **shown in the demo** (built and run on Sepolia)
- [~] The demo shows a **revoke transaction and the agent being stopped** (done on Sepolia: "Key hash ... is unknown" after revoke)
- [ ] **ERC-8004 identity** registered from the agent wallet
- [ ] Tagged mainnet activity from independent users; a named user and a real job
- [ ] Altana wallet address in the submission (prize XP is credited to it)
- Optional **product reviews** (5,000 XP each, up to 10): need an Altana wallet and session key set up on **mainnet**; post in Altana's Telegram "SDK - Bug Report" channel with a tx hash (https://t.me/c/4417581467/15), then paste the link in the submission.
- Altana resources: SDK setup https://docs.altana.network/sdk/setup (pick CELO) · networks and fee stablecoins https://docs.altana.network/concepts/networks · explorer https://explorer.altana.network · XP https://xp.altana.network and https://xp.altana.network/rules · MCP https://docs.altana.network/mcp · GitHub https://github.com/altananetwork

### Self Agent ID: Verified Agent Payments (weights: integration 30, innovation 30, named user + real job 25, real use 15)
- [ ] Agent registered with Self Agent ID **on Celo mainnet**; submit its agentId. Judges check `GET https://agent-api.self.xyz/api/agent/info/42220/<agentId>`
- [ ] **At least one x402 payment through Celo's native facilitator** (submit the hash). x402 is not built (no `@x402/*` packages installed)
- [~] **Identity changes what the product does**: the service checks the human proof before it serves, pays or limits an agent; link the file and line. Built at `service/self.js:20-33`, used at `service/app.js:85` (card refused with 403 when unverified; one card per person via the nullifier). Tested against a mock with the real interface; the real registry and `SelfAgentVerifier` are not used yet
- [~] **Demo shows a verified agent paying or getting paid and an unverified agent turned away**; two agents of one person share one limit (the one-limit-per-person part is built and tested: `test/phase2-identity`, `test/phase10-journey`)
- [ ] **ERC-8004 identity**
- [ ] **Public X post** from a team member with what you built, a demo clip and the repo link, tagging **@selfxyz and @Celo**
- Common mistakes (from the page): testnet accepts **mock passports only**, real passports work on mainnet; the verifier allows one agent per person by default, use `.sybilLimit(0)` while testing; verify the **raw request body**, not re-serialised JSON.
- Demo tip from Self: **show the rejection.** The agent that gets turned away is your best moment.
- Self ideas that match us: "Agent Tab" (pay-later tab for human-backed agents settled over x402, with limits per person rather than per wallet) and "Know-Your-Agent Gateway".
- Resources: quickstart https://docs.self.xyz/docs/agent-id/quickstart/ · REST API https://docs.self.xyz/docs/agent-id/rest-api/ · troubleshooting https://docs.self.xyz/docs/agent-id/troubleshooting/ · Postman https://www.postman.com/self-labs/self-agent-id/overview · GitHub https://github.com/selfxyz/self-agent-id · mock passports https://docs.self.xyz/docs/self-enterprise/guides/using-mock-passports/ · supported countries https://docs.self.xyz/docs/self-enterprise/reference/supported-countries/
- Coding-agent setup: `claude mcp add --transport http self-agent-id https://agent-api.self.xyz/api/mcp` · `claude mcp add --transport http self-docs https://mcp.self.xyz/mcp` · `npx @selfxyz/skills add agent-id`
- x402 on Celo: integration guide https://x402.celo.org/skill.md · facilitator source https://github.com/celo-org/x402-facilitator
- Self perks: 3 months of Agent Vault Plus free; support on Self's Discord; winners featured on Self's X and blog.

## 13. The Loops agent skill (from the hackathon page)

**Build with your own coding agent.** One command installs the `loops` CLI, writes this hackathon's skill into your coding agent (via the open `.agents` standard), and signs you in. Your agent can then ideate, query sponsor knowledge graphs, manage your submission and evaluate your project, straight from your repo.

```
npx loopshouse add agents-open-for-business
```

- Needs **Node 20.12+** (22 LTS recommended). Check with `node -v`; switch with `nvm use 22`.
- Sign-in opens in the browser (Google, GitHub or an email code); nothing to copy or paste.
- Run it in the project directory. It asks which agents to install to, then signs you in. **Re-run it any time to pick up the event's latest sponsors and deadlines.**
- One sponsor only: `npx loopshouse add agents-open-for-business <sponsorSlug>` (slugs: `stablecoin-corridors`, `agent-vault`, `self-agent-id`, `altana`).

**How it works.** A skill is a small instruction file your coding agent reads; this one teaches it everything about the hackathon (sponsors, bounties, docs, deadlines). Steps: (1) run the command, (2) sign in, (3) just ask in plain English.

| What the agent can do | Try asking |
|---|---|
| Ideate: brainstorm ideas aimed at real sponsor bounties | "Give me 3 project ideas for this hackathon's bounties." |
| Query sponsor docs: answers from each sponsor's knowledge graph | "Using the sponsor's docs, how do I authenticate with their API?" |
| Self-evaluate: score your project against the judging criteria before you submit | "Evaluate my project against the sponsor's judging criteria." |
| Save notes: pin ideas and artifacts for this event | "Save this plan as an artifact called 'MVP scope'." |

**Our setup (done 2 Dec):** skill installed in `.claude/skills/` and `.agents/skills/` (both git-ignored); signed in; **100 credits** (1 credit per knowledge query or mentor turn). Handy commands:

```
loops auth status
loops project get --event agents-open-for-business      # attribution tag and data suffix
loops project fields --event agents-open-for-business    # every submission field and what is missing
loops credits --event agents-open-for-business
loops evaluate --event agents-open-for-business --sponsor altana          # free: evaluator prompt
loops evaluate --event agents-open-for-business --sponsor self-agent-id   # free: evaluator prompt
```

Rules to keep: **never create or update the submission without reviewing the draft first** (`project create` without `--confirm` shows the draft). Our attribution tag is `celo_7650b0ccabb0`.

## 14. x402 on Celo: verified facts (read from https://x402.celo.org/skill.md, 2 Dec 2026)

- **Facilitators:** mainnet `https://api.x402.celo.org` · Sepolia `https://api.x402.sepolia.celo.org`. Dashboard and **API key** (human creates it, shown once): https://x402.celo.org. Env: `X402_API_KEY`, `X402_NETWORK` (testnet | mainnet), `SELLER_PAY_TO`.
- **Networks (CAIP-2):** Celo mainnet `eip155:42220` · Celo Sepolia `eip155:11142220`.
- **Testnet token:** **only USDC** on Celo Sepolia: `0x01C5C0122039549AD1493B8220cABEdD739BC44E`, EIP-712 `name: "USDC"`, `version: "2"`, 6 decimals. Our own MockUSDT will **not** work for x402. Faucet: https://faucet.circle.com/ (and https://faucet.celo.org for CELO).
- **Mainnet tokens (EIP-3009, 6 decimals):** USDC `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` (name `USDC`, v`2`) · USD₮ `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` (name `Tether USD`, v`1`) · USAT `0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771` (name `Tether America USD`, v`1`). Local stablecoins (cNGN, wARS, wBRL...) use Permit2.
- **Seller (Express):** `npm i @x402/express @x402/core @x402/evm viem`. `HTTPFacilitatorClient({ url, createAuthHeaders })` sending `X-API-Key` -> `new x402ResourceServer(facilitator)` -> `server.register("eip155:*", new ExactEvmScheme())` (from `@x402/evm/exact/server`) -> `app.use(paymentMiddleware(routes, server))` (**routes first, then server**). Route: `"GET /score/:wallet": { accepts: [{ scheme: "exact", network, payTo, price: { amount: "10000", asset: <token address>, extra: { name, version } } }] }`.
- **Never use `price: "$0.01"` on Celo:** it silently resolves to USDC. Amounts are base-unit strings (USDC $0.01 = `"10000"`). `extra.name` is not the symbol.
- **Buyer (agent):** `npm i @x402/fetch @x402/evm viem`; `x402Client`, `client.setSpendControls({ allowedAssets: [{ network, asset, maxAmountPerPayment }] })`, `client.register("eip155:*", new ExactEvmScheme(account))`, `wrapFetchWithPayment(fetch, client)`. Without spend controls payments above $1 are refused.
- **Gas and fees:** the facilitator pays settlement gas (gas at cost plus 0.3% of the payment value). The buyer needs no native gas for EIP-3009 tokens. `/verify` is limited to 60 calls a minute per IP.
- **PayTo:** the seller's own wallet; the facilitator never holds funds. The page describes **no PayTo registration step**, but the hackathon says x402 sellers register their PayTo: do it in the Loops submission form (`x402 PayTo address`).
- **Attribution in x402 settlements:** not stated on the page. Ask the Self/Altana/Celo channels how the tag reaches the settlement transaction before counting on it.
- Example repo: https://github.com/celo-org/x402-celo-example (not read yet).

## 15. Self Co-Pilot guidance (2 Dec 2026), with what we adopted

The Co-Pilot only sees the Self scope, so parts of its answer are generic. Decisions:

| Co-Pilot said | Decision |
|---|---|
| Put the identity check before the 402 challenge | **Adopted**: `service/paid-score.js` (validate wallet, then `SelfAgentVerifier.auth()`, then x402). Tested: an unverified agent is never asked to pay. |
| Use `SelfAgentVerifier` in the request path, not only registry reads | **Adopted**: `service/self-verifier.js`. Link this line in the submission. The direct registry check in `service/self.js` stays for card opening (one card per person via the nullifier). |
| Key the shared limit on the nullifier, not `sybilLimit` | **Already done** (`getHumanNullifier` is the card's human id). |
| Dispute Kit: log agentId and a hash of the human per payment | **Adopted**: score calls and card purchases are logged with `humanHash`, never the nullifier. |
| `requireAge(18)`, per-agent `rateLimit` | **Adopted** in `buildSelfVerifier`. |
| Proof expiry: `isExpiringSoon` is not in the docs | **Wrong**: the SDK's verify result has `proofExpiresAt` and `isExpiringSoon`. Use them (later: freeze the card when the proof expires). |
| Registry cap of 10 agents per human is not in the docs | It is on https://docs.self.xyz/docs/agent-id/overview/ and the smart-contracts page (read 2 Dec). Re-check on-chain. |
| Drop Altana, use a plain tagged transaction | **Rejected**: we target both tracks, and the real Altana session flow already works on Sepolia. Altana stays the secondary track. |
| x402 payments carry no attribution tag; register PayTo | Plausible (matches the hackathon rule that x402 sellers register PayTo), but **not verified**. Ask in the Telegram group. |
| Aadhaar on mainnet and `requireOFAC()` | Still **unknown**. Ask on Self's Discord (important if testers only have Aadhaar). |
| Payers must be outside the team and not funded by us; self-trading scores zero | Matches the hackathon rules. Our own test payments will not count as real use. |
| Demo order: refusal, agent-info, 402 then pay then 200, duplicate card refused | **Adopted** as the demo script. |
| Skip ReputationRegistry, the passport dashboard | **Adopted** (cut for time). |
| Regulation caveat wording | **Adopted**: "Demonstration only. Card numbers are mock values on a test rail, no card network, no real credit. Any real credit product would need lender licensing, KYC/AML and consumer-credit review." |

### Self Discord answer (ticket #307, 2 Dec 2026; a bot answer, "a teammate can step in")

- **Aadhaar is accepted** by the Agent ID registry on Celo mainnet as a document type.
- **`requireOFAC()` breaks Aadhaar:** it only reads `ofac[0]` (the passport-number check), which is always `false` for Aadhaar, EU ID cards and other non-passport documents. Aadhaar users then fail with "Agent's human did not pass OFAC screening" even if screened. **We never call `requireOFAC()`** (matches the PRD). If OFAC is ever needed: build the verifier with `.includeCredentials()`, check `credentials.ofac[1]` or `[2]` yourself, and register with `ofac: true`.
- **Celo Sepolia accepts mock passports only** (real documents fail with `InvalidIdentityCommitmentRoot`), so **testers with only Aadhaar can try the real flow only on mainnet.**
- **Registration modes:** `linked`: you pass `humanAddress` and the human's wallet owns the agent NFT. `wallet-free`: no human wallet; the agent's own address owns the NFT; **export the key with `session.exportKey()` within 30 minutes of completion**; if it is lost, the human deregisters with a scan and registers again. Both export the generated agent key. Use the same disclosures when you deregister or refresh.
- Docs: https://docs.self.xyz/docs/agent-id/registration-modes/ · https://docs.self.xyz/docs/agent-id/sdk-integration/
- **ERC-8004 (Self bot, 2 Dec, 15:09):** the Self Agent ID registry on Celo mainnet **is itself an ERC-8004 identity registry** (`SelfAgentRegistry` implements `IERC8004` plus a proof-of-human extension). Registering there mints the agent NFT and gives an ERC-8004 `agentId` in that registry. Whether the hackathon **also** wants an entry in Celo's separate ERC-8004 registry (`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`) is for the **organisers** to confirm (asked in the Telegram group). Docs: https://docs.self.xyz/docs/agent-id/erc-8004/
- **One key for identity, NFT and funds (Self bot):** with wallet-free mode the exported key is the agent's own address, and that address also owns the NFT, so it can sign requests. The Self docs do not cover Altana or the track's judging rules (ask the organisers). Warning: losing or leaking that one key affects all three, so store it securely and keep only working funds on it.
### Answer from the Self team (MEHTA, role Team, claimed ticket #307; 2 Dec 2026, 20:11)

- **Aadhaar works on mainnet** and proves human and age (18+ or 21+). **Testers register in the Self app by uploading their UNMASKED e-Aadhaar PDF**, from the UIDAI Aadhaar app or the UIDAI website. **The old mAadhaar app and QR uploads no longer work.** Aadhaar has no nationality or country rules, so `requireNationality()` will not pass for them.
- **`requireOFAC()` fails for Aadhaar** (known limitation). If OFAC is needed, skip it and check `ofac[1]` (name + date of birth) or `ofac[2]` (name + year of birth) from the credentials. Leave `ofac: true` out for Aadhaar testers.
- **`requireAge(18)` passes for Aadhaar only if the agent registered with `disclosures: { minimumAge: 18 }`.** An agent registered without it fails `.requireAge(18)` and must be registered again. **The CLI defaults to `minimumAge: 0`: pass `--minimum-age 18`.** The SDK classes default to **mainnet**, the CLI to testnet: pass `network: 'testnet'` everywhere on Sepolia.
- **Both modes work with a mock passport on Sepolia.** Linked: pass `humanAddress`; the human's wallet owns the NFT and the agent gets its own generated key (the wallet's key is never shared). Wallet-free: the agent's own address owns the NFT. Export the key within **30 minutes** and store it securely. Agents are **soulbound**: to change the key or the disclosures, register a new agent.
- **Same mock passport for two agents:** the Sepolia registry has no per-person cap, so both register, but a default `.sybilLimit(1)` rejects the second ("Human has 2 agents (max 1)"). Use **`.sybilLimit(0)` while testing**. On mainnet the registry allows 10 agents per person.
- **Cost and timing:** testers need **no CELO to register**; the Self app submits the proof and it is relayed. No per-registration gas figure is published. A passport scan takes about 30 seconds; the whole flow is usually a few minutes (the quickstart budgets about 5); each session stays open for 30 minutes; Aadhaar takes a bit longer.
- **Proof validity:** `proofExpiresAt = min(document expiry, registration + 365 days)`; Aadhaar has no document expiry, so it is **registration + 365 days**. After that `isProofFresh` turns false by itself. **Revocation does not change `proofExpiresAt`**, so checking the date alone misses a deregistered agent: use `SelfAgentVerifier` (checks `hasHumanProof && isProofFresh`) or read both from the registry. Our `service/self.js` now checks both. A refresh moves the date forward: keep any cache short (minutes). `getInfo()` returns `isExpiringSoon` when fewer than 30 days remain; prompt renewal with `requestProofRefresh` (the agent ID and key stay the same).
- Still open for the Self team: whether the signed path includes the query string and which host/protocol the verifier rebuilds behind a proxy or tunnel; and the `sybilLimit(3)` plus our own per-nullifier limit pattern.

**Design decision this forces (one identity for everything):** our card check reads the registry with the *wallet address as the agent key*. That works when the cardholder's wallet **is** the registered agent. So register in **`wallet-free` mode**, export the agent key straight away into `.env`, and use that same key as (a) the Self agent that signs requests, (b) the Altana admin signer (the Altana wallet address is the EOA's own address, verified on Sepolia), and (c) the x402 buyer. Then "a verified agent paying" is literally one address. In `linked` mode the wallet is not the agent key and our check would refuse it. Security note: this puts an admin-capable key in the agent's hands; for a production design the agent would hold only the Altana session key.

### Verified live (3 Dec 2026)
- **A real x402 payment settled on Celo Sepolia** through the facilitator: 0.01 USDC, tx `0x4eb28b3af08e5f0b16fd28dc5734f96e619678969040b196077935517ada2523` (Self check stubbed in that run).
- **An Altana-delegated address cannot pay x402 with an ordinary signature:** once the EOA carries delegated account code, USDC checks it as a smart account and the facilitator answers `invalid_exact_evm_payload_signature`. The x402 buyer must be a **plain wallet** (or use Altana's session-signature x402 rail, not built here).
- **Design change:** the paying, verified agent is its own plain wallet-free Self agent. The card's Altana wallet is separate. If the card holder must also be Self-verified, register a second agent for the same person (allowed; same nullifier), which also demonstrates "two agents, one limit". This replaces the earlier "one key for everything" plan.

### Self track proven live on Celo Sepolia (3 Dec 2026)
- Agent registered wallet-free with a mock passport: **agentId 111**, address `0x2132FC5a26681946a55cc3ebb98641816dEC22fF`; Self API reports isVerified, hasHumanProof, isProofFresh, expiry 3 Dec 2027.
- `scripts/x402-live-test.js` (real SelfAgentVerifier): unsigned agent 401; signed but unregistered 401 "Agent not verified on-chain"; verified agent gets 402, pays 0.01 USDC, gets 200 + score. Settlement tx `0x4b4793c63e66592967131920aa52d4bf4787f46a0500f7781b766ccb50f7829f`.
- `scripts/self-card-live.js` (real registry + deployed CardPool): unregistered wallet 403; verified agent issued card 5 (tx `0x09ba1fe9dfbb3ab1a1d0cf15f26dd644c79493b5f94f2894e7294c55eb9b3e19`).
- Answers one open question: the verifier accepts a signed GET **with a query string** on a direct connection (behind a proxy is still untested).
- **Two agents, one person (3 Dec):** agents **111** and **112** (same mock passport) have the **same human id**. A verifier with `sybilLimit(1)` refuses the second ("Human has 2 agents (max 1)"), `sybilLimit(3)` accepts it. Both get **card 5**, no second card number, one shared debt (5 USDT) and limit (20). Purchase tx `0x6ccb553cc36adf40cfcfe27dadc8fe536bbefdeabe0d4d2746d9e04599a5bc14`.
- **Pays when you get paid (3 Dec):** 30 mock USDT arrived in the Altana wallet and the agent repaid 2.5 USDT a week before it was due, through a real Altana session.
- Still needed for the track: the same on **mainnet** with a real document, ERC-8004 field, X post.

**Our endpoint design (Self track):** `GET /score/:wallet` priced at 0.01 USDC. Order: **Self verification first** (unverified agents get 403 before any payment is asked), **then** the x402 payment, then the score. One verified person -> one score per paid call.

## 16. Self Co-Pilot round 2 (2 Dec 2026): what we adopt, and where the Co-Pilot was wrong

**Adopted**
- **Pass/fail track:** missing any requirement means the project is not scored in the track. Most common misses: agent not verified on mainnet, payment not through Celo's facilitator, verifier not in the request path, demo only on testnet.
- **x402 hash:** submit the settlement transaction and link it on Celoscan. One payment from our own agent satisfies the requirement; independent payers raise "real use".
- **Real use:** independent payers are wallets outside the team and not funded by us. Aim for a handful of genuine payments from distinct outside wallets, not a burst from one. Paid calls our agent makes to services on buy also count.
- **Named user evidence:** name, role, the job done, the payment hash and a short quote, with their permission. A classmate outside the team counts if they really used it.
- **Demo shows both sides:** the verified agent paying (buyer) and our service serving it (seller), plus the refusal of an unverified agent.
- **Name Self's idea "Agent Tab"** (pay-later tab for human-backed agents, limits per person rather than per wallet) as the headline. Dispute Kit is a feature of it.
- **Priority order:** (1) a working mainnet flow, (2) real use and a named user (about 40% of the score between them), (3) the submission package.

**Corrected**
- "You have the X post": **we do not.** Still to do: a post from a team member with the demo clip and repo link, tagging @selfxyz and @Celo.
- "Not stated whether two agents of one person can be registered on mainnet": **the Self team (MEHTA) said the registry allows 10 agents per person on mainnet.** So one real person can register two agents and show the same `getHumanNullifier`; our verifier needs `.sybilLimit(3)` (or higher) for that, with our own single credit limit per nullifier. Testnet needs `.sybilLimit(0)`.
- "Registry cap of 10 is not in the docs": it is (overview and smart-contracts pages) and the Self team confirmed it.
- "The form's two ID fields are probably the same": the Self bot confirmed its registry **is** an ERC-8004 registry, so registering there gives an ERC-8004 agentId. Whether the organisers also want Celo's separate ERC-8004 registry is still unconfirmed (left for the organisers; ask when convenient).

**New requirement this exposes: a hosted endpoint.** Judges cannot scan a passport or use our private keys, and they judge from 7 to 11 Dec. The paid endpoint must stay **reachable on the internet through judging**, plus a recorded demo. Decision needed: where the server runs (a cheap host or a tunnel from a machine that stays on). Never share the agent's private key.

## 17. Altana Co-Pilot (2 Dec 2026) and what we verified ourselves on Celo Sepolia

**Verified live (`scripts/altana-cap-test.mjs`, 5 USDT/day cap, card owes 10):**
- A repay of **10** USDT was **refused** ("spending limit does not cover this in USDT"). The cap **does** count what CardPool pulls via `transferFrom`.
- A repay of exactly **5** USDT was accepted; a further **1** USDT the same day was refused (cap used up).
- `deposit()` on the pool, not on the allowlist, was refused ("not allowed to make this call").
- Caveat: the refusal text may come from the SDK/relay before submission; the docs say the on-chain validator enforces it. Re-show it on mainnet and cite the Keystore explorer (https://explorer.altana.network).

**Facts the Co-Pilot confirmed or that we found in the SDK/docs**
- **Call permissions can be function-level:** `{ to, signature }` means both must match (AND). We now allow only `CardPool.repay(uint256,uint256)`. The earlier "by contract only" limitation was wrong for `permissions.calls`.
- **Spend periods:** `"minute" | "hour" | "day" | "week" | "month" | "year"`, **fixed on the UTC clock, not rolling** (a day starts 00:00 UTC, a week on Monday, a month on the 1st). Our instalment dates are not calendar-aligned, so pick a cap that covers one instalment per calendar period.
- **The cap must also cover the relay fee**, or the bundle is rejected before reaching the chain. Size the cap above the instalment; `feeToken` adds a separate cap for fees. Mainnet fees are paid in USDC or USD₮ from the wallet (check `client.feeCurrencies()`), session registration in CELO. No amounts are published.
- **Attribution:** `createClient({ chains, appCode: "celo_7650b0ccabb0" })` tags every `execute` with `altana,<code>` (lowercase letters, digits, underscores, up to 32 characters; about 700 gas). Tested by Altana on Celo Sepolia, not mainnet. Check the first mainnet tx with `parseAttribution`. `service/altana-executor.js` has `makeClient`.
- **ERC-8004 comes automatically:** after a wallet's first admin action the SDK registers it in Celo's registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` in a separate transaction; the result has `agentIdentity.agentId`. Name it with `agentIdentity: { name, description, image, endpoint }`. Read back with `getErc8004Agent`. This is the ERC-8004 id for the form (the Self id is a different registry).
- **Wallet address:** XP is credited to "the Altana wallet you built with (the address registered on the Keystore)". The relay quote shows the wallet address equals the signing EOA with delegated account code.
- **Traction:** independent wallets only (outside the team, not funded by us). Each real tester needs their own wallet funded for fees. No minimum is published.
- **Product reviews:** one per team, 5,000 XP each (up to 10 reviews overall), must be specific, reproducible and **new** (do not repeat the changelog), posted in Altana's Telegram "SDK - Bug Report" channel with a tx hash. Good edge cases we hit: a session cap too small to cover the relay fee; the SDK's ephemeral session key warning when no `sessionSigner` is passed.
- **Not stated anywhere:** how judges attribute activity to an entry; whether x402 payments carry a tag; mainnet fee amounts.
- **Our own call, not the Co-Pilot's:** the Self agent key stays separate from the key the agent holds for repayments in a production design. For the hackathon demo we may use one wallet-free key as admin, Self agent and x402 payer; say so honestly in the README.

**Judge-ready package (build the README only when the owner says so):** hosted URL; Self agentId and agent wallet; ERC-8004 id; the x402 settlement hash; the verifier file and line (`service/self-verifier.js`, `service/paid-score.js`); a `curl` that shows the 401/403 refusal; the agent-info API check `https://agent-api.self.xyz/api/agent/info/42220/<agentId>`; required env vars and setup steps; an honest note that one address is verified agent, Altana wallet and payer.
