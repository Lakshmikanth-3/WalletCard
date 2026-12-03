const { expect } = require("chai");
const { ethers } = require("hardhat");
const { createIncomeWatcher } = require("../../service/income-watcher");
const { createSessionExecutor, onIncoming } = require("../../service/payment-agent");
const { buildRepaySession } = require("../../service/altana");
const { buildPlan, WEEK } = require("../../service/plan");
const { memoryStore } = require("../../service/store");
const { deploy, HUMAN, U } = require("../helpers");

describe("Phase 18: pays when you get paid (income watcher)", () => {
  let c, store, seen, watcher;
  const T = 1_800_000_000;

  beforeEach(async () => {
    c = await deploy();
    await c.pool.openCard(HUMAN, c.priya, c.agent);
    await c.pool.setLimit(1, U(50));
    await c.pool.payFor(1, c.merchant, U(10), ethers.ZeroHash);
    store = memoryStore();
    store.save({ purchases: [], plans: [{ id: 1, ...buildPlan({ cardId: 1, owed: U(10), count: 2, periodSec: WEEK, now: T, repaid: 0n }) }] });
    seen = [];
    watcher = createIncomeWatcher({ provider: ethers.provider, tokenAddress: await c.usdt.getAddress(), pool: c.pool, store, onIncome: async (id, a) => seen.push([id, a]) });
  });

  it("ignores history from before it started, then reports new income once", async () => {
    await c.usdt.mint(c.priya, U(100)); // old
    await watcher.poll();
    expect(seen).to.have.length(0);
    await c.usdt.mint(c.priya, U(30));
    await watcher.poll();
    await watcher.poll();
    expect(seen).to.deep.equal([[1, U(30)]]);
  });

  it("adds up several payments", async () => {
    await watcher.poll();
    await c.usdt.mint(c.priya, U(3));
    await c.usdt.mint(c.priya, U(4));
    await watcher.poll();
    expect(seen).to.deep.equal([[1, U(7)]]);
  });

  it("does not count money coming from the card pool, or transfers to other people", async () => {
    await watcher.poll();
    await c.pool.payFor(1, c.priya.address, U(1), ethers.ZeroHash); // pool -> holder
    await c.usdt.mint(c.stranger, U(50));
    await watcher.poll();
    expect(seen).to.have.length(0);
  });

  it("only watches cards with an open plan", async () => {
    await watcher.poll();
    store.save({ purchases: [], plans: [] });
    await c.usdt.mint(c.priya, U(9));
    await watcher.poll();
    expect(seen).to.have.length(0);
  });

  it("a network error loses nothing: the same blocks are read again", async () => {
    let fail = true;
    const flaky = { getBlockNumber: () => ethers.provider.getBlockNumber(), getLogs: async (q) => { if (fail) throw new Error("fetch failed"); return ethers.provider.getLogs(q); } };
    const w = createIncomeWatcher({ provider: flaky, tokenAddress: await c.usdt.getAddress(), pool: c.pool, store, onIncome: async (id, a) => seen.push([id, a]) });
    await w.poll();
    await c.usdt.mint(c.priya, U(5));
    await w.poll().catch(() => {});
    expect(seen).to.have.length(0);
    fail = false;
    await w.poll();
    expect(seen).to.deep.equal([[1, U(5)]]);
  });

  it("end to end: income arrives and the next instalment is repaid early", async () => {
    const session = buildRepaySession({ cardPool: await c.pool.getAddress(), token: await c.usdt.getAddress(), cardId: 1, instalment: U(5).toString(), count: 2, periodSec: WEEK, expiresAt: T + 3 * WEEK });
    const executor = createSessionExecutor({ pool: c.pool, token: c.usdt, signer: c.priya, session, clock: () => T });
    const w = createIncomeWatcher({ provider: ethers.provider, tokenAddress: await c.usdt.getAddress(), pool: c.pool, store, onIncome: (cardId, amount) => onIncoming({ pool: c.pool, store, executor, cardId, amount }) });
    await w.poll();
    await c.usdt.mint(c.priya, U(100)); // a client pays
    await w.poll();
    expect((await c.pool.cards(1)).owed).to.equal(U(5)); // one instalment, not everything
  });
});
