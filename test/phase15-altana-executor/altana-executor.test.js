const { expect } = require("chai");
const { ethers } = require("hardhat");
const { createAltanaExecutor, grantRepaySession, makeClient, loadSdk, NATIVE } = require("../../service/altana-executor");
const { runDue } = require("../../service/payment-agent");
const { buildPlan } = require("../../service/plan");
const { memoryStore } = require("../../service/store");
const { deploy, HUMAN, U } = require("../helpers");

// Records every Altana call; no network. (The real flow is proven live in scripts/altana-sepolia-demo.mjs.)
function fakeClient({ grantStatus = "granted", revokeStatus = "revoked", failExecute = false } = {}) {
  const calls = { execute: [], grantSession: [], revokeSession: [] };
  return {
    calls,
    async execute(o) {
      calls.execute.push(o);
      if (failExecute) throw new Error("This session key is not allowed to make this call.");
      return { transactionHash: "0x" + "11".repeat(32) };
    },
    async grantSession(o) {
      calls.grantSession.push(o);
      return { status: grantStatus, transactionHash: "0x" + "22".repeat(32), session: { id: "sess-1", expiry: o.expiry } };
    },
    async revokeSession(o) {
      calls.revokeSession.push(o);
      return { status: revokeStatus, transactionHash: "0x" + "33".repeat(32), legs: [] };
    },
  };
}

describe("Phase 15: real Altana executor (interface and wiring)", () => {
  let c, poolAbi, tokenAbi, poolAddr, tokenAddr;
  beforeEach(async () => {
    c = await deploy();
    poolAddr = await c.pool.getAddress();
    tokenAddr = await c.usdt.getAddress();
    poolAbi = c.pool.interface.fragments.map((f) => f.format("json")).map((j) => JSON.parse(j));
    tokenAbi = c.usdt.interface.fragments.map((f) => f.format("json")).map((j) => JSON.parse(j));
  });

  it("repay sends exactly one call to CardPool with the right encoded data, through the session", async () => {
    const client = fakeClient();
    const session = { id: "s" };
    const ex = createAltanaExecutor({ client, wallet: {}, adminSigner: {}, session, pool: poolAddr, poolAbi });
    expect(await ex.repay(2, U(10))).to.equal("0x" + "11".repeat(32));
    const o = client.calls.execute[0];
    expect(o.session).to.equal(session);
    expect(o.calls).to.have.length(1);
    expect(o.calls[0].to).to.equal(poolAddr);
    expect(c.pool.interface.parseTransaction({ data: o.calls[0].data }).args.map(String)).to.deep.equal(["2", String(U(10))]);
    expect(o).to.not.have.property("signer"); // the session path never uses the admin signer
  });

  it("grantRepaySession approves the plan total once, then grants a session limited to CardPool", async () => {
    const client = fakeClient();
    const admin = { who: "admin" }, sessionSigner = { who: "agent" };
    const plan = { total: U(40), cap: U(10), period: "week", expiry: 1_900_000_000 };
    const session = await grantRepaySession({ client, wallet: { a: 1 }, adminSigner: admin, sessionSigner, token: tokenAddr, pool: poolAddr, tokenAbi, plan });

    const approve = client.calls.execute[0];
    expect(approve.signer).to.equal(admin);
    expect(approve.calls[0].to).to.equal(tokenAddr);
    expect(c.usdt.interface.parseTransaction({ data: approve.calls[0].data }).args.map(String)).to.deep.equal([poolAddr, String(U(40))]);

    const g = client.calls.grantSession[0];
    expect(g.permissions.calls).to.deep.equal([{ to: poolAddr, signature: "repay(uint256,uint256)" }]); // ONLY CardPool.repay, nothing else
    expect(g.permissions.spend).to.deep.equal([{ limit: U(10), period: "week", token: tokenAddr }]);
    expect(g.expiry).to.equal(1_900_000_000);
    expect(g.sessionSigner).to.equal(sessionSigner); // the agent holds the key, not a throwaway in memory
    expect(g.feeToken).to.equal(NATIVE); // relay fees come out of the session, so it needs a fee cap too
    expect(session.id).to.equal("sess-1");
  });

  it("a failed grant is an error, never a silent success", async () => {
    const client = fakeClient({ grantStatus: "failed" });
    let err;
    await grantRepaySession({ client, wallet: {}, adminSigner: {}, sessionSigner: {}, token: tokenAddr, pool: poolAddr, tokenAbi, plan: { total: 1n, cap: 1n, expiry: 1 } }).catch((e) => (err = e));
    expect(err.message).to.include("grant failed");
  });

  it("revoke goes through the admin signer and fails loudly if not fully revoked", async () => {
    const admin = { who: "admin" }, wallet = { w: 1 }, session = { s: 1 };
    const client = fakeClient();
    const ex = createAltanaExecutor({ client, wallet, adminSigner: admin, session, pool: poolAddr, poolAbi });
    expect(await ex.revoke()).to.equal("0x" + "33".repeat(32));
    expect(client.calls.revokeSession[0]).to.deep.include({ wallet, signer: admin, session });

    const bad = createAltanaExecutor({ client: fakeClient({ revokeStatus: "failed" }), wallet, adminSigner: admin, session, pool: poolAddr, poolAbi });
    let err;
    await bad.revoke().catch((e) => (err = e));
    expect(err.message).to.include("revoke did not complete");
  });

  it("is a drop-in for the payment agent: runDue repays an instalment through Altana", async () => {
    await c.pool.openCard(HUMAN, c.priya, c.agent);
    await c.pool.setLimit(1, U(50));
    await c.pool.payFor(1, c.merchant, U(10), ethers.ZeroHash);
    const T = 1_800_000_000;
    const store = memoryStore();
    store.save({ purchases: [], plans: [{ id: 1, ...buildPlan({ cardId: 1, owed: U(10), now: T, dueDates: [T + 100], repaid: 0n }) }] });
    const client = fakeClient();
    const ex = createAltanaExecutor({ client, wallet: {}, adminSigner: {}, session: { s: 1 }, pool: poolAddr, poolAbi });
    const done = await runDue({ pool: c.pool, token: c.usdt, store, executorFor: () => ex, walletFor: () => c.priya.address, now: T + 100 });
    expect(done).to.have.length(1);
    const sent = c.pool.interface.parseTransaction({ data: client.calls.execute[0].calls[0].data });
    expect(sent.name).to.equal("repay");
    expect(String(sent.args[1])).to.equal(String(U(10)));
  });

  it("a refused session call is logged by the agent, not crashed on", async () => {
    await c.pool.openCard(HUMAN, c.priya, c.agent);
    await c.pool.setLimit(1, U(50));
    await c.pool.payFor(1, c.merchant, U(10), ethers.ZeroHash);
    const T = 1_800_000_000;
    const store = memoryStore();
    store.save({ purchases: [], plans: [{ id: 1, ...buildPlan({ cardId: 1, owed: U(10), now: T, dueDates: [T + 100], repaid: 0n }) }] });
    const logs = [];
    const ex = createAltanaExecutor({ client: fakeClient({ failExecute: true }), wallet: {}, adminSigner: {}, session: {}, pool: poolAddr, poolAbi });
    const done = await runDue({ pool: c.pool, token: c.usdt, store, executorFor: () => ex, walletFor: () => c.priya.address, now: T + 100, log: (m) => logs.push(m) });
    expect(done).to.have.length(0);
    expect(logs.join(" ")).to.include("not allowed to make this call");
  });

  it("the client carries our hackathon attribution code, and rejects a malformed one", async () => {
    const ok = await makeClient({ network: "testnet", appCode: "celo_7650b0ccabb0" });
    expect(ok.grantSession).to.be.a("function");
    for (const bad of ["Celo_ABC", "has space", "x".repeat(33)]) {
      let err;
      await makeClient({ appCode: bad }).catch((e) => (err = e));
      expect(err && err.message, bad).to.include("appCode");
    }
  });

  it("the ESM-only Altana SDK loads from this CommonJS service", async () => {
    const sdk = await loadSdk();
    expect(sdk.createClient).to.be.a("function");
    expect(sdk.CELO_SEPOLIA).to.be.an("object");
  });
});
