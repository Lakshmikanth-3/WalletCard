const { expect } = require("chai");
const { ethers } = require("hardhat");
const { buildPlan, dueDatesFor, WEEK } = require("../../service/plan");
const { buildRepaySession } = require("../../service/altana");
const { createSessionExecutor, runDue, onIncoming } = require("../../service/payment-agent");
const { memoryStore } = require("../../service/store");
const { tick } = require("../../service/scheduler");
const { deploy, HUMAN, U } = require("../helpers");

describe("Phase 9: payment agent (session key, auto-repay, pay-when-paid)", () => {
  const T0 = 1_800_000_000;
  let c, store, now, session, ex;
  const logs = [];
  const log = (m) => logs.push(m);

  beforeEach(async () => {
    logs.length = 0;
    c = await deploy();
    now = T0;
    store = memoryStore();
    await c.pool.openCard(HUMAN, c.priya, c.agent);
    await c.pool.setLimit(1, U(50));
    await c.pool.payFor(1, c.merchant, U(40), ethers.ZeroHash); // the 40 USDT dev tool
    const dueDates = dueDatesFor({ type: "weekly", parts: 4 }, T0);
    const plan = buildPlan({ cardId: 1, owed: U(40), now: T0, dueDates, repaid: await c.pool.totalRepaid(1) });
    store.save({ purchases: [], plans: [{ id: 1, ...plan }] });
    session = buildRepaySession({
      cardPool: await c.pool.getAddress(),
      token: await c.usdt.getAddress(),
      cardId: 1,
      instalment: plan.cap,
      count: 4,
      periodSec: WEEK,
      expiresAt: plan.lastDue + 2 * 86400,
    });
    ex = createSessionExecutor({ pool: c.pool, token: c.usdt, signer: c.priya, session, clock: () => now });
  });

  const env = () => ({ pool: c.pool, token: c.usdt, store, executorFor: () => ex, walletFor: () => c.priya.address, log });
  const run = () => runDue({ ...env(), now });
  const owed = async () => (await c.pool.cards(1)).owed;

  it("does nothing before the first due date", async () => {
    now = T0 + 3 * 86400;
    expect(await run()).to.have.length(0);
    expect(await owed()).to.equal(U(40));
  });

  it("repays 10 USDT every Monday on its own, and the limit grows after the plan", async () => {
    for (let week = 1; week <= 4; week++) {
      now = T0 + week * WEEK;
      expect(await run()).to.have.length(1);
      await tick({ pool: c.pool, store, now });
      expect(await owed()).to.equal(U(40 - 10 * week));
    }
    const card = await c.pool.cards(1);
    expect(card.onTimeRepayments).to.equal(4);
    expect(store.load().plans[0].status).to.equal("closed");
  });

  it("the chain-side policy refuses an over-cap repayment (W5)", async () => {
    let err;
    await ex.repay(1, U(11)).catch((e) => (err = e));
    expect(err.message).to.include("over cap");
    expect(await owed()).to.equal(U(40));
  });

  it("only one instalment per period, even if asked twice", async () => {
    now = T0 + WEEK;
    await ex.repay(1, U(10));
    let err;
    await ex.repay(1, U(1)).catch((e) => (err = e));
    expect(err.message).to.include("over cap");
    now += WEEK + 1; // next period
    await ex.repay(1, U(10));
    expect(await owed()).to.equal(U(20));
  });

  it("refuses another card, and refuses after the session expires", async () => {
    let err;
    await ex.repay(2, U(1)).catch((e) => (err = e));
    expect(err.message).to.include("wrong card");
    now = session.expiresAt + 1;
    await ex.repay(1, U(1)).catch((e) => (err = e));
    expect(err.message).to.include("expired");
  });

  it("revoke stops the agent; the missed instalment freezes the card (W7)", async () => {
    ex.revoke();
    now = T0 + WEEK;
    expect(await run()).to.have.length(0);
    expect(logs.join("\n")).to.include("session revoked");
    await tick({ pool: c.pool, store, now: T0 + WEEK + 3601 });
    expect((await c.pool.cards(1)).frozen).to.equal(true);
    expect(await owed()).to.equal(U(40)); // the debt did not go away
  });

  it("low balance: retries once after 24h, then repays", async () => {
    const bal = await c.usdt.balanceOf(c.priya);
    await c.usdt.connect(c.priya).transfer(c.stranger, bal); // empty wallet
    now = T0 + WEEK;
    await run();
    expect(logs.join("\n")).to.include("low balance, retry in 24h");
    await c.usdt.mint(c.priya, U(20)); // paid by a client
    now += 3600;
    expect(await run()).to.have.length(0); // still waiting for the 24h retry
    now += 86400;
    expect(await run()).to.have.length(1);
    expect(await owed()).to.equal(U(30));
  });

  it("pays when you get paid: income arrives, next instalment is repaid early", async () => {
    now = T0 + 2 * 86400;
    const r = await onIncoming({ pool: c.pool, store, executor: ex, cardId: 1, amount: U(100), log });
    expect(r.amount).to.equal(U(10)); // one instalment, not the whole 100
    expect(await owed()).to.equal(U(30));
    await tick({ pool: c.pool, store, now });
    expect((await c.pool.cards(1)).onTimeRepayments).to.equal(1);
  });

  it("early repayment is limited to the income that arrived", async () => {
    const r = await onIncoming({ pool: c.pool, store, executor: ex, cardId: 1, amount: U(4), log });
    expect(r.amount).to.equal(U(4));
  });

  it("a second income in the same period is refused by the cap, not paid", async () => {
    await onIncoming({ pool: c.pool, store, executor: ex, cardId: 1, amount: U(100), log });
    const again = await onIncoming({ pool: c.pool, store, executor: ex, cardId: 1, amount: U(100), log });
    expect(again).to.equal(null);
    expect(await owed()).to.equal(U(30));
  });

  it("nothing to repay early when there is no plan", async () => {
    store.save({ purchases: [], plans: [] });
    expect(await onIncoming({ pool: c.pool, store, executor: ex, cardId: 1, amount: U(5), log })).to.equal(null);
  });
});
