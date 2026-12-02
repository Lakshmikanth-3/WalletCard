// Does Altana's spend cap really stop CardPool pulling more than the cap via transferFrom?
// And does a function-level allowlist ({ to, signature }) work?  Celo SEPOLIA ONLY.
import "dotenv/config";
import fs from "node:fs";
import { ethers } from "ethers";
import { createClient, CELO_SEPOLIA, signerFromPrivateKey } from "@altananetwork/sdk";

if ((process.env.NETWORK || "celoSepolia") !== "celoSepolia") throw new Error("testnet only");
const U = (n) => ethers.parseUnits(String(n), 6);
const abi = (p) => JSON.parse(fs.readFileSync(`artifacts/contracts/${p}.json`, "utf8")).abi;
const provider = new ethers.JsonRpcProvider("https://forno.celo-sepolia.celo-testnet.org");
const service = new ethers.Wallet(process.env.SERVICE_KEY, provider);
const poolAbi = abi("CardPool.sol/CardPool");
const tokenAbi = abi("test/MockUSDT.sol/MockUSDT");
const pool = new ethers.Contract(process.env.CARDPOOL_ADDRESS, poolAbi, provider);
const poolI = new ethers.Interface(poolAbi);
const tokenI = new ethers.Interface(tokenAbi);
const poolAddr = process.env.CARDPOOL_ADDRESS, tokenAddr = process.env.TOKEN_ADDRESS;
const CARD = 2n;

const client = createClient({ chains: [CELO_SEPOLIA], appCode: "walletcard" });
const admin = signerFromPrivateKey(process.env.ALTANA_USER_KEY);
const wallet = await client.createWallet({ signer: admin });
const owed = async () => ethers.formatUnits((await pool.cards(CARD)).owed, 6);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fresh = async (want) => { let v = await owed(); for (let i = 0; i < 15 && v !== want; i++) { await wait(1500); v = await owed(); } return v; };

console.log("== setup: card 2 owes 10 USDT again");
const tx = await pool.connect(service).payFor(CARD, ethers.Wallet.createRandom().address, U(10), ethers.id("captest"));
await tx.wait();
console.log("owed:", await fresh("10.0"));

console.log("== admin approves the pool for 10, then grants a session with a 5 USDT/day cap");
await client.execute({ wallet, signer: admin, calls: [{ to: tokenAddr, data: tokenI.encodeFunctionData("approve", [poolAddr, U(10)]) }] });
const sessionKey = ethers.Wallet.createRandom().privateKey; // throwaway, for this test only
const grant = await client.grantSession({
  wallet, signer: admin,
  permissions: { calls: [{ to: poolAddr, signature: "repay(uint256,uint256)" }], spend: [{ limit: U(5), period: "day", token: tokenAddr }] },
  expiry: Math.floor(Date.now() / 1000) + 86400,
  sessionSigner: signerFromPrivateKey(sessionKey),
  feeToken: "0x0000000000000000000000000000000000000000",
});
console.log("grant:", grant.status);
const session = grant.session ?? grant;

const attempt = async (label, data, expectBlocked) => {
  try {
    await client.execute({ session, calls: [{ to: poolAddr, data }] });
    console.log(`${expectBlocked ? "!! NOT BLOCKED" : "ok  allowed "}: ${label}`);
  } catch (e) {
    console.log(`${expectBlocked ? "ok  blocked " : "!! BLOCKED  "}: ${label} -> ${String(e.message).split("\n")[0].slice(0, 150)}`);
  }
};

console.log("== tests");
await attempt("repay 10 USDT with a 5 USDT cap (must be blocked if the cap counts transferFrom)", poolI.encodeFunctionData("repay", [CARD, U(10)]), true);
await attempt("deposit() on the pool, a function NOT on the signature allowlist", poolI.encodeFunctionData("deposit", [U(1)]), true);
await attempt("repay 5 USDT, exactly the cap", poolI.encodeFunctionData("repay", [CARD, U(5)]), false);
console.log("owed after the 5 USDT repay:", await fresh("5.0"), "(expected 5.0)");
await attempt("repay 1 more USDT the same day, cap already used", poolI.encodeFunctionData("repay", [CARD, U(1)]), true);
console.log("owed at the end:", await owed());
