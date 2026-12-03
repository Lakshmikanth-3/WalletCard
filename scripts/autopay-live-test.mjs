// LIVE test of service/autopay.js on Celo SEPOLIA (testnet only), with the REAL Altana SDK:
// card 2 (holder = our Altana wallet) owes some mock USDT -> a plan with two instalments due soon ->
// the agent grants a limited session, then repays each instalment as it falls due.
import "dotenv/config";
import { createRequire } from "node:module";
import fs from "node:fs";
import { ethers } from "ethers";
import * as sdk from "@altananetwork/sdk";

const require = createRequire(import.meta.url);
const { createAutopay } = require("../service/autopay");
const { buildPlan } = require("../service/plan");
const { memoryStore } = require("../service/store");

if ((process.env.NETWORK || "celoSepolia") !== "celoSepolia") throw new Error("testnet only");
const abi = (p) => JSON.parse(fs.readFileSync(`artifacts/contracts/${p}.json`, "utf8")).abi;
const provider = new ethers.JsonRpcProvider("https://forno.celo-sepolia.celo-testnet.org");
const pool = new ethers.Contract(process.env.CARDPOOL_ADDRESS, abi("CardPool.sol/CardPool"), provider);
const token = new ethers.Contract(process.env.TOKEN_ADDRESS, abi("test/MockUSDT.sol/MockUSDT"), provider);
const CARD = 2n;
const fmt = (v) => ethers.formatUnits(v, 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fresh = async (want) => { let v = fmt((await pool.cards(CARD)).owed); for (let i = 0; i < 12 && v !== want; i++) { await sleep(1500); v = fmt((await pool.cards(CARD)).owed); } return v; };

const owed0 = (await pool.cards(CARD)).owed;
console.log("card 2 owes:", fmt(owed0), "USDT");
if (owed0 === 0n) throw new Error("card 2 owes nothing; add a purchase first");

const now = Math.floor(Date.now() / 1000);
const plan = { id: 1, ...buildPlan({ cardId: Number(CARD), owed: owed0, now, repaid: await pool.totalRepaid(CARD), dueDates: [now + 150, now + 240] }), choice: { type: "weekly", parts: 2 } };
const store = memoryStore();
store.save({ purchases: [], plans: [plan] });

const autopay = createAutopay({
  sdk, pool, token, store,
  adminKey: process.env.ALTANA_USER_KEY,
  sessionKey: ethers.Wallet.createRandom().privateKey, // fresh key: a revoked key can't be reused
  poolAbi: JSON.parse(pool.interface.formatJson()),
  tokenAbi: ["function approve(address,uint256) returns (bool)"],
  network: "testnet", appCode: "walletcard", periodOverride: "day", log: (m) => console.log("  [agent]", m),
});

console.log("== 1. the agent sets up the session (approve, then a limited grant)");
await autopay.ensureSessions();
console.log("session saved with the plan:", !!store.load().plans[0].session);

console.log("== 2. waiting for instalments to fall due; the agent repays them");
const end = Date.now() + 6 * 60 * 1000;
while (Date.now() < end) {
  await autopay.tick(Math.floor(Date.now() / 1000));
  const o = fmt((await pool.cards(CARD)).owed);
  console.log("  owed now:", o);
  if (o === "0.0") break;
  await sleep(15000);
}
console.log("final owed:", await fresh("0.0"), "(expected 0.0)");
console.log("instalments:", store.load().plans[0].instalments.map((i) => i.status).join(", "));
