const { expect } = require("chai");
const { dueDatesFor } = require("../../service/plan");

const at = (iso) => Date.parse(iso) / 1000;
const iso = (sec) => new Date(sec * 1000).toISOString().slice(0, 16);
const monthly = (start, parts) => dueDatesFor({ type: "monthly", parts }, at(start));

describe("Phase 3: monthly dues follow the calendar (Altana caps reset each UTC month)", () => {
  it("never puts two instalments in one calendar month, from any day of a year", () => {
    for (let day = 0; day < 366; day++) {
      const start = at("2027-01-01T10:00:00Z") + day * 86400;
      const months = [start, ...dueDatesFor({ type: "monthly", parts: 6 }, start)].map((d) => iso(d).slice(0, 7));
      expect(new Set(months).size, iso(start)).to.equal(7);
    }
  });

  it("keeps the day of the month, using the last day of a shorter month", () => {
    expect(monthly("2027-01-31T10:00:00Z", 3).map(iso)).to.deep.equal(["2027-02-28T10:00", "2027-03-31T10:00", "2027-04-30T10:00"]);
    expect(monthly("2027-12-15T23:30:00Z", 2).map(iso)).to.deep.equal(["2028-01-15T23:30", "2028-02-15T23:30"]);
  });

  it("demo mode still compresses a month to seconds", () => {
    expect(dueDatesFor({ type: "monthly", parts: 2 }, 1000, { monthSec: 60 })).to.deep.equal([1060, 1120]);
  });
});
