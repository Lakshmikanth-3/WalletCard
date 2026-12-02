const { ethers, provider, pool, NET } = require("./chain");
const { createApp } = require("./app");
const { fileStore } = require("./store");
const { makeSelfChecker } = require("./self");
const { createVault } = require("./vault");
const { scoreWallet, fetchHistory } = require("./underwriting");
const { tick } = require("./scheduler");

const mode = process.env.SELF_MODE || "registry";
if (mode === "dev" && NET === "celo") throw new Error("SELF_MODE=dev is not allowed on mainnet");
const keyHex = process.env.VAULT_KEY || "";
if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) throw new Error("VAULT_KEY must be 64 hex chars (32 bytes). Generate: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"");

const store = fileStore();
const clock = () => Math.floor(Date.now() / 1000);
const vault = createVault({ key: Buffer.from(keyHex, "hex"), store, clock });
const checkSelf = makeSelfChecker({ mode, registry: process.env.SELF_REGISTRY, runner: provider });

// Repayment record for the score, taken from our own plans.
function repaymentStats(cardId) {
  const s = { onTime: 0, late: 0, missed: 0 };
  for (const p of store.load().plans || []) {
    if (p.cardId !== cardId) continue;
    for (const i of p.instalments) {
      if (i.status === "paid_on_time") s.onTime++;
      else if (i.status === "paid_late") s.late++;
      else if (i.status === "missed") s.missed++;
    }
  }
  return s;
}

// NOTE: scanning logs over RPC is slow. A full 6-month history needs an explorer/indexer API;
// LOOKBACK_BLOCKS bounds the scan until one is wired in.
async function readHistory(wallets) {
  const head = await provider.getBlockNumber();
  return fetchHistory({ provider, token: await pool.token(), wallets, fromBlock: Math.max(0, head - Number(process.env.LOOKBACK_BLOCKS || 2000000)), toBlock: head, chunk: 10000 });
}
const exclude = () => [process.env.CARDPOOL_ADDRESS].filter(Boolean);

const underwrite = async ({ wallets, poolAvailable }) =>
  scoreWallet({ history: await readHistory(wallets), now: clock(), ownWallets: wallets, exclude: exclude(), poolAvailable });

const rescore = async (cardId, { onTime }) => {
  const db = store.load();
  const wallets = (db.wallets || {})[cardId] || [];
  if (!wallets.length) return null;
  const r = scoreWallet({
    history: await readHistory(wallets),
    now: clock(),
    ownWallets: wallets,
    exclude: exclude(),
    repayment: { ...repaymentStats(cardId), onTime },
    poolAvailable: Number(ethers.formatUnits(await pool.idle(), 6)),
  });
  return ethers.parseUnits(String(r.limit), 6);
};

const notify = (alert) => console.log("ALERT", JSON.stringify(alert)); // Telegram/email goes here (F27)
const merchants = (process.env.MERCHANTS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const demo = Number(process.env.STATEMENT_PERIOD_SEC || 0); // >0 compresses weeks/months to this many seconds (demo mode, F23)
const periodOpts = demo ? { weekSec: demo, monthSec: demo * 4 } : {};

const app = createApp({ pool, store, vault, checkSelf, underwrite, notify, merchants, periodOpts, network: NET });

const port = Number(process.env.PORT || 8787);
app.listen(port, () => {
  console.log(`WalletCard service on :${port} (${NET})`);
  if (!pool) return;
  console.log("Auto-repayment: Altana session executor is NOT wired yet (service/altana.js); the scheduler only scores and freezes.");
  let running = false; // never overlap ticks
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await tick({ pool, store, now: clock(), log: console.log, graceSec: Number(process.env.GRACE_SEC || 86400), rescore });
    } catch (e) {
      console.error("scheduler:", e.shortMessage || e.message);
    } finally {
      running = false;
    }
  }, Number(process.env.SCHEDULER_INTERVAL_SEC || 60) * 1000);
});
