// End-to-end Self + x402 check against a DEPLOYED site (testnet):  node scripts/live-site-check.js https://...
require("dns").setDefaultResultOrder("ipv4first");
require("dotenv").config({ quiet: true });
const { ethers } = require("ethers");
const { SelfAgent } = require("@selfxyz/agent-sdk");
const { x402Client, wrapFetchWithPayment } = require("@x402/fetch");
const { ExactEvmScheme } = require("@x402/evm/exact/client");
const { privateKeyToAccount } = require("viem/accounts");

const base = (process.argv[2] || "").replace(/\/$/, "");
if (!/^https:\/\//.test(base)) throw new Error("give the https address of the site");
const url = `${base}/score?wallet=${ethers.Wallet.createRandom().address}`;

const signing = (key) => {
  const agent = new SelfAgent({ privateKey: key, network: "testnet" });
  return async (input, init) => {
    const req = new Request(input, init); // fresh signature for every outgoing request
    for (const [k, v] of Object.entries(await agent.signRequest(req.method, req.url))) req.headers.set(k, v);
    return fetch(req);
  };
};
const show = async (label, r) => console.log(label, r.status, (await r.text()).slice(0, 170));

(async () => {
  await show("1. unsigned                 ->", await fetch(url));
  await show("2. signed, unregistered     ->", await signing(ethers.Wallet.createRandom().privateKey)(url));
  const mine = signing(process.env.SELF_AGENT_KEY);
  const b = await mine(url);
  console.log("3. verified, no payment     ->", b.status, b.status === 402 ? "(payment requested)" : (await b.text()).slice(0, 170));
  const client = new x402Client();
  client.register("eip155:*", new ExactEvmScheme(privateKeyToAccount(process.env.SELF_AGENT_KEY)));
  const c = await wrapFetchWithPayment(mine, client)(url);
  await show("4. verified agent pays      ->", c);
  const receipt = c.headers.get("payment-response");
  if (receipt) console.log("   settlement: https://celo-sepolia.blockscout.com/tx/" + JSON.parse(Buffer.from(receipt, "base64").toString()).transaction);

  const status = `${base}/card/${new ethers.Wallet(process.env.SELF_AGENT_KEY).address}/status`;
  await show("5. card status, unsigned    ->", await fetch(status));
  const d = await mine(status);
  console.log("6. verified, no payment     ->", d.status, d.status === 402 ? "(payment requested)" : (await d.text()).slice(0, 170));
  const e = await wrapFetchWithPayment(mine, client)(status);
  await show("7. verified agent pays      ->", e);
  const second = e.headers.get("payment-response");
  if (second) console.log("   settlement: https://celo-sepolia.blockscout.com/tx/" + JSON.parse(Buffer.from(second, "base64").toString()).transaction);
})().catch((e) => console.log("FAILED:", String(e.message).slice(0, 300)));
