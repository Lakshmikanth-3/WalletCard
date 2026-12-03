const { expect } = require("chai");
const { retryNetwork, isNetworkError } = require("../../service/retry");

const reset = () => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });
const opts = (over = {}) => ({ deadline: Date.now() + 60_000, sleep: async () => {}, ...over });

describe("Phase 17: surviving network drops", () => {
  it("recognises the error that killed the registration, and nothing else", () => {
    expect(isNetworkError(reset())).to.equal(true);
    expect(isNetworkError(new Error("Agent has human 2 agents (max 1)"))).to.equal(false);
  });

  it("keeps polling through drops until it succeeds", async () => {
    let n = 0;
    const r = await retryNetwork(async () => { if (++n < 4) throw reset(); return "done"; }, opts());
    expect(r).to.equal("done");
    expect(n).to.equal(4);
  });

  it("does not retry a real failure", async () => {
    let n = 0, err;
    await retryNetwork(async () => { n++; throw new Error("registration failed"); }, opts()).catch((e) => (err = e));
    expect(n).to.equal(1);
    expect(err.message).to.equal("registration failed");
  });

  it("gives up when the session would have expired", async () => {
    let err;
    await retryNetwork(async () => { throw reset(); }, opts({ deadline: 1000, now: () => 999 })).catch((e) => (err = e));
    expect(err.message).to.equal("fetch failed");
  });
});
