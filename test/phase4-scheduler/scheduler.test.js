const { expect } = require("chai");
const { buildPlan } = require("../../service/plan");
const { memoryStore } = require("../../service/store");
const { tick, GRACE_SEC } = require("../../service/scheduler");
const { deploy, HUMAN, U } = require("../helpers");

describe("Phase 4: scheduler (score, limit, freeze)", () => {
  let c, store;
  const NOW = 1_000_000;
  const PERIOD = 86400;
  const run = (now) => tick({ pool: c.pool, store, now });
  const card = () => c.pool.cards(1);

  beforeEach(async () => {
    c = await deploy();
    store = memoryStore();
    await c.pool.openCard(HUMAN, c.priya, c.agent);
    await c.spend(4);
    const plan = buildPlan({ cardId: 1, owed: U(4), count: 2, periodSec: PERIOD, now: NOW });
    store.save({ purchases: [], plans: [{ id: 1, ...plan }] });
  });

  it("does nothing before the due date", async () => {
    const db = await run(NOW + 10);
    expect(db.plans[0].status).to.equal("active");
    expect((await card()).frozen).to.equal(false);
  });

  it("two on-time repayments close the plan and raise the limit to 15", async () => {
    await c.repay(2);
    await run(NOW + PERIOD);
    await c.repay(2);
    const db = await run(NOW + PERIOD * 2);
    expect(db.plans[0].status).to.equal("closed");
    expect((await card()).limit).to.equal(U(15));
    expect((await card()).onTimeRepayments).to.equal(2);
  });

  it("does not count the same repayment twice", async () => {
    await c.repay(2);
    await run(NOW + 10);
    await run(NOW + 20);
    expect((await card()).onTimeRepayments).to.equal(1);
  });

  it("freezes a missed instalment, then unfreezes after full repayment", async () => {
    await run(NOW + PERIOD + GRACE_SEC + 1);
    expect((await card()).frozen).to.equal(true);
    await expect(c.spend(1)).to.be.revertedWithCustomError(c.pool, "CardFrozen");
    await c.repay(4);
    const db = await run(NOW + PERIOD * 2 + GRACE_SEC + 1);
    expect(db.plans[0].status).to.equal("closed");
    expect((await card()).frozen).to.equal(false);
  });

  it("gives no score for a late payment", async () => {
    await c.repay(4);
    await run(NOW + PERIOD * 2 + GRACE_SEC + 1);
    expect((await card()).onTimeRepayments).to.equal(0);
  });

  it("regression: a new purchase during a plan does not hide repayments", async () => {
    await c.repay(2);
    await c.spend(3); // owed is now 5, higher than at plan start
    const db = await run(NOW + PERIOD + GRACE_SEC + 1);
    expect(db.plans[0].instalments[0].status).to.not.equal("missed");
    expect((await card()).frozen).to.equal(false);
  });
});
