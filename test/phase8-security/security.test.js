const { expect } = require("chai");
const { evaluate } = require("../../service/security");

const NOW = 1_800_000_000;
const base = { amount: 10, merchant: "devtool", now: NOW, limit: 50, purchases: [{ at: NOW - 9e5, merchant: "devtool", amount: 10 }], trustedMerchants: [] };

describe("Phase 8: security agent rules", () => {
  it("allows a normal purchase", () => expect(evaluate(base)).to.deep.include({ decision: "allow", freeze: false }));

  it("blocks an amount above 3x the usual (only once there is history)", () => {
    const two = [...base.purchases, { at: NOW - 8e5, merchant: "devtool", amount: 10 }];
    expect(evaluate({ ...base, purchases: two, amount: 31 }).hits).to.deep.equal(["unusual_amount"]);
    expect(evaluate({ ...base, purchases: two, amount: 29 }).decision).to.equal("allow");
    expect(evaluate({ ...base, amount: 31, limit: 100 }).decision).to.equal("allow"); // one purchase = no baseline
  });

  it("blocks (no freeze) a new merchant with an amount above half the limit", () => {
    const r = evaluate({ ...base, merchant: "unknown-store", amount: 26 });
    expect(r).to.include({ decision: "block", freeze: false });
    expect(r.hits).to.deep.equal(["new_merchant_large"]);
    expect(evaluate({ ...base, merchant: "unknown-store", amount: 25 }).decision).to.equal("allow");
  });

  it("a merchant the user confirmed is no longer new", () => {
    expect(evaluate({ ...base, merchant: "Unknown-Store", amount: 40, trustedMerchants: ["unknown-store"] }).decision).to.equal("allow");
  });

  it("the 3rd attempt in 5 minutes is blocked AND freezes the card (the PRD fraud demo)", () => {
    const attempts = [
      { at: NOW - 100, merchant: "x", amount: 15, outcome: "allowed" },
      { at: NOW - 50, merchant: "x", amount: 15, outcome: "blocked" },
    ];
    const r = evaluate({ ...base, merchant: "x", amount: 15, attempts });
    expect(r).to.include({ decision: "block", freeze: true });
    expect(r.hits).to.include("velocity");
    expect(evaluate({ ...base, merchant: "x", amount: 5, attempts: attempts.slice(1) }).hits).to.not.include("velocity");
  });

  it("attempts older than 5 minutes do not count", () => {
    const old = [1, 2, 3].map((i) => ({ at: NOW - 400 - i, merchant: "x", amount: 1, outcome: "allowed" }));
    expect(evaluate({ ...base, attempts: old }).hits).to.not.include("velocity");
  });

  it("repeated wrong CVV freezes", () => {
    const attempts = [1, 2, 3].map((i) => ({ at: NOW - i * 60, merchant: "x", amount: 1, outcome: "wrong_cvv" }));
    const r = evaluate({ ...base, attempts });
    expect(r.hits).to.include("wrong_cvv");
    expect(r.freeze).to.equal(true);
  });

  it("blocks purchases while a payment is overdue", () => {
    expect(evaluate({ ...base, overdue: true }).hits).to.deep.equal(["overdue"]);
  });

  describe("user rules", () => {
    it("per-purchase cap", () =>
      expect(evaluate({ ...base, amount: 11, rules: { perPurchaseCap: 10 } }).hits).to.deep.equal(["over_purchase_cap"]));
    it("daily cap counts the last 24h only", () => {
      const p = [{ at: NOW - 3600, merchant: "devtool", amount: 8 }, { at: NOW - 2 * 86400, merchant: "devtool", amount: 50 }];
      expect(evaluate({ ...base, purchases: p, amount: 5, rules: { dailyCap: 12 } }).hits).to.deep.equal(["over_daily_cap"]);
      expect(evaluate({ ...base, purchases: p, amount: 4, rules: { dailyCap: 12 } }).decision).to.equal("allow");
    });
    it("night lock, including windows that cross midnight", () => {
      const at = (h) => Date.UTC(2027, 0, 15, h, 0, 0) / 1000;
      const rules = { nightLock: { fromHour: 22, toHour: 6 } };
      expect(evaluate({ ...base, now: at(23), rules }).hits).to.deep.equal(["night_lock"]);
      expect(evaluate({ ...base, now: at(3), rules }).hits).to.deep.equal(["night_lock"]);
      expect(evaluate({ ...base, now: at(12), rules }).decision).to.equal("allow");
    });
    it("blocked merchants, case-insensitive", () => {
      expect(evaluate({ ...base, merchant: "BadShop", rules: { blockedMerchants: ["badshop"] } }).hits).to.include("blocked_merchant");
    });
  });

  it("reports every rule that fired, with reasons", () => {
    const r = evaluate({ ...base, overdue: true, amount: 20, rules: { perPurchaseCap: 10 } });
    expect(r.hits).to.have.members(["overdue", "over_purchase_cap"]);
    expect(r.reasons).to.have.length(2);
  });
});
