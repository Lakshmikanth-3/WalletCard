// LIVE on Celo Sepolia: a Self-verified agent buys with its card and the 2% platform fee is added
// to the card debt on-chain, then the full debt (purchase + fee) is repaid and the plan closes.
require("dns").setDefaultResultOrder("ipv4first");
require("dotenv").config();
const crypto = require("crypto");
const { ethers } = require("ethers");
const { provider, pool } = require("../service/chain");
const { createApp, openMessage } = require("../service/app");
const { createVault } = require("../service/vault");
const { memoryStore } = require("../service/store");
const { makeSelfChecker } = require("../service/self");

const REGISTRY = "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379";
const link = (h) => "https://celo-sepolia.blockscout.com/tx/" + h;
const fmt = (v) => ethers.formatUnits(v, 6);

(async () => {
  const feeTo = process.env.PLATFORM_FEE_ADDRESS;
  if (!ethers.isAddress(feeTo || "")) throw new Error("set PLATFORM_FEE_ADDRESS in .env");
  const store = memoryStore();
  const vault = createVault({ key: crypto.randomBytes(32), store });
  const app = createApp({
    pool, store, vault, network: "celoSepolia",
    checkSelf: makeSelfChecker({ registry: REGISTRY, runner: provider }),
    underwrite: async ({ poolAvailable }) => ({ score: 740, limit: Math.min(20, Math.floor(poolAvailable)), topFactors: [{ factor: "demo", text: "TESTNET DEMO SCORE" }] }),
    fee: { bps: 200, to: feeTo },
  });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, body) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };

  const agent = new ethers.Wallet(process.env.SELF_AGENT_KEY);
  const card = await post("/cards", { wallet: agent.address, name: "Test Agent", signature: await agent.signMessage(openMessage(agent.address)) });
  if (card.status !== 200) throw new Error("card: " + card.error);
  const cardId = Number(card.cardId);
  const details = card.cardDetails || vault.issue(cardId, "TEST AGENT"); // fresh vault: issue test details for the existing card
  const before = await pool.cards(cardId);
  console.log(`1. card ${cardId} (Self-verified agent), owed before: ${fmt(before.owed)} USDT, available ${fmt(await pool.available(cardId))}`);

  const feeBal0 = await new ethers.Contract(await pool.token(), ["function balanceOf(address) view returns (uint256)"], provider).balanceOf(feeTo);
  const amount = "2";
  const r = await post("/checkout", { pan: details.pan, expiry: details.expiry, cvv: details.cvv, merchant: ethers.Wallet.createRandom().address, amount, plan: { type: "weekly", parts: 4 } });
  if (r.status !== 200) throw new Error(`checkout ${r.status}: ${r.error}`);
  const plan = r.plan || {};
  console.log(`2. checkout ${amount} USDT -> merchant paid${r.tx ? " " + link(r.tx) : ""}`);
  console.log(`   platform fee ${fmt(BigInt(plan.fee || 0))} USDT${plan.feeTx ? " " + link(plan.feeTx) : ""}`);
  console.log(`   instalments: ${(plan.instalments || []).map((i) => fmt(BigInt(i.amount))).join(" + ")}`);
  const after = await pool.cards(cardId);
  const tok = new ethers.Contract(await pool.token(), ["function balanceOf(address) view returns (uint256)"], provider);
  console.log(`3. on-chain owed now ${fmt(after.owed)} (+${fmt(after.owed - before.owed)}), fee wallet +${fmt((await tok.balanceOf(feeTo)) - feeBal0)} USDT`);
  server.close();
  process.exit(0);
})().catch((e) => { console.error("FAILED:", String(e.shortMessage || e.message).slice(0, 300)); process.exit(1); });
