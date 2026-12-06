const { expect } = require("chai");
const { ethers } = require("hardhat");
const crypto = require("crypto");
const { createCheckout } = require("../../service/checkout");
const { createVault } = require("../../service/vault");
const { buildPlan, feeFor } = require("../../service/plan");
const { tick } = require("../../service/scheduler");
const { memoryStore } = require("../../service/store");
const { deploy, HUMAN, U } = require("../helpers");

const T = 1_800_000_000;

describe("Phase 22: platform fee collected with the last instalment", () => {
  it("feeFor takes basis points of the purchase", () => {
    expect(feeFor(U(20), 200)).to.equal(U(20) / 50n); // 2% of 20 = 0.4
    expect(feeFor(U(20), 0)).to.equal(0n);
  });

  it("buildPlan puts the fee only in the last instalment", () => {
    const p = buildPlan({ cardId: 1, owed: U(20) + 400000n, now: T, dueDates: [T + 1, T + 2, T + 3, T + 4], fee: 400000n });
    expect(p.instalments.map((i) => i.amount)).to.deep.equal([U(5), U(5), U(5), U(5) + 400000n].map(String));
    expect(p.cap).to.equal((U(5) + 400000n).toString());
    expect(p.fee).to.equal("400000");
    expect(() => buildPlan({ cardId: 1, owed: U(1), now: T, dueDates: [T + 1], fee: U(1) })).to.throw("bad fee");
  });

  async function setup(feeTo, limit = 50) {
    const c = await deploy();
    await c.pool.openCard(HUMAN, c.priya, c.agent);
    await c.pool.setLimit(1, U(limit));
    const store = memoryStore();
    const vault = createVault({ key: crypto.randomBytes(32), store, clock: () => T });
    const card = vault.issue(1, "ARUN");
    const co = createCheckout({ pool: c.pool, store, vault, clock: () => T, feeBps: 200, feeTo });
    return { c, store, card, co };
  }

  it("checkout pays the platform, adds the fee to the debt and the plan closes once all is repaid", async () => {
    const feeTo = ethers.Wallet.createRandom().address;
    const { c, store, card, co } = await setup(feeTo);
    const r = await co.checkout({ ...card, merchant: c.merchant.address, amount: "20", plan: { type: "weekly", parts: 4 } });
    expect(r.plan.startOwed).to.equal((U(20) + 400000n).toString());
    expect(r.plan.instalments.at(-1).amount).to.equal((U(5) + 400000n).toString());
    expect((await c.pool.cards(1)).owed).to.equal(U(20) + 400000n);
    expect(await c.usdt.balanceOf(feeTo)).to.equal(400000n);
    expect(store.load().purchases).to.have.length(1); // the fee is not a purchase
    await c.repay(20.4);
    await tick({ pool: c.pool, store, now: T + 7 * 86400 });
    expect(store.load().plans[0].status).to.equal("closed");
  });

  it("refuses a purchase that fits the limit only without the fee", async () => {
    const { c, card, co } = await setup(ethers.Wallet.createRandom().address, 50);
    await c.pool.payFor(1, c.merchant, U(30), ethers.ZeroHash); // 30 already owed, 20 left
    let err;
    try { await co.checkout({ ...card, merchant: c.merchant.address, amount: "19.9", plan: { type: "full" } }); } catch (e) { err = e; }
    expect(err.status).to.equal(402);
    expect(err.message).to.include("platform fee");
  });

  it("no fee address means no fee", async () => {
    const { c, card, co } = await setup(null);
    const r = await co.checkout({ ...card, merchant: c.merchant.address, amount: "20", plan: { type: "full" } });
    expect(r.plan.fee).to.equal("0");
    expect((await c.pool.cards(1)).owed).to.equal(U(20));
  });
});
