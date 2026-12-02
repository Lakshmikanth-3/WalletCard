// REAL Altana session-key flow on Celo SEPOLIA (testnet only):
//   card opened for an Altana wallet -> merchant paid -> admin approves the pool once -> session key
//   allowed to call ONLY CardPool with a spend cap -> agent repays -> over-cap and off-list calls are
//   refused -> revoke -> agent stopped.
import "dotenv/config";
import fs from "node:fs";
import { ethers } from "ethers";
import { createClient, CELO_SEPOLIA, signerFromPrivateKey } from "@altananetwork/sdk";

if ((process.env.NETWORK || "celoSepolia") !== "celoSepolia") throw new Error("testnet only");
const U = (n) => ethers.parseUnits(String(n), 6);
const abi = (n) => JSON.parse(fs.readFileSync(`artifacts/contracts/${n.includes("/") ? n.split("/")[0] + "/" + n.split("/")[1] + ".sol/" + n.split("/")[1] : n + ".sol/" + n}.json`, "utf8")).abi;
const provider = new ethers.JsonRpcProvider("https://forno.celo-sepolia.celo-testnet.org");
const deployer = new ethers.Wallet(process.env.DEPLOYER_KEY, provider);
const service = new ethers.Wallet(process.env.SERVICE_KEY, provider);
const pool = new ethers.Contract(process.env.CARDPOOL_ADDRESS, abi("CardPool"), provider);
const usdt = new ethers.Contract(process.env.TOKEN_ADDRESS, abi("test/MockUSDT"), provider);
const poolAddr = process.env.CARDPOOL_ADDRESS;
const tokenAddr = process.env.TOKEN_ADDRESS;
const step = (s) => console.log("\n== " + s);
const send = async (label, p) => {
  const tx = await p;
  await tx.wait();
  console.log("ok  " + label + "  " + tx.hash);
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const fresh = async (fn, ok, tries = 15) => {
  let v = await fn();
  for (let i = 0; i < tries && !ok(v); i++) {
    await pause(1500);
    v = await fn();
  }
  return v;
};

// The agent process holds this session key; it lives in .env, never in the chat or in git.
if (!process.env.ALTANA_SESSION_KEY) {
  const k = ethers.Wallet.createRandom().privateKey;
  fs.appendFileSync(".env", `\n# testnet agent session key (Altana)\nALTANA_SESSION_KEY=${k}\n`);
  process.env.ALTANA_SESSION_KEY = k;
  console.log("created ALTANA_SESSION_KEY in .env");
}
const NATIVE = "0x0000000000000000000000000000000000000000";
const client = createClient({ chains: [CELO_SEPOLIA], appCode: "walletcard" });
const admin = signerFromPrivateKey(process.env.ALTANA_USER_KEY);
const wallet = await client.createWallet({ signer: admin });
console.log("cardholder Altana wallet:", wallet.address);

let cardId;
if (process.env.CARD_ID) {
  cardId = BigInt(process.env.CARD_ID); // resume: card already opened and funded in an earlier run
  console.log("resuming with card", cardId.toString());
} else {
step("1. card for the Altana wallet, 10 USDT owed");
await send("mint 20 test USDT to the wallet", usdt.connect(deployer).mint(wallet.address, U(20)));
const human = ethers.id("altana-demo-human-" + wallet.address);
await send("service opens card", pool.connect(service).openCard(human, wallet.address, ethers.ZeroAddress));
cardId = await fresh(() => pool.cardOfWallet(wallet.address), (v) => v !== 0n);
await send("service sets limit 50", pool.connect(service).setLimit(cardId, U(50)));
await send("checkout: pool pays merchant 10", pool.connect(service).payFor(cardId, ethers.Wallet.createRandom().address, U(10), ethers.id("demo")));
console.log("card", cardId.toString());

}

step("2. admin approves the pool once (the plan total)");
const approve = new ethers.Interface(abi("test/MockUSDT")).encodeFunctionData("approve", [poolAddr, U(10)]);
const r1 = await client.execute({ wallet, signer: admin, calls: [{ to: tokenAddr, data: approve }] });
console.log("approve tx:", r1.transactionHash ?? JSON.stringify(r1, (_k, v) => (typeof v === "bigint" ? v.toString() : v)).slice(0, 300));

step("3. grant the session key: only CardPool, 10 USDT per day, 7 days");
const grant = await client.grantSession({
  wallet,
  signer: admin,
  permissions: { calls: [{ to: poolAddr }], spend: [{ limit: U(10), period: "day", token: tokenAddr }] },
  expiry: Math.floor(Date.now() / 1000) + 7 * 86400,
  sessionSigner: signerFromPrivateKey(process.env.ALTANA_SESSION_KEY),
  feeToken: NATIVE, // relay fees are paid from the session, so it needs a (daily) cap on a fee token too
});
console.log("grant status:", grant.status, grant.transactionHash ?? "");
const session = grant.session ?? grant;

const repayData = (amt) => new ethers.Interface(abi("CardPool")).encodeFunctionData("repay", [cardId, amt]);
const owed = async () => ethers.formatUnits((await pool.cards(cardId)).owed, 6);

step("4. the agent repays 10 USDT with the session key");
const r2 = await client.execute({ session, calls: [{ to: poolAddr, data: repayData(U(10)) }] });
console.log("repay tx:", r2.transactionHash ?? "(no hash)");
console.log("owed now:", await fresh(owed, (v) => v === "0.0"), "(expected 0.0)");

step("5. things the session must NOT be able to do");
const attempt = async (label, calls) => {
  try {
    await client.execute({ session, calls });
    console.log("!!  NOT BLOCKED: " + label);
  } catch (e) {
    console.log("ok  blocked: " + label + " -> " + String(e.message).split("\n")[0].slice(0, 140));
  }
};
const transferData = new ethers.Interface(abi("test/MockUSDT")).encodeFunctionData("transfer", [deployer.address, U(5)]);
await attempt("transfer USDT straight to someone (token is not on the allowlist)", [{ to: tokenAddr, data: transferData }]);
await attempt("call an address that is not CardPool", [{ to: deployer.address, data: "0x" }]);

step("6. revoke, then the agent is stopped");
const rev = await client.revokeSession({ wallet, signer: admin, session });
console.log("revoke status:", rev.status, rev.transactionHash ?? "");
await attempt("repay after revoke", [{ to: poolAddr, data: repayData(U(1)) }]);
console.log("\ndone");
