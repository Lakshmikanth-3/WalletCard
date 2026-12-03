// LIVE paid-score test on Celo SEPOLIA with the real Celo facilitator and real test USDC (0.01 per call).
// If SELF_AGENT_KEY is set, the REAL SelfAgentVerifier is used and the agent signs its requests.
// Otherwise the Self check is STUBBED (clearly labelled) so only the x402 payment leg is proven.
require("dns").setDefaultResultOrder("ipv4first");
require("dotenv").config();
const express = require("express");
const { ethers } = require("ethers");
const { x402Client, wrapFetchWithPayment } = require("@x402/fetch");
const { ExactEvmScheme } = require("@x402/evm/exact/client");
const { privateKeyToAccount } = require("viem/accounts");
const { mountPaidScore, makeFacilitator, X402 } = require("../service/paid-score");
const { buildSelfVerifier } = require("../service/self-verifier");

if ((process.env.NETWORK || "celoSepolia") !== "celoSepolia") throw new Error("testnet only");
const real = !!process.env.SELF_AGENT_KEY;
const cfg = X402.testnet;

(async () => {
  console.log(real ? "Self check: REAL (SelfAgentVerifier, testnet)" : "Self check: *** STUBBED *** (no SELF_AGENT_KEY yet); only the payment leg is being proven");
  const verifier = real
    ? buildSelfVerifier({ network: "testnet", sybilLimit: 0 })
    : { auth: () => (req, res, next) => (req.headers["x-stub-agent"] ? ((req.agent = { agentId: 0n, nullifier: 1n }), next()) : res.status(401).json({ error: "agent not verified (stub)" })) };

  const app = express();
  mountPaidScore({
    app, verifier, network: "testnet", payTo: process.env.SELLER_PAY_TO,
    facilitator: makeFacilitator({ network: "testnet", apiKey: process.env.X402_API_KEY.trim() }),
    underwrite: async () => ({ score: 740, limit: 50, topFactors: [{ factor: "demo", text: "TESTNET DEMO SCORE" }] }),
  });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const url = `http://127.0.0.1:${server.address().port}/score?wallet=${ethers.Wallet.createRandom().address}`;

  let selfFetch;
  if (real) {
    const { SelfAgent } = require("@selfxyz/agent-sdk");
    const agent = new SelfAgent({ privateKey: process.env.SELF_AGENT_KEY, network: "testnet" });
    selfFetch = async (input, init) => {
      const req = new Request(input, init); // each outgoing request gets a fresh signature (replay protection)
      for (const [k, v] of Object.entries(await agent.signRequest(req.method, req.url))) req.headers.set(k, v);
      return fetch(req);
    };
  } else {
    selfFetch = async (input, init) => { const req = new Request(input, init); req.headers.set("x-stub-agent", "1"); return fetch(req); };
  }

  const usdc = new ethers.Contract(cfg.asset, ["function balanceOf(address) view returns (uint256)"], new ethers.JsonRpcProvider("https://forno.celo-sepolia.celo-testnet.org", 11142220, { staticNetwork: true }));
  const buyerKey = real ? process.env.SELF_AGENT_KEY : process.env.X402_BUYER_KEY || process.env.ALTANA_USER_KEY; // real: the verified agent pays
  const buyer = privateKeyToAccount(buyerKey);
  // Balance reads are informational: the public RPC can time out while the facilitator works.
  const balance = () => Promise.race([usdc.balanceOf(buyer.address).then((v) => ethers.formatUnits(v, 6)), new Promise((r) => setTimeout(() => r("unavailable (RPC slow)"), 8000))]).catch(() => "unavailable (RPC error)");
  console.log("buyer:", buyer.address, "USDC", await balance());

  const a = await fetch(url);
  console.log("1. unverified agent       ->", a.status, a.status === 402 ? "(WRONG: it was asked to pay)" : "(refused, not asked to pay)");
  if (real) {
    const { SelfAgent } = require("@selfxyz/agent-sdk");
    const impostor = new SelfAgent({ privateKey: ethers.Wallet.createRandom().privateKey, network: "testnet" });
    const u = await fetch(url, { headers: await impostor.signRequest("GET", url) });
    console.log("1b. signed but unregistered ->", u.status, (await u.text()).slice(0, 140));
  }
  const b = await selfFetch(url);
  console.log("2. verified, no payment   ->", b.status, b.status === 402 ? "(payment requested)" : (await b.text()).slice(0, 200));

  const client = new x402Client();
  client.register("eip155:*", new ExactEvmScheme(buyer));
  const c = await wrapFetchWithPayment(selfFetch, client)(url);
  const text = await c.text();
  console.log("3. verified agent pays    ->", c.status, text.slice(0, 220));
  const receipt = c.headers.get("payment-response");
  if (receipt) {
    const r = JSON.parse(Buffer.from(receipt, "base64").toString());
    console.log("   settlement:", r.success, r.transaction ? "https://celo-sepolia.blockscout.com/tx/" + r.transaction : JSON.stringify(r).slice(0, 200));
  } else {
    const h = c.headers.get("payment-required");
    if (h) console.log("   refused because:", JSON.parse(Buffer.from(h, "base64").toString()).error);
  }
  await new Promise((r) => setTimeout(r, 5000));
  console.log("buyer USDC after:", await balance());
  server.close();
  process.exit(0);
})().catch((e) => { console.error("FAILED:", String(e.message).slice(0, 400)); process.exit(1); });
