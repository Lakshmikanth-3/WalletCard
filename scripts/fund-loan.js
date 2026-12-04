// Lender step after approving an application in the dashboard: put the money into escrow on-chain
// with exactly the approved rules, then tell the service to check and activate the loan.
//   node scripts/fund-loan.js <applicationId> [https://site]
// Uses LENDER_KEY (or DEPLOYER_KEY on the testnet demo). On testnet it mints the mock USDT it needs.
require("dns").setDefaultResultOrder("ipv4first");
require("dotenv").config({ quiet: true });
const fs = require("fs");
const { ethers } = require("ethers");
const { lenderMessage } = require("../service/loans");

const id = process.argv[2];
const base = (process.argv[3] || "http://127.0.0.1:8787").replace(/\/$/, "");
if (!/^[1-9]\d*$/.test(id || "")) throw new Error("usage: node scripts/fund-loan.js <applicationId> [site]");
const mainnet = process.env.NETWORK === "celo";
const rpc = mainnet ? process.env.CELO_RPC || "https://forno.celo.org" : process.env.CELO_SEPOLIA_RPC || "https://forno.celo-sepolia.celo-testnet.org";
const provider = new ethers.JsonRpcProvider(rpc, undefined, { staticNetwork: true });
const lender = new ethers.Wallet(process.env.LENDER_KEY || process.env.DEPLOYER_KEY, provider);
const abi = (p) => JSON.parse(fs.readFileSync(`artifacts/contracts/${p}.json`, "utf8")).abi;
const desk = new ethers.Contract(process.env.LOANDESK_ADDRESS, abi("LoanDesk.sol/LoanDesk"), lender);
const usdt = new ethers.Contract(process.env.TOKEN_ADDRESS, abi("test/MockUSDT.sol/MockUSDT"), lender);
const now = () => Math.floor(Date.now() / 1000);
const sign = async (action, i, extra = "") => { const ts = now(); return { ts, signature: await lender.signMessage(lenderMessage(action, i, ts, extra)) }; };
const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

(async () => {
  const list = await (await fetch(`${base}/lender/applications?` + qs(await sign("list", 0)))).json();
  const app = (list.applications || []).find((a) => a.id === Number(id));
  if (!app) throw new Error("application not found: " + JSON.stringify(list));
  if (app.status !== "approved") throw new Error(`application #${id} is ${app.status}, not approved`);
  if (app.lender !== lender.address.toLowerCase()) throw new Error("this wallet is not the lender who approved it");
  const t = app.terms;
  const principal = ethers.parseUnits(String(t.principal), 6);
  if (!mainnet) await (await usdt.mint(lender.address, principal)).wait();
  if ((await usdt.balanceOf(lender.address)) < principal) throw new Error("the lender wallet does not hold " + t.principal + " USDT");
  await (await usdt.approve(await desk.getAddress(), principal)).wait();
  const expiry = now() + t.spendDays * 86400;
  const tx = await desk.createLoan(app.humanId, app.wallet, principal, t.instalments, ethers.parseUnits(String(t.perPaymentCap), 6), expiry, t.recipients);
  const rc = await tx.wait();
  const loanId = Number(desk.interface.parseLog(rc.logs.find((l) => l.address === desk.target)).args[0]);
  console.log(`loan #${loanId} funded: ${tx.hash}`);
  await new Promise((r) => setTimeout(r, 4000)); // let a lagging node catch up
  const r = await fetch(`${base}/lender/applications/${id}/activate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ loanId, ...(await sign("activate", id, String(loanId))) }) });
  console.log("activated:", r.status, (await r.json()).error || "ok");
})().catch((e) => { console.error("FAILED:", String(e.shortMessage || e.message).slice(0, 300)); process.exit(1); });
