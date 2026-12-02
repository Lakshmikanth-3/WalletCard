const { expect } = require("chai");
const { buildPlan } = require("../../service/plan");
const { buildRepaySession, checkCall } = require("../../service/altana");
const { limitFor } = require("../../service/score");

const POOL = "0x" + "1".repeat(40);
const TOKEN = "0x" + "2".repeat(40);

describe("Phase 3: instalments, session policy, score", () => {
  const base = { cardId: 1, periodSec: 100, now: 1000 };

  it("splits 4 USDT into 2 x 2 with due dates", () => {
    const p = buildPlan({ ...base, owed: 4000000n, count: 2 });
    expect(p.instalments.map((i) => i.amount)).to.deep.equal(["2000000", "2000000"]);
    expect(p.instalments.map((i) => i.dueAt)).to.deep.equal([1100, 1200]);
  });

  it("loses no base units on uneven splits", () => {
    const p = buildPlan({ ...base, owed: 1000003n, count: 4 });
    expect(p.instalments.reduce((s, i) => s + BigInt(i.amount), 0n)).to.equal(1000003n);
    expect(p.cap).to.equal("250003");
  });

  it("rejects bad counts and zero debt", () => {
    expect(() => buildPlan({ ...base, owed: 4n, count: 3 })).to.throw("count");
    expect(() => buildPlan({ ...base, owed: 0n, count: 2 })).to.throw("nothing owed");
  });

  describe("session policy (local model, not Altana itself)", () => {
    const s = buildRepaySession({ cardPool: POOL, token: TOKEN, cardId: 1, instalment: "2000000", count: 2, periodSec: 100, expiresAt: 2000 });
    const repay = { to: POOL, selector: "repay(uint256,uint256)", cardId: 1, amount: 2000000n, now: 1500 };

    it("allows an instalment repayment", () => expect(checkCall(s, repay)).to.equal(null));
    it("blocks over the cap", () => expect(checkCall(s, { ...repay, amount: 2000001n })).to.equal("over cap"));
    it("blocks a second spend in the same period", () => expect(checkCall(s, { ...repay, spentThisPeriod: 1n })).to.equal("over cap"));
    it("blocks after expiry", () => expect(checkCall(s, { ...repay, now: 2001 })).to.equal("expired"));
    it("blocks another card", () => expect(checkCall(s, { ...repay, cardId: 2 })).to.equal("wrong card"));
    it("blocks token transfers", () =>
      expect(checkCall(s, { ...repay, to: TOKEN, selector: "transfer(address,uint256)" })).to.equal("not allowlisted"));
    it("blocks approving another spender", () =>
      expect(checkCall(s, { ...repay, to: TOKEN, selector: "approve(address,uint256)", spender: TOKEN })).to.equal("wrong spender"));
  });

  it("raises limits by tier", () => {
    expect([0, 1, 2, 4, 5, 20].map((n) => limitFor(n))).to.deep.equal([5, 5, 15, 15, 30, 30]);
  });
});
