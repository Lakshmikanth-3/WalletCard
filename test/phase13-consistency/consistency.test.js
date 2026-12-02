const { expect } = require("chai");
const { ethers } = require("hardhat");
const crypto = require("crypto");
const { readUntil } = require("../../service/chain-read");
const { createCheckout } = require("../../service/checkout");
const { createVault } = require("../../service/vault");
const { buildPlan, dueDatesFor } = require("../../service/plan");
const { tick } = require("../../service/scheduler");
const { memoryStore } = require("../../service/store");
const { deploy, HUMAN, U } = require("../helpers");

// A pool whose `cards()` answers from the FIRST read it ever made for that card, like a lagging RPC
// node that has not yet seen our transactions. (Seen live: "owed 10" a second after repaying it.)
function stalePool(pool) {
  const first = new Map();
  return new Proxy(pool, {
    get(target, prop) {
      if (prop === "cards") {
        return async (id) => {
          if (!first.has(String(id))) first.set(String(id), await target.cards(id));
          return first.get(String(id));
        };
      }
      const v = Reflect.get(target, prop);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

describe("Phase 13: correct behaviour on a lagging RPC node", () => {
  describe("readUntil", () => {
    const noSleep = async () => {};
    it("polls until the value shows what was written", async () => {
      let n = 0;
      expect(await readUntil(async () => ++n, (v) => v >= 3, { sleep: noSleep })).to.equal(3);
    });
    it("gives up after the limit and returns the last value instead of throwing", async () => {
      let n = 0;
      expect(await readUntil(async () => ++n, () => false, { tries: 4, sleep: noSleep })).to.equal(4);
    });
    it("does not poll when the first read is already right", async () => {
      let n = 0;
      await readUntil(async () => ++n, () => true, { sleep: noSleep });
      expect(n).to.equal(1);
    });
  });

  it("checkout builds the right plan even if the node still shows the old debt", async () => {
    const c = await deploy();
    await c.pool.openCard(HUMAN, c.priya, c.agent);
    await c.pool.setLimit(1, U(50));
    const store = memoryStore();
    const vault = createVault({ key: crypto.randomBytes(32), store, clock: () => 1_800_000_000 });
    const card = vault.issue(1, "ARUN");
    const co = createCheckout({ pool: stalePool(c.pool), store, vault, clock: () => 1_800_000_000 });
    const r = await co.checkout({ ...card, merchant: c.merchant.address, amount: "20", plan: { type: "weekly", parts: 4 } });
    expect(r.plan.instalments.map((i) => i.amount)).to.deep.equal(Array(4).fill(U(5).toString()));
    expect(r.plan.startOwed).to.equal(U(20).toString());
    expect((await c.pool.cards(1)).owed).to.equal(U(20n)); // chain state is right too
  });

  it("scheduler still raises the limit when reads after its own writes are stale", async () => {
    const c = await deploy();
    await c.pool.openCard(HUMAN, c.priya, c.agent);
    await c.pool.payFor(1, c.merchant, U(4), ethers.ZeroHash);
    const store = memoryStore();
    const T = 1_000_000;
    store.save({ purchases: [], plans: [{ id: 1, ...buildPlan({ cardId: 1, owed: U(4), now: T, dueDates: dueDatesFor({ type: "weekly", parts: 2 }, T), repaid: 0n }) }] });
    await c.repay(4); // both instalments paid before the tick
    await tick({ pool: stalePool(c.pool), store, now: T + 7 * 86400 });
    const card = await c.pool.cards(1);
    expect(card.onTimeRepayments).to.equal(2);
    expect(card.limit).to.equal(U(15)); // would stay at 5 if the count had been re-read stale
    expect(store.load().plans[0].status).to.equal("closed");
  });
});
