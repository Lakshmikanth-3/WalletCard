const { expect } = require("chai");
const { ethers } = require("hardhat");
const { scoreWallet, fetchHistory, MONTH, DAY } = require("../../service/underwriting");

const U = (n) => BigInt(Math.round(n * 1e6));
const NOW = 1_800_000_000;
const CLIENT = "0x" + "c".repeat(40);
const SHOP = "0x" + "5".repeat(40);

// Arun: 300 USDT from a client every month for 6 months, 150 spent per month, ~200 balance, 200 days old.
function arunHistory({ income = 300, spend = 150, months = 6, from = CLIENT } = {}) {
  const incoming = [], outgoing = [];
  for (let k = 0; k < months; k++) {
    incoming.push({ amount: U(income), ts: NOW - k * MONTH - DAY, from });
    outgoing.push({ amount: U(spend), ts: NOW - k * MONTH - 2 * DAY, to: SHOP });
  }
  return { incoming, outgoing, balances: [{ ts: NOW - DAY, balance: U(200) }, { ts: NOW - 30 * DAY, balance: U(200) }], firstSeen: NOW - 200 * DAY };
}

describe("Phase 7: underwriting agent (score and limit from wallet history)", () => {
  it("Arun from the PRD: regular income gets score ~740 and a 50 USDT limit", () => {
    const r = scoreWallet({ history: arunHistory(), now: NOW });
    expect(r.score).to.be.within(720, 760);
    expect(r.limit).to.equal(50);
  });

  it("explains the top 3 factors", () => {
    const r = scoreWallet({ history: arunHistory(), now: NOW });
    expect(r.topFactors).to.have.length(3);
    expect(r.topFactors[0].factor).to.equal("income");
    expect(r.topFactors[0].text).to.include("6 of the last 6");
  });

  it("an empty wallet gets no card (below 500)", () => {
    const r = scoreWallet({ history: { incoming: [], outgoing: [], balances: [], firstSeen: 0 }, now: NOW });
    expect(r.score).to.be.below(500);
    expect(r.limit).to.equal(0);
  });

  it("limit is capped at 30% of monthly income", () => {
    const r = scoreWallet({ history: arunHistory({ income: 40, spend: 10 }), now: NOW });
    expect(r.incomeCap).to.equal(12);
    expect(r.limit).to.be.at.most(12);
  });

  it("limit is capped by what the pool can lend", () => {
    expect(scoreWallet({ history: arunHistory(), now: NOW, poolAvailable: 10 }).limit).to.equal(10);
  });

  it("ignores transfers between the person's own wallets (anti-gaming)", () => {
    const me2 = "0x" + "b".repeat(40);
    const r = scoreWallet({ history: arunHistory({ from: me2 }), now: NOW, ownWallets: [me2] });
    expect(r.ignoredTransfers).to.equal(6);
    expect(r.limit).to.equal(0);
  });

  it("ignores round trips (money sent out and straight back)", () => {
    const h = arunHistory();
    h.outgoing = h.incoming.map((t) => ({ amount: t.amount, ts: t.ts + DAY, to: t.from })); // all income bounced back
    expect(scoreWallet({ history: h, now: NOW }).limit).to.equal(0);
  });

  it("ignores pool flows when told to (our own repayments are not income)", () => {
    const POOL = "0x" + "9".repeat(40);
    const r = scoreWallet({ history: arunHistory({ from: POOL }), now: NOW, exclude: [POOL] });
    expect(r.limit).to.equal(0);
  });

  it("repayment history moves the score: on-time up, missed down", () => {
    const base = scoreWallet({ history: arunHistory(), now: NOW }).score;
    const good = scoreWallet({ history: arunHistory(), now: NOW, repayment: { onTime: 4, late: 0, missed: 0 } });
    const bad = scoreWallet({ history: arunHistory(), now: NOW, repayment: { onTime: 1, late: 0, missed: 2 } }).score;
    expect(good.score).to.be.above(base + 50);
    expect(good.limit).to.be.above(50); // the "limit grew" moment
    expect(bad).to.be.below(base);
  });

  it("reads real Transfer logs from a chain", async () => {
    const [, w, other] = await ethers.getSigners();
    const usdt = await (await ethers.getContractFactory("MockUSDT")).deploy();
    await usdt.mint(w, U(100));
    await usdt.connect(w).transfer(other, U(30));
    const h = await fetchHistory({ provider: ethers.provider, token: await usdt.getAddress(), wallets: [w.address], fromBlock: 0, chunk: 2 });
    expect(h.incoming).to.have.length(1);
    expect(h.incoming[0].amount).to.equal(U(100));
    expect(h.outgoing[0].amount).to.equal(U(30));
    expect(h.outgoing[0].to.toLowerCase()).to.equal(other.address.toLowerCase());
    expect(h.balances.at(-1).balance).to.equal(U(70));
  });
});
