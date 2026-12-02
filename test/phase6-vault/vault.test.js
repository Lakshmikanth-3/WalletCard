const { expect } = require("chai");
const crypto = require("crypto");
const { createVault, luhnValid, generatePan } = require("../../service/vault");
const { memoryStore } = require("../../service/store");

describe("Phase 6: card vault (number, CVV, expiry)", () => {
  const T = 1_800_000_000;
  let store, now, vault;
  const KEY = crypto.randomBytes(32);
  beforeEach(() => {
    store = memoryStore();
    now = T;
    vault = createVault({ key: KEY, store, clock: () => now });
  });

  it("generates 16-digit Luhn-valid numbers that never look like Visa/Mastercard", () => {
    const seen = new Set();
    for (let i = 0; i < 300; i++) {
      const pan = generatePan();
      expect(pan).to.match(/^9\d{15}$/);
      expect(luhnValid(pan)).to.equal(true);
      seen.add(pan);
    }
    expect(seen.size).to.equal(300);
    expect(luhnValid("9012442177650194")).to.equal(false);
  });

  it("issues number, CVV and expiry once; the store holds no plaintext", () => {
    const c = vault.issue(1, "ARUN");
    expect(c.cvv).to.match(/^\d{3}$/);
    expect(c.expiry).to.match(/^\d\d\/\d\d$/);
    const raw = JSON.stringify(store.load());
    expect(raw).to.not.include(c.pan);
    expect(raw).to.not.include(`"${c.cvv}"`);
    expect(() => vault.issue(1, "ARUN")).to.throw("already issued");
    expect(vault.masked(1)).to.deep.include({ last4: c.pan.slice(-4), name: "ARUN" });
  });

  it("verifies good details and rejects bad ones", () => {
    const c = vault.issue(7, "ARUN");
    expect(vault.verify(c)).to.deep.equal({ ok: true, cardId: 7 });
    const badLuhn = c.pan.slice(0, 15) + String((Number(c.pan[15]) + 1) % 10);
    expect(vault.verify({ ...c, pan: badLuhn }).reason).to.equal("invalid card number");
    expect(vault.verify({ ...c, pan: generatePan() }).reason).to.equal("unknown card");
    expect(vault.verify({ ...c, cvv: "abc" }).reason).to.equal("wrong cvv or expiry");
  });

  it("locks after 3 wrong entries, even for the right details, until unlocked", () => {
    const c = vault.issue(1, "ARUN");
    const wrong = { ...c, cvv: c.cvv === "000" ? "111" : "000" };
    expect(vault.verify(wrong).locked).to.equal(false);
    expect(vault.verify(wrong).locked).to.equal(false);
    expect(vault.verify(wrong)).to.include({ locked: true, newlyLocked: true });
    expect(vault.verify(c)).to.include({ ok: false, reason: "card locked" });
    vault.unlock(1);
    expect(vault.verify(c).ok).to.equal(true);
  });

  it("a good entry resets the wrong-attempt counter", () => {
    const c = vault.issue(1, "ARUN");
    const wrong = { ...c, expiry: "01/01" };
    vault.verify(wrong);
    vault.verify(wrong);
    expect(vault.verify(c).ok).to.equal(true);
    vault.verify(wrong);
    vault.verify(wrong);
    expect(vault.verify(c).ok).to.equal(true); // still not locked
  });

  it("rejects expired cards", () => {
    const c = vault.issue(1, "ARUN");
    now = T + 4 * 365 * 86400;
    expect(vault.verify(c).reason).to.equal("card expired");
  });

  it("reissue kills the old number and CVV", () => {
    const old = vault.issue(1, "ARUN");
    const fresh = vault.reissue(1);
    expect(fresh.pan).to.not.equal(old.pan);
    expect(vault.verify(old).reason).to.equal("unknown card");
    expect(vault.verify(fresh).ok).to.equal(true);
    expect(vault.reveal(1)).to.include({ pan: fresh.pan, cvv: fresh.cvv });
  });

  it("refuses a weak key and cannot be read with a different key", () => {
    expect(() => createVault({ key: Buffer.alloc(16), store })).to.throw("32 bytes");
    vault.issue(1, "ARUN");
    const other = createVault({ key: crypto.randomBytes(32), store, clock: () => now });
    expect(() => other.reveal(1)).to.throw();
  });
});
