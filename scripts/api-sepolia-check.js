// End-to-end check of the running service on Celo Sepolia (testnet), over HTTP like the web page does:
//   fresh wallet -> signed card request -> card details -> checkout with a plan -> status.
// Start the service first: node service/index.js   (SELF_MODE=dev, UNDERWRITE_DEMO=1 on testnet)
const { ethers } = require("ethers");
const { openMessage } = require("../service/app");

const BASE = process.env.BASE_URL || "http://localhost:8787";
const j = async (method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};

(async () => {
  const who = ethers.Wallet.createRandom();
  console.log("test cardholder wallet:", who.address);

  const open = await j("POST", "/cards", { wallet: who.address, name: "Test User", signature: await who.signMessage(openMessage(who.address)) });
  console.log("1. open card      ->", open.status, open.error || `limit ${open.limit} USDT, score ${open.score}`);
  if (open.status !== 200) process.exit(1);
  const d = open.cardDetails;
  console.log("   card number    :", d.pan.replace(/(\d{4})/g, "$1 ").trim(), "| CVV", d.cvv, "| exp", d.expiry);

  const merchant = ethers.Wallet.createRandom().address;
  const pay = await j("POST", "/checkout", { pan: d.pan, expiry: d.expiry, cvv: d.cvv, merchant, amount: "10", plan: { type: "weekly", parts: 4 } });
  console.log("2. checkout 10 USDT, 4 weekly ->", pay.status, pay.error || `tx ${pay.tx.slice(0, 18)}... plan of ${pay.plan.instalments.length} x ${Number(pay.plan.instalments[0].amount) / 1e6} USDT`);
  if (pay.status !== 200) process.exit(1);

  const st = await j("GET", `/cards/${who.address}`);
  console.log("3. card status    ->", st.status, `owed ${st.owed}, available ${st.available}, frozen ${st.frozen}`);

  const bad = await j("POST", "/checkout", { pan: d.pan, expiry: d.expiry, cvv: "000" === d.cvv ? "111" : "000", merchant, amount: "1", plan: { type: "full" } });
  console.log("4. wrong CVV      ->", bad.status, bad.error);

  const again = await j("POST", "/checkout", { pan: d.pan, expiry: d.expiry, cvv: d.cvv, merchant, amount: "1", plan: { type: "full" } });
  console.log("5. second purchase while a plan is open ->", again.status, again.error);
  console.log("done. explorer: https://celo-sepolia.blockscout.com/tx/" + pay.tx);
})().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
