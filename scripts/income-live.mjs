// LIVE "pays when you get paid" on Celo SEPOLIA: a purchase with instalments not due for a week;
// money arrives in the wallet; the watcher sees it and the agent repays the next instalment early
// through a real Altana session.
import "dotenv/config";
import { createRequire } from "node:module";
import fs from "node:fs";
import dns from "node:dns";
import { ethers } from "ethers";
import * as sdk from "@altananetwork/sdk";

dns.setDefaultResultOrder("ipv4first");
const require = createRequire(import.meta.url);
const { createAutopay } = require("../service/autopay");
const { createIncomeWatcher } = require("../service/income-watcher");
const { buildPlan, dueDatesFor } = require("../service/plan");
const { memoryStore } = require("../service/store");

if ((process.env.NETWORK || "celoSepolia") !== "celoSepolia") throw new Error("testnet only");
const abi = (p) => JSON.parse(fs.readFileSync(`artifacts/contracts/${p}.json`, "utf8")).abi;
const provider = new ethers.JsonRpcProvider("https://forno.celo-sepolia.celo-testnet.org", 11142220, { staticNetwork: true });
const service = new ethers.Wallet(process.env.SERVICE_KEY, provider);
const deployer = new ethers.Wallet(process.env.DEPLOYER_KEY, provider);
const pool = new ethers.Contract(process.env.CARDPOOL_ADDRESS, abi("CardPool.sol/CardPool"), provider);
const token = new ethers.Contract(process.env.TOKEN_ADDRESS, abi("test/MockUSDT.sol/MockUSDT"), provider);
const CARD = 2n;
const U = (n) => ethers.parseUnits(String(n), 6);
const fmt = (v) => ethers.formatUnits(v, 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (read, ok, tries = 20) => { let v = await read(); for (let i = 0; i < tries && !ok(v); i++) { await sleep(2000); v = await read(); } return v; };
const owed = async () => (await pool.cards(CARD)).owed;

const start = await owed();
if (start === 0n) {
  const tx = await pool.connect(service).payFor(CARD, ethers.Wallet.createRandom().address, U(5), ethers.id("income-live"));
  await tx.wait();
}
const debt = await until(owed, (v) => v > 0n);
console.log("card 2 owes:", fmt(debt), "USDT; first instalment due in a week");

const now = Math.floor(Date.now() / 1000);
const choice = { type: "weekly", parts: 2 };
const store = memoryStore();
store.save({ purchases: [], plans: [{ id: 1, ...buildPlan({ cardId: Number(CARD), owed: debt, now, repaid: await pool.totalRepaid(CARD), dueDates: dueDatesFor(choice, now) }), choice }] });

const log = (m) => console.log("  [agent]", m);
const autopay = createAutopay({
  sdk, pool, token, store, adminKey: process.env.ALTANA_USER_KEY, sessionKey: ethers.Wallet.createRandom().privateKey,
  poolAbi: JSON.parse(pool.interface.formatJson()), tokenAbi: ["function approve(address,uint256) returns (bool)"],
  network: "testnet", appCode: "walletcard", periodOverride: "day", log,
});
await autopay.ensureSessions();
if (!store.load().plans[0].session) throw new Error("no session was set up");

const watcher = createIncomeWatcher({ provider, tokenAddress: process.env.TOKEN_ADDRESS, pool, store, onIncome: (id, a) => autopay.onIncome(id, a), log });
await watcher.poll(); // baseline
console.log("== a client pays 30 USDT into the wallet");
const mint = await token.connect(deployer).mint(autopay.wallet.address, U(30));
await mint.wait();
let seen = [];
for (let i = 0; i < 20 && !seen.length; i++) { await sleep(3000); seen = await watcher.poll(); }
const after = await until(owed, (v) => v < debt);
console.log("owed before:", fmt(debt), " owed after income:", fmt(after), "(one instalment repaid a week early)");
process.exit(after < debt ? 0 : 1);
