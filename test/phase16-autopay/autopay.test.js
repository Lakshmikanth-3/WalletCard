const { expect } = require("chai");
const { ethers } = require("hardhat");
const { createAutopay, periodFor } = require("../../service/autopay");
const { buildPlan, dueDatesFor, WEEK } = require("../../service/plan");
const { memoryStore } = require("../../service/store");
const { deploy, HUMAN, U } = require("../helpers");

// Fake Altana SDK + client: records calls, no network. (The real flow is proven live on Sepolia.)
function fakeSdk(over = {}) {
  const calls = { grant: [], execute: [], deserialize: 0, serialize: 0, wallets: 0 };
  let walletAddr = over.walletAddress;
  const client = {
    async createWallet() { calls.wallets++; return { address: walletAddr }; },
    async execute(o) { calls.execute.push(o); return { transactionHash: "0x" + "aa".repeat(32) }; },
    async grantSession(o) {
      calls.grant.push(o);
      if (over.failGrant) return { status: "failed", legs: [] };
      return { status: "granted", session: { id: "sess", expiry: o.expiry } };
    },
    async revokeSession() { return { status: "revoked", transactionHash: "0x" + "bb".repeat(32), legs: [] }; },
  };
  return {
    calls,
    createClient: () => client,
    CELO: {}, CELO_SEPOLIA: {},
    signerFromPrivateKey: (k) => ({ k }),
    serializeSession: (s) => { calls.serialize++; return { ...s, serialized: true }; },
    deserializeSession: (stored, signer) => { calls.deserialize++; return { ...stored, signer }; },
  };
}

describe("Phase 16: auto-repay agent (Altana session wired to the plan loop)", () => {
  let c, store, sdk, T, logs, poolAbi, tokenAbi;
  const log = (m) => logs.push(m);
  const KEY = ethers.Wallet.createRandom().privateKey, SKEY = ethers.Wallet.createRandom().privateKey;

  const make = (extra = {}) =>
    createAutopay({ sdk, pool: c.pool, token: c.usdt, store, adminKey: KEY, sessionKey: SKEY, poolAbi, tokenAbi, network: "testnet", appCode: "celo_x", log, clock: () => T, ...extra });

  async function openPlan(holder, choice = { type: "weekly", parts: 2 }, amount = 10) {
    await c.pool.openCard(ethers.id("h" + holder.address), holder, ethers.ZeroAddress);
    const id = await c.pool.cardOfWallet(holder.address);
    await c.pool.setLimit(id, U(50));
    await c.pool.payFor(id, c.merchant, U(amount), ethers.ZeroHash);
    const dueDates = dueDatesFor(choice, T);
    const db = store.load();
    db.plans.push({ id: db.plans.length + 1, ...buildPlan({ cardId: id, owed: U(amount), now: T, dueDates, repaid: 0n }), choice });
    store.save(db);
    return id;
  }

  beforeEach(async () => {
    c = await deploy();
    T = 1_800_000_000;
    logs = [];
    store = memoryStore();
    sdk = fakeSdk({ walletAddress: c.priya.address });
    poolAbi = JSON.parse(c.pool.interface.formatJson());
    tokenAbi = JSON.parse(c.usdt.interface.formatJson());
  });

  it("grants one session for its own wallet's plan, limited to repay, and saves it with the plan", async () => {
    await openPlan(c.priya);
    await make().ensureSessions();
    expect(sdk.calls.grant).to.have.length(1);
    const g = sdk.calls.grant[0];
    expect(g.permissions.calls).to.deep.equal([{ to: await c.pool.getAddress(), signature: "repay(uint256,uint256)" }]);
    expect(g.permissions.spend[0]).to.include({ period: "week", limit: U(5) }); // weekly plan: cap = one instalment
    expect(g.expiry).to.equal(T + 2 * WEEK + 2 * 86400); // last due date + 2 days
    expect(store.load().plans[0].session).to.include({ serialized: true });
    expect(sdk.calls.execute).to.have.length(1); // the one-time approve
  });

  it("does not grant twice, and ignores a plan whose card belongs to someone else", async () => {
    await openPlan(c.priya);
    await openPlan(c.priya2);
    const ap = make();
    await ap.ensureSessions();
    await ap.ensureSessions();
    expect(sdk.calls.grant).to.have.length(1); // priya2's card is not our wallet's
  });

  it("repays a due instalment through the session", async () => {
    await openPlan(c.priya);
    const ap = make();
    const done = await ap.tick(T + WEEK);
    expect(done).to.have.length(1);
    const repay = sdk.calls.execute.at(-1);
    expect(c.pool.interface.parseTransaction({ data: repay.calls[0].data }).name).to.equal("repay");
    expect(String(c.pool.interface.parseTransaction({ data: repay.calls[0].data }).args[1])).to.equal(String(U(5)));
  });

  it("after a restart it reuses the saved session instead of granting again", async () => {
    await openPlan(c.priya);
    await make().ensureSessions();
    const second = make();
    await second.ensureSessions();
    expect(sdk.calls.grant).to.have.length(1);
    expect(sdk.calls.deserialize).to.equal(1);
  });

  it("a failed grant leaves the plan without a session and is retried next tick", async () => {
    await openPlan(c.priya);
    sdk = fakeSdk({ walletAddress: c.priya.address, failGrant: true });
    const ap = make();
    await ap.ensureSessions();
    expect(store.load().plans[0].session).to.equal(undefined);
    expect(logs.join(" ")).to.include("could not set up the session");
    await ap.ensureSessions();
    expect(sdk.calls.grant).to.have.length(2); // tried again
  });

  it("matches the Altana period to the plan, and caps a short demo period at the whole plan", async () => {
    expect(periodFor({ choice: { type: "weekly" } })).to.equal("week");
    expect(periodFor({ choice: { type: "monthly" } })).to.equal("month");
    expect(periodFor({ choice: { type: "full" } })).to.equal("year");
    expect(periodFor({ choice: { type: "weekly" } }, "day")).to.equal("day");
    await openPlan(c.priya);
    await make({ periodOverride: "day" }).ensureSessions();
    expect(sdk.calls.grant[0].permissions.spend[0]).to.include({ period: "day", limit: U(10) });
  });

  it("revoke stops the agent for that card", async () => {
    const id = await openPlan(c.priya);
    const ap = make();
    await ap.ensureSessions();
    expect(await ap.revoke(Number(id))).to.equal("0x" + "bb".repeat(32));
    let err;
    await ap.revoke(Number(id)).catch((e) => (err = e));
    expect(err.message).to.include("no session");
  });

  it("refuses mainnet and missing keys", () => {
    expect(() => make({ network: "mainnet" })).to.throw("testnet only");
    expect(() => make({ adminKey: "" })).to.throw("required");
  });
});
