// Cards and plans in Upstash Redis (REST), for hosts without a disk such as Vercel.
// The rest of the service keeps its simple synchronous load()/save(): a request first `open()`s a
// session (takes a lock, reads the document), works on it, then releases (writes it back, unlocks).
// The lock serialises writers, so two requests can never overwrite each other's changes.
const crypto = require("crypto");

const UNLOCK = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end";
const EMPTY = JSON.stringify({ purchases: [], plans: [] });

function createRemoteStore({ url, token, key = "walletcard:db", fetchImpl = globalThis.fetch, lockMs = 60000, waitMs = 45000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (!url || !token) throw new Error("the Redis REST URL and token are required");
  const lockKey = key + ":lock";
  let doc = null;

  async function cmd(...args) {
    const r = await fetchImpl(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(args) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error("storage error: " + (j.error || r.status));
    return j.result;
  }

  const need = () => {
    if (doc === null) throw new Error("store used outside a request session");
  };
  const store = {
    load() {
      need();
      return JSON.parse(doc);
    },
    save(d) {
      need();
      doc = JSON.stringify(d);
    },
  };

  /** Returns release(): writes changes (if any) and unlocks. */
  async function open() {
    const id = crypto.randomBytes(12).toString("hex");
    const until = Date.now() + waitMs;
    while ((await cmd("SET", lockKey, id, "NX", "PX", String(lockMs))) !== "OK") {
      if (Date.now() > until) throw new Error("storage is busy");
      await sleep(200);
    }
    let original;
    try {
      original = (await cmd("GET", key)) || EMPTY;
    } catch (e) {
      await cmd("EVAL", UNLOCK, "1", lockKey, id).catch(() => {});
      throw e;
    }
    doc = original;
    return async function release() {
      const next = doc;
      doc = null;
      try {
        if (next !== original) await cmd("SET", key, next);
      } finally {
        await cmd("EVAL", UNLOCK, "1", lockKey, id);
      }
    };
  }

  return { store, open };
}

module.exports = { createRemoteStore };
