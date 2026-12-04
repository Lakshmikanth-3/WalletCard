// LIVE on Celo Sepolia, against a running server (default http://127.0.0.1:8787, or give the https address):
// a Self-verified borrower applies, the lender asks for a meeting, approves, funds the loan on-chain,
// the borrower pays the approved supplier, a payment to a stranger locks the loan, and only the lender releases it.
//   node scripts/loans-live.js [https://site]
// Needs in .env: SELF_AGENT_KEY (verified borrower), DEPLOYER_KEY (demo lender), LOANDESK_ADDRESS, TOKEN_ADDRESS.
require("dns").setDefaultResultOrder("ipv4first");
require("dotenv").config({ quiet: true });
const fs = require("fs");
const { ethers } = require("ethers");
const { applyMessage, lenderMessage, loanMessage, payloadHashOf, sha } = require("../service/loans");

const base = (process.argv[2] || "http://127.0.0.1:8787").replace(/\/$/, "");
const U = (n) => ethers.parseUnits(String(n), 6);
const abi = (p) => JSON.parse(fs.readFileSync(`artifacts/contracts/${p}.json`, "utf8")).abi;
const provider = new ethers.JsonRpcProvider("https://forno.celo-sepolia.celo-testnet.org", undefined, { staticNetwork: true });
const lender = new ethers.Wallet(process.env.DEPLOYER_KEY, provider);
const borrower = new ethers.Wallet(process.env.SELF_AGENT_KEY, provider);
const supplier = ethers.Wallet.createRandom().address;
const stranger = ethers.Wallet.createRandom().address;
const desk = new ethers.Contract(process.env.LOANDESK_ADDRESS, abi("LoanDesk.sol/LoanDesk"), lender);
const usdt = new ethers.Contract(process.env.TOKEN_ADDRESS, abi("test/MockUSDT.sol/MockUSDT"), lender);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);
const link = (h) => "https://celo-sepolia.blockscout.com/tx/" + h;
const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
  return { ...(await r.json().catch(() => ({}))), status: r.status }; // the HTTP status wins over an application's own "status"
};
const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
const lsig = async (action, id, extra = "") => { const ts = now(); return { ts, signature: await lender.signMessage(lenderMessage(action, id, ts, extra)) }; };
const bsig = async (action, id, extra = "") => { const ts = now(); return { ts, signature: await borrower.signMessage(loanMessage(action, id, ts, extra)) }; };

(async () => {
  const doc = { name: "Shop lease", text: "Unit 4, 12 months, rent 120 USDT per month." };
  const clean = { businessName: "Meera Tailors", purpose: "Buy fabric and a sewing machine", amount: 60, documents: [{ ...doc, sha256: sha(doc.text) }] };
  const ts = now();
  let r = await call("POST", "/loans/applications", { wallet: borrower.address, ...clean, documents: [doc], email: process.env.ALERT_EMAIL, ts, signature: await borrower.signMessage(applyMessage(borrower.address, ts, payloadHashOf(clean))) });
  const id = r.id || r.applicationId;
  console.log("1. borrower applies ->", r.status, r.error || "application #" + id);
  if (!id) throw new Error("no application: " + JSON.stringify(r));

  r = await call("POST", `/lender/applications/${id}/review`, { decision: "meeting", meetingAt: now() + 2 * 86400, note: "bring your sales book", ...(await lsig("review", id, "meeting")) });
  console.log("2. lender asks for a meeting ->", r.status, r.error || r.status);
  r = await call("POST", `/lender/applications/${id}/review`, { decision: "approve", note: "approved after the meeting", terms: { principal: 30, perPaymentCap: 12, instalments: 3, intervalDays: 7, recipients: [supplier] }, ...(await lsig("review", id, "approve")) });
  console.log("3. lender approves: 30 USDT, 12 per payment, 3 weekly instalments, one supplier ->", r.status, r.error || "");
  if (r.status !== 200) throw new Error("approval failed");

  await (await usdt.mint(lender.address, U(30))).wait();
  await (await usdt.approve(await desk.getAddress(), U(30))).wait();
  const tx = await desk.createLoan(r.humanId, borrower.address, U(30), 3, U(12), now() + 60 * 86400, [supplier]);
  const rc = await tx.wait();
  const loanId = Number(desk.interface.parseLog(rc.logs.find((l) => l.address === desk.target)).args[0]);
  console.log(`4. lender funds loan #${loanId} on-chain ->`, link(tx.hash));
  await sleep(4000);
  r = await call("POST", `/lender/applications/${id}/activate`, { loanId, ...(await lsig("activate", id, String(loanId))) });
  console.log("5. loan checked against the approved terms ->", r.status, r.error || r.status === 200 ? "activated" : "");

  const spend = async (to, amount) => call("POST", `/loans/${loanId}/spend`, { to, amount, ...(await bsig("spend", loanId, `${to.toLowerCase()}:${amount}`)) });
  r = await spend(supplier, 10);
  console.log("6. borrower pays the approved supplier 10 ->", r.status, r.tx ? link(r.tx) : r.error);
  r = await spend(stranger, 5);
  console.log("7. borrower pays an unapproved address ->", r.status, r.error, "| locked:", r.locked, "|", (r.reasons || []).join("; "));
  r = await spend(supplier, 1);
  console.log("8. any payment while locked ->", r.status, r.error);

  const view = await call("GET", `/loans/${loanId}?` + qs(await bsig("view", loanId)));
  const sign = (w) => w.signMessage(ethers.getBytes(view.releaseHash));
  r = await call("POST", `/lender/loans/${loanId}/release`, { signature: await sign(borrower) });
  console.log("9. the BORROWER tries to release it ->", r.status, r.error);
  r = await call("POST", `/lender/loans/${loanId}/release`, { signature: await sign(lender) });
  console.log("10. the LENDER releases it ->", r.status, r.tx ? link(r.tx) : r.error);
  await sleep(3000);
  r = await spend(supplier, 2);
  console.log("11. payment to the supplier works again ->", r.status, r.error || "ok");
})().catch((e) => { console.error("FAILED:", String(e.shortMessage || e.message).slice(0, 300)); process.exit(1); });
