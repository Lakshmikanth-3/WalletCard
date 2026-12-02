// Card vault (PRD §9.1 F5-F7, §11.5).
// - Number: 16 digits, prefix "9" (never a Visa/Mastercard prefix), Luhn check digit.
// - Number and CVV are stored AES-256-GCM encrypted; lookups use an HMAC of the number.
// - Agents only ever see cardId; the number/CVV leave the vault only via issue/reissue/reveal.
const crypto = require("crypto");

const PREFIX = "9";
const MAX_FAILS = 3;

function luhnCheckDigit(body) {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    let d = Number(body[body.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return String((10 - (sum % 10)) % 10);
}
const luhnValid = (pan) => /^\d{16}$/.test(pan) && luhnCheckDigit(pan.slice(0, 15)) === pan[15];

function generatePan() {
  let body = PREFIX;
  while (body.length < 15) body += crypto.randomInt(0, 10);
  return body + luhnCheckDigit(body);
}

function expiryFrom(nowSec, years = 3) {
  const d = new Date(nowSec * 1000);
  return String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + String((d.getUTCFullYear() + years) % 100).padStart(2, "0");
}
// A card is valid through the last day of its expiry month.
function expiryEndSec(expiry) {
  const [mm, yy] = expiry.split("/").map(Number);
  return Math.floor(Date.UTC(2000 + yy, mm, 1) / 1000);
}

function createVault({ key, store, clock = () => Math.floor(Date.now() / 1000) }) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("vault key must be 32 bytes");

  const hmac = (pan) => crypto.createHmac("sha256", key).update(pan).digest("hex");
  const encrypt = (text) => {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", key, iv);
    const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
  };
  const decrypt = (b64) => {
    const raw = Buffer.from(b64, "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  };
  const same = (a, b) => {
    const x = Buffer.from(String(a)), y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };

  function mint(db, cardId, name) {
    let pan;
    do pan = generatePan();
    while ((db.vault || []).some((v) => v.panHash === hmac(pan)));
    const cvv = String(crypto.randomInt(0, 1000)).padStart(3, "0");
    const expiry = expiryFrom(clock());
    const rec = { cardId, name, panHash: hmac(pan), panLast4: pan.slice(-4), panEnc: encrypt(pan), cvvEnc: encrypt(cvv), expiry, status: "active", fails: 0 };
    return { rec, shown: { pan, cvv, expiry, name } };
  }

  return {
    luhnValid,
    /** First issue. Returns the details once; throws if the card already has details. */
    issue(cardId, name) {
      const db = store.load();
      db.vault = db.vault || [];
      if (db.vault.some((v) => v.cardId === cardId && v.status !== "retired")) throw new Error("card already issued");
      const { rec, shown } = mint(db, cardId, name);
      db.vault.push(rec);
      store.save(db);
      return shown;
    },
    /** New number and CVV; the old ones stop working immediately (F7). */
    reissue(cardId) {
      const db = store.load();
      db.vault = db.vault || [];
      const old = db.vault.find((v) => v.cardId === cardId && v.status !== "retired");
      if (!old) throw new Error("no card to reissue");
      old.status = "retired";
      const { rec, shown } = mint(db, cardId, old.name);
      db.vault.push(rec);
      store.save(db);
      return shown;
    },
    /** User said "yes, it was me" after a lock. */
    unlock(cardId) {
      const db = store.load();
      const v = (db.vault || []).find((x) => x.cardId === cardId && x.status === "locked");
      if (!v) return;
      v.status = "active";
      v.fails = 0;
      store.save(db);
    },
    /** Re-authenticated reveal (the API checks the signature). */
    reveal(cardId) {
      const v = (store.load().vault || []).find((x) => x.cardId === cardId && x.status !== "retired");
      if (!v) throw new Error("no card");
      return { pan: decrypt(v.panEnc), cvv: decrypt(v.cvvEnc), expiry: v.expiry, name: v.name };
    },
    masked(cardId) {
      const v = (store.load().vault || []).find((x) => x.cardId === cardId && x.status !== "retired");
      return v ? { last4: v.panLast4, expiry: v.expiry, name: v.name, status: v.status } : null;
    },
    /**
     * Check card details at checkout.
     * Returns { ok:true, cardId } or { ok:false, reason, locked? }.
     * 3 wrong CVV/expiry entries on a real number lock the card (R: brute force).
     */
    verify({ pan, expiry, cvv }) {
      if (!luhnValid(String(pan || ""))) return { ok: false, reason: "invalid card number" };
      const db = store.load();
      const v = (db.vault || []).find((x) => x.panHash === hmac(pan) && x.status !== "retired");
      if (!v) return { ok: false, reason: "unknown card" };
      if (v.status === "locked") return { ok: false, reason: "card locked", cardId: v.cardId, locked: true };
      const good = same(v.expiry, expiry) && same(decrypt(v.cvvEnc), cvv);
      if (!good) {
        v.fails += 1;
        const nowLocked = v.fails >= MAX_FAILS;
        if (nowLocked) v.status = "locked";
        store.save(db);
        return { ok: false, reason: nowLocked ? "card locked" : "wrong cvv or expiry", cardId: v.cardId, locked: nowLocked, newlyLocked: nowLocked };
      }
      if (clock() >= expiryEndSec(v.expiry)) return { ok: false, reason: "card expired", cardId: v.cardId };
      if (v.fails) {
        v.fails = 0;
        store.save(db);
      }
      return { ok: true, cardId: v.cardId };
    },
  };
}

module.exports = { createVault, luhnValid, luhnCheckDigit, generatePan, MAX_FAILS };
