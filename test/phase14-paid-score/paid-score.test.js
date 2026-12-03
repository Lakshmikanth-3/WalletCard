const { expect } = require("chai");
const express = require("express");
const { ethers } = require("hardhat");
const { x402Client, wrapFetchWithPayment } = require("@x402/fetch");
const { ExactEvmScheme } = require("@x402/evm/exact/client");
const { privateKeyToAccount } = require("viem/accounts");
const { mountPaidScore, humanHash, X402 } = require("../../service/paid-score");
const { memoryStore } = require("../../service/store");

const SELLER = ethers.Wallet.createRandom().address;
const BUYER_KEY = ethers.Wallet.createRandom().privateKey;
const buyer = privateKeyToAccount(BUYER_KEY);
const CFG = X402.testnet;
const NO_CARD = ethers.Wallet.createRandom().address;

// Stands in for SelfAgentVerifier.auth(): no agent header = not a verified human-backed agent.
const fakeVerifier = {
  auth: () => (req, res, next) => {
    const id = req.headers["x-test-agent"];
    if (!id) return res.status(401).json({ error: "agent not verified" });
    req.agent = { agentId: BigInt(id), nullifier: 987654321n };
    next();
  },
};

// Stands in for Celo's facilitator: records what it is asked and answers as configured.
function fakeFacilitator({ valid = true, settle = true } = {}) {
  const calls = { verify: [], settle: [] };
  return {
    calls,
    getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: "exact", network: CFG.network }], extensions: [], signers: { "eip155:*": [] } }),
    verify: async (_p, req) => {
      calls.verify.push(req);
      return valid ? { isValid: true, payer: buyer.address } : { isValid: false, invalidReason: "invalid_signature", payer: buyer.address };
    },
    settle: async (_p, req) => {
      calls.settle.push(req);
      return settle
        ? { success: true, transaction: "0x" + "ab".repeat(32), network: req.network, payer: buyer.address }
        : { success: false, errorReason: "settlement_failed", transaction: "", network: req.network, payer: buyer.address };
    },
  };
}

describe("Phase 14: paid, Self-gated score endpoint (x402)", () => {
  let server, base, facilitator, store, underwriteCalls;

  async function boot(facOpts) {
    facilitator = fakeFacilitator(facOpts);
    store = memoryStore();
    underwriteCalls = [];
    const app = express();
    mountPaidScore({
      app,
      verifier: fakeVerifier,
      facilitator,
      network: "testnet",
      payTo: SELLER,
      store,
      poolAvailable: () => 100,
      clock: () => 1_800_000_000,
      cardStatus: async (w) => (w === NO_CARD ? null : { cardId: 1, active: true, limit: "50.0", onTimeRepayments: 2 }),
      underwrite: async (a) => {
        underwriteCalls.push(a);
        return { score: 740, limit: 50, topFactors: [{ factor: "income", text: "Income in 6 of 6 months" }] };
      },
    });
    await new Promise((r) => (server = app.listen(0, r)));
    base = `http://127.0.0.1:${server.address().port}`;
  }
  afterEach(() => new Promise((r) => (server ? server.close(r) : r())));

  const WALLET = ethers.Wallet.createRandom().address;
  const url = (w = WALLET) => `${base}/score?wallet=${w}`;
  const agentHeaders = { "x-test-agent": "7" };
  const payingFetch = () => {
    const client = new x402Client();
    client.register("eip155:*", new ExactEvmScheme(buyer));
    return wrapFetchWithPayment(fetch, client);
  };

  it("an unverified agent is turned away and is NEVER asked to pay", async () => {
    await boot();
    const r = await fetch(url());
    expect(r.status).to.equal(401);
    expect(r.headers.get("payment-required")).to.equal(null);
    expect(facilitator.calls.verify).to.have.length(0);
    expect(facilitator.calls.settle).to.have.length(0);
    expect(underwriteCalls).to.have.length(0);
  });

  it("a bad wallet is rejected before anything is charged", async () => {
    await boot();
    const r = await fetch(`${base}/score?wallet=nope`, { headers: agentHeaders });
    expect(r.status).to.equal(400);
    expect(facilitator.calls.settle).to.have.length(0);
  });

  it("a verified agent without payment gets a 402 for exactly 0.01 USDC to our wallet", async () => {
    await boot();
    const r = await fetch(url(), { headers: agentHeaders });
    expect(r.status).to.equal(402);
    const header = r.headers.get("payment-required");
    const body = header ? JSON.parse(Buffer.from(header, "base64").toString()) : await r.json();
    const a = body.accepts[0];
    expect(a.network).to.equal("eip155:11142220");
    expect(a.payTo.toLowerCase()).to.equal(SELLER.toLowerCase());
    expect(a.asset.toLowerCase()).to.equal(CFG.asset.toLowerCase()); // real USDC, not whatever "$0.01" resolves to
    expect(String(a.amount ?? a.maxAmountRequired)).to.equal("10000"); // 0.01 USDC, 6 decimals
    expect(a.extra).to.include({ name: "USDC", version: "2" });
    expect(underwriteCalls).to.have.length(0);
  });

  it("a verified agent that pays gets the score, and the payment settles through the facilitator once", async () => {
    await boot();
    const r = await payingFetch()(url(), { headers: agentHeaders });
    expect(r.status).to.equal(200);
    const body = await r.json();
    expect(body).to.include({ score: 740, limit: 50, agentId: "7" });
    expect(facilitator.calls.verify).to.have.length(1);
    expect(facilitator.calls.settle).to.have.length(1);
    expect(underwriteCalls[0]).to.deep.include({ poolAvailable: 100 });
    expect(underwriteCalls[0].wallets).to.deep.equal([WALLET]);
    expect(r.headers.get("payment-response")).to.be.a("string"); // the settlement receipt with the tx hash
  });

  it("dispute kit: the paid call is logged with the agent id and a hash of the human, never the nullifier", async () => {
    await boot();
    await payingFetch()(url(), { headers: agentHeaders });
    const log = store.load().disputeLog;
    expect(log).to.have.length(1);
    expect(log[0]).to.include({ kind: "score", agentId: "7", humanHash: humanHash(987654321n), score: 740 });
    expect(JSON.stringify(log)).to.not.include("987654321");
  });

  it("an invalid payment is refused and nothing is delivered", async () => {
    await boot({ valid: false });
    const r = await payingFetch()(url(), { headers: agentHeaders });
    expect(r.status).to.equal(402);
    expect(underwriteCalls).to.have.length(0);
    expect(facilitator.calls.settle).to.have.length(0);
  });

  it("a failed settlement does not deliver the score", async () => {
    await boot({ settle: false });
    const r = await payingFetch()(url(), { headers: agentHeaders });
    expect(r.status).to.not.equal(200);
    expect(JSON.stringify(await r.text().catch(() => ""))).to.not.include("740");
  });

  describe("card status", () => {
    const status = (w = WALLET) => `${base}/card/${w}/status`;

    it("refuses an unverified agent without asking for money", async () => {
      await boot();
      const r = await fetch(status());
      expect(r.status).to.equal(401);
      expect(r.headers.get("payment-required")).to.equal(null);
    });

    it("answers a verified agent only after it pays, and logs the call", async () => {
      await boot();
      expect((await fetch(status(), { headers: agentHeaders })).status).to.equal(402);
      const r = await payingFetch()(status(), { headers: agentHeaders });
      expect(r.status).to.equal(200);
      expect(await r.json()).to.deep.equal({ cardId: 1, active: true, limit: "50.0", onTimeRepayments: 2, agentId: "7" });
      expect(facilitator.calls.settle).to.have.length(1);
      expect(store.load().disputeLog[0]).to.include({ kind: "status", agentId: "7", wallet: WALLET.toLowerCase() });
    });

    it("never charges for a bad wallet or a wallet without a card", async () => {
      await boot();
      expect((await payingFetch()(status("nope"), { headers: agentHeaders })).status).to.equal(400);
      expect((await payingFetch()(status(NO_CARD), { headers: agentHeaders })).status).to.equal(404);
      expect(facilitator.calls.settle).to.have.length(0);
    });

    it("cannot be had for free by changing the spelling of the address", async () => {
      await boot();
      const variants = [`${base}/CARD/${WALLET}/STATUS`, status() + "/", `${base}/card/${WALLET}/st%61tus`, `${base}/SCORE?wallet=${WALLET}`, `${base}/score/?wallet=${WALLET}`];
      for (const u of variants) {
        expect((await fetch(u, { headers: agentHeaders })).status, u).to.not.equal(200);
        expect((await fetch(u)).status, u).to.not.equal(200);
      }
    });
  });

  it("configuration mistakes fail loudly", () => {
    const app = express();
    const base = { app, verifier: fakeVerifier, facilitator: fakeFacilitator(), underwrite: async () => ({}) };
    expect(() => mountPaidScore({ ...base, payTo: "nope" })).to.throw("payTo");
    expect(() => mountPaidScore({ ...base, payTo: SELLER, network: "ropsten" })).to.throw("network");
  });
});
