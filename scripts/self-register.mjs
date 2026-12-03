// Register a wallet-free Self Agent ID agent and SAVE ITS KEY IMMEDIATELY.
//   node scripts/self-register.mjs            -> Celo Sepolia, mock passport (testnet)
//   node scripts/self-register.mjs --mainnet  -> Celo mainnet, real passport or Aadhaar (asks you to confirm)
//
// Facts from the Self team (ticket #307):
//  - register with disclosures { minimumAge: 18 }: an agent registered without it FAILS .requireAge(18);
//  - leave ofac out (Aadhaar fails OFAC);
//  - the key can only be exported for 30 minutes after completion; we write it to .env straight away;
//  - agents are soulbound: to change the key or the disclosures you must register a new one.
import "dotenv/config";
import fs from "node:fs";
import readline from "node:readline/promises";
import dns from "node:dns";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { requestRegistration } from "@selfxyz/agent-sdk";

dns.setDefaultResultOrder("ipv4first"); // some networks drop the IPv6 route
const { retryNetwork } = createRequire(import.meta.url)("../service/retry");
const mainnet = process.argv.includes("--mainnet");
const network = mainnet ? "mainnet" : "testnet";
const second = process.argv.includes("--second"); // a second agent of the SAME person: one limit shared
const suffix = (mainnet ? "_MAINNET" : "") + (second ? "_2" : "");
const KEY_VAR = "SELF_AGENT_KEY" + suffix;
const ID_VAR = "SELF_AGENT_ID" + suffix;

if (process.env[KEY_VAR]) {
  console.log(`${KEY_VAR} is already set in .env. Agents are soulbound: refusing to register another one.`);
  console.log("If you really need a new one, remove the old line from .env first (and deregister the old agent).");
  process.exit(1);
}

if (mainnet) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question("MAINNET registration with your REAL passport or Aadhaar (unmasked e-Aadhaar PDF). Type YES to continue: ");
  rl.close();
  if (a.trim() !== "YES") process.exit(0);
}

const session = await requestRegistration({
  mode: "wallet-free",
  network,
  disclosures: { minimumAge: 18 }, // REQUIRED for requireAge(18); do not add ofac for Aadhaar
});

console.log(`\nNetwork: ${network}`);
console.log("1) Open this link on a computer to show the QR code, or open the deep link on your phone:");
console.log("   scanUrl :", session.scanUrl);
console.log("   deepLink:", session.deepLink);
if (process.platform === "win32") execFile("rundll32", ["url.dll,FileProtocolHandler", session.scanUrl], () => {}); // opens the QR page
console.log(mainnet ? "2) Scan with the Self app using your real passport or e-Aadhaar PDF." : "2) Scan with the Self app using the MOCK passport (Settings > Manage ID documents > Generate Mock Document).");
console.log("Waiting for the scan and the on-chain step (usually a few minutes; the session lasts 30 minutes)...\n");

const deadline = Date.now() + 29 * 60 * 1000; // the session lasts 30 minutes
const onRetry = () => console.log("   (connection dropped, still waiting...)");
const { agentId, agentAddress } = await retryNetwork(() => session.waitForCompletion(), { deadline, onRetry });
console.log("Registered. agentId:", String(agentId), " agent address:", agentAddress);

// The key is exportable for only 30 minutes: write it to .env BEFORE doing anything else.
const key = await retryNetwork(() => session.exportKey(), { deadline, onRetry });
fs.appendFileSync(".env", `\n# Self Agent ID (${network}); the agent's own key owns the NFT. Keep only working funds on it.\n${KEY_VAR}=${key}\n${ID_VAR}=${String(agentId)}\n`);
console.log(`Saved ${KEY_VAR} and ${ID_VAR} to .env (git-ignored). Do not share the key.`);
console.log(`Check: https://agent-api.self.xyz/api/agent/info/${mainnet ? 42220 : 11142220}/${agentId}`);
