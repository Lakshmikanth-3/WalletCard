// Grant, inspect and revoke the repayment agent's Altana session with YOUR OWN key.
// The admin key never leaves this computer; the agent only ever gets the limited session.
//
//   node scripts/altana-grant.mjs grant  [--cap 10] [--total 10] [--period day|week|month] [--days 7]
//   node scripts/altana-grant.mjs show
//   node scripts/altana-grant.mjs revoke
//   add --mainnet to use Celo mainnet (reads .env.mainnet via ENV_FILE, tagged with ATTRIBUTION_CODE)
//
// Needs in the env file: ALTANA_USER_KEY (admin), CARDPOOL_ADDRESS, TOKEN_ADDRESS.
// Each grant makes a FRESH agent key (a revoked key can never be registered again). It is saved with the session.
// The session may call ONLY CardPool.repay(uint256,uint256), up to the cap per period, until the expiry.
// The granted session is saved to data/altana-session.json (git-ignored) so it can be shown and revoked later.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { ethers } from "ethers";

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name, dflt) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : dflt; };
const mainnet = args.includes("--mainnet");
if (mainnet && !process.env.ENV_FILE) throw new Error("for mainnet set ENV_FILE=.env.mainnet first, so the right keys are read");
(await import("dotenv")).config({ path: process.env.ENV_FILE || ".env", quiet: true });

const require = createRequire(import.meta.url);
const { makeClient, grantRepaySession } = require("../service/altana-executor.js");
const sdk = await import("@altananetwork/sdk");
const SAVE = path.join("data", "altana-session.json");
const link = (h) => (mainnet ? "https://celoscan.io/tx/" : "https://celo-sepolia.blockscout.com/tx/") + h;

for (const k of ["ALTANA_USER_KEY", "CARDPOOL_ADDRESS", "TOKEN_ADDRESS"]) if (!process.env[k]) throw new Error(k + " is missing in the env file");
const abi = (n) => JSON.parse(fs.readFileSync(`artifacts/contracts/${n}.json`, "utf8")).abi;
const U = (n) => ethers.parseUnits(String(n), 6);
const client = await makeClient({ network: mainnet ? "mainnet" : "testnet", appCode: process.env.ATTRIBUTION_CODE || "walletcard" });
const admin = sdk.signerFromPrivateKey(process.env.ALTANA_USER_KEY);
const savedFile = () => (fs.existsSync(SAVE) ? JSON.parse(fs.readFileSync(SAVE, "utf8")) : null);
const wallet = await client.createWallet({ signer: admin });
console.log("your Altana wallet:", wallet.address);

if (cmd === "grant") {
  const sessionKey = ethers.Wallet.createRandom().privateKey;
  const sessionSigner = sdk.signerFromPrivateKey(sessionKey);
  const cap = U(flag("cap", "10"));
  const total = U(flag("total", flag("cap", "10")));
  const period = flag("period", "day");
  const expiry = Math.floor(Date.now() / 1000) + Number(flag("days", "7")) * 86400;
  const session = await grantRepaySession({
    client, wallet, adminSigner: admin, sessionSigner,
    token: process.env.TOKEN_ADDRESS, pool: process.env.CARDPOOL_ADDRESS, tokenAbi: abi("test/MockUSDT.sol/MockUSDT"),
    plan: { total, cap, period, expiry },
  });
  fs.mkdirSync("data", { recursive: true });
  fs.writeFileSync(SAVE, JSON.stringify({ wallet: wallet.address, agentKey: sessionKey, serialized: sdk.serializeSession(session), limits: { allowedCall: `CardPool.repay(uint256,uint256) at ${process.env.CARDPOOL_ADDRESS}`, spendCap: `${ethers.formatUnits(cap, 6)} per ${period}`, approvedTotal: ethers.formatUnits(total, 6), expiry: new Date(expiry * 1000).toISOString() } }, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  console.log("session granted. Limits (put these in the submission):");
  console.log(JSON.parse(fs.readFileSync(SAVE, "utf8")).limits);
  console.log("saved to", SAVE);
} else if (cmd === "show") {
  if (!fs.existsSync(SAVE)) throw new Error("no saved session: run grant first");
  const s = JSON.parse(fs.readFileSync(SAVE, "utf8"));
  console.log("wallet:", s.wallet);
  console.log(s.limits);
  if (s.revokedTx) console.log("revoked:", link(s.revokedTx));
} else if (cmd === "revoke") {
  if (!fs.existsSync(SAVE)) throw new Error("no saved session: run grant first");
  const saved = JSON.parse(fs.readFileSync(SAVE, "utf8"));
  const session = sdk.deserializeSession(saved.serialized, sdk.signerFromPrivateKey(saved.agentKey));
  const r = await client.revokeSession({ wallet, signer: admin, session });
  console.log("revoke status:", r.status);
  if (r.transactionHash) console.log("revoke transaction:", link(r.transactionHash));
  if (r.status !== "revoked") { console.log(JSON.stringify(r.legs ?? r, (_k, v) => (typeof v === "bigint" ? v.toString() : v)).slice(0, 400)); process.exit(1); }
  saved.revokedTx = r.transactionHash;
  fs.writeFileSync(SAVE, JSON.stringify(saved, null, 2));
} else {
  console.log("usage: node scripts/altana-grant.mjs grant|show|revoke [--cap N] [--total N] [--period day|week|month] [--days N] [--mainnet]");
  process.exit(1);
}
process.exit(0);
