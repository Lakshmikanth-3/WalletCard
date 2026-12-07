const { ethers, provider, pool, loanDesk, NET } = require("./chain");
const { createApp } = require("./app");
const { fileStore } = require("./store");
const { makeSelfChecker } = require("./self");
const { createVault } = require("./vault");
const { scoreWallet, fetchHistory } = require("./underwriting");
const { tick } = require("./scheduler");
const { createNotifier } = require("./notifier");
const { buildSelfVerifier } = require("./self-verifier");
const { makeFacilitator } = require("./paid-score");
const { createAutopay } = require("./autopay");
const { createIncomeWatcher } = require("./income-watcher");
const { makeLoans } = require("./loan-setup");
const nodemailer = require("nodemailer");

const mode = process.env.SELF_MODE || "registry";
if (mode === "dev" && NET === "celo") throw new Error("SELF_MODE=dev is not allowed on mainnet");
// Hosts such as Render set RENDER=true; PUBLIC=1 does the same anywhere else.
const isPublic = process.env.PUBLIC === "1" || process.env.RENDER === "true";
if (isPublic && mode === "dev") throw new Error("SELF_MODE=dev accepts any wallet: not allowed on a public server");
if (isPublic && process.env.AUTOPAY_DEMO === "1") throw new Error("AUTOPAY_DEMO holds a cardholder admin key: not allowed on a public server");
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

// Testnet demo only: a brand-new wallet has no history, so the real score would refuse every card.
// UNDERWRITE_DEMO=1 gives a fixed, clearly labelled score. It is impossible on mainnet.
const demoUnderwrite = async ({ poolAvailable }) => ({
  score: 740,
  limit: Math.min(50, Math.floor(poolAvailable)),
  topFactors: [
    { factor: "demo", points: 0, max: 0, text: "NOT A REAL ASSESSMENT: not enough wallet history on testnet, so this is a fixed demo score" },
    { factor: "income", points: 0, max: 0, text: "Example: income in 6 of the last 6 months" },
    { factor: "age", points: 0, max: 0, text: "Example: wallet active for 200 days" },
  ],
});
if (process.env.UNDERWRITE_DEMO === "1" && NET === "celo") throw new Error("UNDERWRITE_DEMO=1 is not allowed on mainnet");
const realUnderwrite = async ({ wallets, poolAvailable }) =>
  scoreWallet({ history: await readHistory(wallets), now: clock(), ownWallets: wallets, exclude: exclude(), poolAvailable });
const underwrite = process.env.UNDERWRITE_DEMO === "1" ? demoUnderwrite : realUnderwrite;
if (process.env.UNDERWRITE_DEMO === "1") console.log("Underwriting: DEMO score (testnet only)");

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

// Fraud alerts (F27): Telegram and/or email, whichever are configured in .env.
const env = process.env;
const notifier = createNotifier({
  store,
  clock,
  telegram: env.TELEGRAM_BOT_TOKEN ? { token: env.TELEGRAM_BOT_TOKEN } : null,
  email: env.SMTP_HOST
    ? { transport: nodemailer.createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), secure: env.SMTP_SECURE === "true", auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined }), from: env.SMTP_FROM || env.SMTP_USER }
    : null,
  fallback: { email: env.ALERT_EMAIL || "", telegramChatId: env.ALERT_TELEGRAM_CHAT_ID || "" },
  appUrl: env.APP_URL || "",
  log: console.error,
});
console.log("Alert channels:", JSON.stringify(notifier.channels));
const notify = (alert) => {
  console.log("ALERT", JSON.stringify(alert));
  return notifier.notify(alert);
};
let botName = null;
const merchants = (process.env.MERCHANTS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const demo = Number(process.env.STATEMENT_PERIOD_SEC || 0); // >0 compresses weeks/months to this many seconds (demo mode, F23)
const periodOpts = demo ? { weekSec: demo, monthSec: demo * 4 } : {};

// Paid score endpoint: needs the x402 API key (https://x402.celo.org) and a seller wallet.
const x402Net = NET === "celo" ? "mainnet" : "testnet";
const paid = env.X402_API_KEY && env.SELLER_PAY_TO
  ? {
      verifier: buildSelfVerifier({ network: x402Net, sybilLimit: Number(env.SELF_SYBIL_LIMIT ?? 2) }), // agents per human; all share one card. 0 = unlimited, testing only
      facilitator: makeFacilitator({ network: x402Net, apiKey: env.X402_API_KEY }),
      network: x402Net,
      payTo: env.SELLER_PAY_TO,
    }
  : null;
console.log("Paid score endpoint (x402 + Self):", paid ? "ON (" + x402Net + ")" : "OFF (set X402_API_KEY and SELLER_PAY_TO)");

const loans = makeLoans({ desk: loanDesk, store, checkSelf, notifier });
console.log("Business loans:", loans ? "ON" : "OFF (set LOANDESK_ADDRESS)");
const app = createApp({ pool, store, vault, checkSelf, underwrite, notify, notifier, paid, loans, loanDesk, botUsername: async () => botName, merchants, periodOpts, network: NET, fee: { bps: Number(process.env.PLATFORM_FEE_BPS || 200), to: (process.env.PLATFORM_FEE_ADDRESS || "").trim() || null } });

const port = Number(process.env.PORT || 8787);
app.listen(port, async () => {
  console.log(`WalletCard service on :${port} (${NET})`);
  if (notifier.channels.telegram) {
    // Long-poll the bot so users can link their chat with "/start <code>".
    notifier.botUsername().then((n) => (botName = n)).catch((e) => console.error("telegram getMe:", e.message));
    (async () => {
      let offset = 0;
      for (;;) {
        try {
          offset = await notifier.poll(offset);
        } catch (e) {
          console.error("telegram poll:", e.message);
          await new Promise((r) => setTimeout(r, 5000));
        }
      }
    })();
  }
  if (!pool) return;
  // Auto-repay through a real Altana session. It holds the cardholder's admin key, so: testnet demo only.
  let autopay = null;
  if (env.AUTOPAY_DEMO === "1") {
    if (NET === "celo") {
      console.log("AUTOPAY_DEMO is ignored on mainnet: the person must grant the session themselves.");
    } else if (!env.ALTANA_USER_KEY || !env.ALTANA_SESSION_KEY) {
      console.log("AUTOPAY_DEMO=1 needs ALTANA_USER_KEY and ALTANA_SESSION_KEY in .env");
    } else {
      try {
        const sdk = await import("@altananetwork/sdk");
        autopay = createAutopay({
          sdk, pool, store,
          token: new ethers.Contract(await pool.token(), ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"], provider),
          tokenAbi: ["function approve(address,uint256) returns (bool)"],
          poolAbi: JSON.parse(pool.interface.formatJson()),
          adminKey: env.ALTANA_USER_KEY, sessionKey: env.ALTANA_SESSION_KEY, network: "testnet",
          appCode: env.ATTRIBUTION_CODE || "walletcard", periodOverride: env.AUTOPAY_PERIOD || undefined, log: console.log,
        });
        console.log("Auto-repay agent: ON (Altana session, testnet demo)");
      } catch (e) {
        console.error("Auto-repay agent failed to start:", e.message);
      }
    }
  } else {
    console.log("Auto-repay agent: OFF (set AUTOPAY_DEMO=1 on testnet to turn it on)");
  }
  let running = false; // never overlap ticks
  let watcher = null;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      if (autopay) {
        watcher = watcher || createIncomeWatcher({ provider, tokenAddress: await pool.token(), pool, store, onIncome: (id, amount) => autopay.onIncome(id, amount), log: console.log });
        await watcher.poll(); // pays when you get paid
        await autopay.tick(clock());
      }
      if (loans) await loans.tick();
      await tick({ pool, store, now: clock(), log: console.log, graceSec: Number(process.env.GRACE_SEC || 86400), rescore });
    } catch (e) {
      console.error("scheduler:", e.shortMessage || e.message);
    } finally {
      running = false;
    }
  }, Number(process.env.SCHEDULER_INTERVAL_SEC || 60) * 1000);
});
