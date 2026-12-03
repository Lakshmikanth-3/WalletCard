// LIVE on Celo Sepolia: identity decides who gets a card. Uses our real API code with the REAL Self
// registry and the deployed CardPool. An unregistered wallet is refused; the registered agent gets a card.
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

(async () => {
  const store = memoryStore();
  const app = createApp({
    pool, store, network: "celoSepolia",
    vault: createVault({ key: crypto.randomBytes(32), store }),
    checkSelf: makeSelfChecker({ registry: REGISTRY, runner: provider }),
    underwrite: async ({ poolAvailable }) => ({ score: 740, limit: Math.min(20, Math.floor(poolAvailable)), topFactors: [{ factor: "demo", text: "TESTNET DEMO SCORE" }] }),
  });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const apply = async (w) => {
    const r = await fetch(base + "/cards", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: w.address, name: "Test Agent", signature: await w.signMessage(openMessage(w.address)) }) });
    return { status: r.status, ...(await r.json()) };
  };

  const stranger = await apply(ethers.Wallet.createRandom());
  console.log("1. unregistered wallet applies ->", stranger.status, stranger.error || "");
  const mine = await apply(new ethers.Wallet(process.env.SELF_AGENT_KEY));
  console.log("2. verified agent applies      ->", mine.status, mine.error || `card ${mine.cardId}, limit ${mine.limit} USDT, issued ${mine.issued}${mine.tx ? "  tx https://celo-sepolia.blockscout.com/tx/" + mine.tx : ""}`);
  if (mine.cardDetails) console.log("   mock card number ends", mine.cardDetails.pan.slice(-4));
  server.close();
  process.exit(0);
})().catch((e) => { console.error("FAILED:", String(e.shortMessage || e.message).slice(0, 300)); process.exit(1); });
