// Vercel entry point. TESTNET (Celo Sepolia) only.
const nodemailer = require("nodemailer");
const { ethers, provider, pool, loanDesk, NET } = require("../service/chain");
const { createApp } = require("../service/app");
const { createServerlessApp } = require("../service/serverless");
const { createRemoteStore } = require("../service/remote-store");
const { createVault } = require("../service/vault");
const { makeSelfChecker } = require("../service/self");
const { buildSelfVerifier } = require("../service/self-verifier");
const { makeFacilitator } = require("../service/paid-score");
const { createNotifier } = require("../service/notifier");
const { scoreWallet } = require("../service/underwriting");
const { tick } = require("../service/scheduler");
const { makeLoans } = require("../service/loan-setup");

const env = process.env;
const clock = () => Math.floor(Date.now() / 1000);

if (NET === "celo") throw new Error("this deployment is testnet only");
if ((env.SELF_MODE || "registry") !== "registry") throw new Error("a public server must use SELF_MODE=registry");
if (!/^[0-9a-fA-F]{64}$/.test(env.VAULT_KEY || "")) throw new Error("VAULT_KEY must be 64 hex characters");

const remote = createRemoteStore({ url: env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL, token: env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN });
const store = remote.store;
const notifier = createNotifier({
  store,
  clock,
  telegram: env.TELEGRAM_BOT_TOKEN ? { token: env.TELEGRAM_BOT_TOKEN } : null,
  email: env.SMTP_HOST && env.SMTP_PASS
    ? { transport: nodemailer.createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), secure: env.SMTP_SECURE === "true", auth: { user: env.SMTP_USER, pass: env.SMTP_PASS.replace(/\s+/g, "") } }), from: env.SMTP_FROM || env.SMTP_USER }
    : null,
  fallback: { email: env.ALERT_EMAIL || "", telegramChatId: env.ALERT_TELEGRAM_CHAT_ID || "" },
  appUrl: env.APP_URL || "",
  log: console.error,
});

// Testnet: a clearly labelled demo score (a new wallet has no history to read).
const underwrite = async ({ poolAvailable }) =>
  env.UNDERWRITE_DEMO === "1"
    ? { score: 740, limit: Math.min(50, Math.floor(poolAvailable)), topFactors: [{ factor: "demo", text: "NOT A REAL ASSESSMENT: not enough wallet history on testnet, so this is a fixed demo score" }], demo: true }
    : scoreWallet({ history: { incoming: [], outgoing: [], balances: [], firstSeen: 0 }, now: clock(), poolAvailable });

const x402 = env.X402_API_KEY && env.SELLER_PAY_TO
  ? { verifier: buildSelfVerifier({ network: "testnet", sybilLimit: Number(env.SELF_SYBIL_LIMIT ?? 3) }), facilitator: makeFacilitator({ network: "testnet", apiKey: env.X402_API_KEY.trim() }), network: "testnet", payTo: env.SELLER_PAY_TO }
  : null;

const checkSelf = makeSelfChecker({ registry: env.SELF_REGISTRY || "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379", runner: provider });
let botName = null;
module.exports = createServerlessApp({
  remote,
  notifier,
  cronSecret: env.CRON_SECRET,
  webhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
  runTick: async (s) => {
    await tick({ pool, store: s, now: clock(), graceSec: Number(env.GRACE_SEC || 86400), log: console.log });
    const loans = makeLoans({ desk: loanDesk, store: s, checkSelf, notifier, env, clock });
    if (loans) await loans.tick();
  },
  build: ({ notify }) =>
    createApp({
      pool,
      store,
      vault: createVault({ key: Buffer.from(env.VAULT_KEY, "hex"), store, clock }),
      checkSelf,
      loanDesk,
      loans: makeLoans({ desk: loanDesk, store, checkSelf, notifier, env, clock }),
      underwrite,
      notify,
      notifier,
      botUsername: async () => (botName = botName || (notifier.channels.telegram ? await notifier.botUsername() : null)),
      paid: x402,
      merchants: (env.MERCHANTS || "").split(",").map((m) => m.trim().toLowerCase()).filter(Boolean),
      network: NET,
      fee: { bps: Number(env.PLATFORM_FEE_BPS || 200), to: (env.PLATFORM_FEE_ADDRESS || "").trim() || null },
    }),
});
