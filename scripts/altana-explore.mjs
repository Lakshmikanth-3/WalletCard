// Exploration on Celo SEPOLIA ONLY: create an Altana wallet for a test cardholder and see what the relay accepts.
import "dotenv/config";
import fs from "node:fs";
import { ethers } from "ethers";
import { createClient, CELO_SEPOLIA, signerFromPrivateKey } from "@altananetwork/sdk";

if ((process.env.NETWORK || "celoSepolia") !== "celoSepolia") throw new Error("testnet only");

// A dedicated testnet cardholder key, created once and kept in .env (git-ignored).
let key = process.env.ALTANA_USER_KEY;
if (!key) {
  key = ethers.Wallet.createRandom().privateKey;
  fs.appendFileSync(".env", `\n# testnet cardholder (Altana admin signer) used by scripts/altana-*.mjs\nALTANA_USER_KEY=${key}\n`);
  console.log("created ALTANA_USER_KEY in .env");
}

const client = createClient({ chains: [CELO_SEPOLIA], appCode: "walletcard" });
const admin = signerFromPrivateKey(key);
const wallet = await client.createWallet({ signer: admin });
console.log("altana wallet:", wallet.address);

const provider = new ethers.JsonRpcProvider("https://forno.celo-sepolia.celo-testnet.org");
const deployer = new ethers.Wallet(process.env.DEPLOYER_KEY, provider);
const have = await provider.getBalance(wallet.address);
if (have < ethers.parseEther("0.2")) {
  const tx = await deployer.sendTransaction({ to: wallet.address, value: ethers.parseEther("0.3") });
  await tx.wait();
  console.log("funded wallet with 0.3 test CELO:", tx.hash);
}
console.log("wallet CELO:", ethers.formatEther(await provider.getBalance(wallet.address)));

for (const name of ["feeCurrencies", "balances"]) {
  try {
    const r = await (name === "balances" ? client.balances(wallet) : client.feeCurrencies());
    console.log(name + ":", JSON.stringify(r, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 1).slice(0, 1500));
  } catch (e) {
    console.log(name, "error:", e.message);
  }
}
