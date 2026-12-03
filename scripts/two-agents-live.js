// LIVE on Celo Sepolia: two Self agents of the SAME person share ONE card, ONE limit and ONE debt.
// Needs SELF_AGENT_KEY and SELF_AGENT_KEY_2 (node scripts/self-register.mjs --second, same mock passport).
require("dns").setDefaultResultOrder("ipv4first");
require("dotenv").config();
const crypto = require("crypto");
const { ethers } = require("ethers");
const express = require("express");
const { SelfAgent } = require("@selfxyz/agent-sdk");
const { provider, pool } = require("../service/chain");
const { createApp, openMessage } = require("../service/app");
const { createVault } = require("../service/vault");
const { memoryStore } = require("../service/store");
const { makeSelfChecker } = require("../service/self");
const { buildSelfVerifier } = require("../service/self-verifier");

const REGISTRY = "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379";
const listen = (app) => new Promise((r) => { const s = app.listen(0, () => r(s)); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!process.env.SELF_AGENT_KEY_2) throw new Error("register the second agent first: node scripts/self-register.mjs --second");
  const [a1, a2] = [new ethers.Wallet(process.env.SELF_AGENT_KEY), new ethers.Wallet(process.env.SELF_AGENT_KEY_2)];
  const check = makeSelfChecker({ registry: REGISTRY, runner: provider });
  const [h1, h2] = [await check(a1.address), await check(a2.address)];
  console.log("agent", String(h1.agentId), a1.address, "| agent", String(h2.agentId), a2.address);
  console.log("1. same human id on both agents:", h1.verified && h2.verified && h1.humanId === h2.humanId ? "YES" : "NO");

  for (const limit of [1, 3]) {
    const app = express();
    app.get("/who", buildSelfVerifier({ network: "testnet", sybilLimit: limit }).auth(), (req, res) => res.json({ agentId: String(req.agent.agentId) }));
    const s = await listen(app);
    const url = `http://127.0.0.1:${s.address().port}/who`;
    const agent = new SelfAgent({ privateKey: process.env.SELF_AGENT_KEY_2, network: "testnet" });
    const r = await fetch(url, { headers: await agent.signRequest("GET", url) });
    console.log(`2. second agent, verifier sybilLimit(${limit}) ->`, r.status, (await r.text()).slice(0, 110));
    s.close();
  }

  const store = memoryStore();
  const api = createApp({
    pool, store, network: "celoSepolia",
    vault: createVault({ key: crypto.randomBytes(32), store }),
    checkSelf: check,
    underwrite: async ({ poolAvailable }) => ({ score: 740, limit: Math.min(20, Math.floor(poolAvailable)), topFactors: [] }),
  });
  const server = await listen(api);
  const base = `http://127.0.0.1:${server.address().port}`;
  const apply = async (w) => {
    const r = await fetch(base + "/cards", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: w.address, signature: await w.signMessage(openMessage(w.address)) }) });
    return { status: r.status, ...(await r.json()) };
  };
  const first = await apply(a1);
  console.log("3. agent one applies ->", first.status, first.error || `card ${first.cardId}, limit ${first.limit}`);
  const second = await apply(a2);
  console.log("4. agent two applies ->", second.status, second.error || `card ${second.cardId}, new card number issued: ${second.issued}`);
  if (first.cardId !== second.cardId) throw new Error("the two agents did not get the same card");

  const merchant = ethers.Wallet.createRandom().address;
  const tx = await pool.payFor(first.cardId, merchant, ethers.parseUnits("5", 6), ethers.id("two-agents"));
  await tx.wait();
  let c1, c2;
  for (let i = 0; i < 12; i++) {
    await sleep(2000);
    [c1, c2] = [await pool.cardOfWallet(a1.address), await pool.cardOfWallet(a2.address)];
    if ((await pool.cards(c1)).owed > 0n) break;
  }
  const card = await pool.cards(c1);
  console.log(`5. after a 5 USDT purchase: agent one sees card ${c1}, agent two sees card ${c2}; shared debt ${ethers.formatUnits(card.owed, 6)} USDT, shared limit ${ethers.formatUnits(card.limit, 6)}`);
  console.log("   tx https://celo-sepolia.blockscout.com/tx/" + tx.hash);
  server.close();
  process.exit(0);
})().catch((e) => { console.error("FAILED:", String(e.shortMessage || e.message).slice(0, 300)); process.exit(1); });
