const { expect } = require("chai");
const { buildPlan, dueDatesFor } = require("../../service/plan");

describe("Phase 3b: plan choices (full / weekly / monthly / date)", () => {
  const W = 7 * 86400, M = 30 * 86400, now = 1000;

  it("weekly 4 gives four weekly dates", () =>
    expect(dueDatesFor({ type: "weekly", parts: 4 }, now)).to.deep.equal([1, 2, 3, 4].map((i) => now + W * i)));
  it("monthly 3 gives three monthly dates", () =>
    expect(dueDatesFor({ type: "monthly", parts: 3 }, now)).to.deep.equal([1, 2, 3].map((i) => Date.UTC(1970, i, 1, 0, 16, 40) / 1000)));
  it("full pays at one statement date", () => expect(dueDatesFor({ type: "full" }, now)).to.deep.equal([now + M]));
  it("chosen date must be in the future and not too far", () => {
    expect(dueDatesFor({ type: "date", date: now + 86400 }, now)).to.deep.equal([now + 86400]);
    expect(() => dueDatesFor({ type: "date", date: now - 1 }, now)).to.throw("future");
    expect(() => dueDatesFor({ type: "date", date: now + 400 * 86400 }, now)).to.throw("far");
  });
  it("rejects parts that the type does not allow", () => {
    expect(() => dueDatesFor({ type: "weekly", parts: 3 }, now)).to.throw("2 or 4");
    expect(() => dueDatesFor({ type: "monthly", parts: 5 }, now)).to.throw("2 or 3 or 6");
    expect(() => dueDatesFor({ type: "yearly" }, now)).to.throw("plan type");
  });
  it("demo mode compresses time", () =>
    expect(dueDatesFor({ type: "weekly", parts: 2 }, now, { weekSec: 60 })).to.deep.equal([now + 60, now + 120]));
  it("builds a 6-part plan with no lost units", () => {
    const p = buildPlan({ cardId: 1, owed: 10000001n, now, dueDates: dueDatesFor({ type: "monthly", parts: 6 }, now) });
    expect(p.instalments.reduce((s, i) => s + BigInt(i.amount), 0n)).to.equal(10000001n);
    expect(p.lastDue).to.equal(Date.UTC(1970, 6, 1, 0, 16, 40) / 1000);
  });
});
