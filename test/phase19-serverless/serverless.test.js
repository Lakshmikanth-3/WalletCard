const { expect } = require("chai");
const express = require("express");
const request = require("supertest");
const { createRemoteStore } = require("../../service/remote-store");
const { createServerlessApp } = require("../../service/serverless");

// Minimal Upstash REST double: SET (with NX), GET and the unlock EVAL.
function fakeRedis() {
  const data = new Map();
  const log = [];
  const f = async (_url, init) => {
    const [op, ...a] = JSON.parse(init.body);
    log.push(op);
    let result = null;
    if (f.down) return { ok: false, status: 500, json: async () => ({ error: "down" }) };
    if (op === "SET") {
      if (a.includes("NX") && data.has(a[0])) result = null;
      else { if (f.failWrites && !a.includes("NX")) return { ok: false, status: 500, json: async () => ({ error: "write failed" }) }; data.set(a[0], a[1]); result = "OK"; }
    } else if (op === "GET") result = data.get(a[0]) ?? null;
    else if (op === "EVAL") { const [, , key, id] = a; if (data.get(key) === id) data.delete(key); result = 1; }
    return { ok: true, status: 200, json: async () => ({ result }) };
  };
  f.data = data;
  f.log = log;
  return f;
}
const make = (redis, over = {}) => createRemoteStore({ url: "https://redis.example", token: "t", fetchImpl: redis, sleep: () => new Promise((r) => setTimeout(r, 2)), ...over });

describe("Phase 19: serverless hosting (Vercel)", () => {
  describe("remote store", () => {
    it("keeps changes across sessions and writes only when something changed", async () => {
      const redis = fakeRedis();
      const s = make(redis);
      let done = await s.open();
      const db = s.store.load();
      db.plans.push({ id: 1 });
      s.store.save(db);
      await done();
      const writes = () => redis.log.filter((o) => o === "SET").length;
      const before = writes();
      done = await make(redis).open();
      await done();
      expect(writes()).to.equal(before + 1); // only the lock
      const again = make(redis);
      done = await again.open();
      expect(again.store.load().plans).to.deep.equal([{ id: 1 }]);
      await done();
    });

    it("serialises two writers so neither loses the other's change", async () => {
      const redis = fakeRedis();
      const add = async (id) => {
        const s = make(redis);
        const done = await s.open();
        const db = s.store.load();
        await new Promise((r) => setTimeout(r, 10));
        db.plans.push({ id });
        s.store.save(db);
        await done();
      };
      await Promise.all([add(1), add(2), add(3)]);
      expect(JSON.parse(redis.data.get("walletcard:db")).plans.map((p) => p.id).sort()).to.deep.equal([1, 2, 3]);
    });

    it("refuses use outside a request, and missing credentials", () => {
      expect(() => make(fakeRedis()).store.load()).to.throw("outside a request");
      expect(() => createRemoteStore({ url: "", token: "" })).to.throw("required");
    });
  });

  describe("app wrapper", () => {
    let redis, app, notified, ticks, updates;
    beforeEach(() => {
      redis = fakeRedis();
      notified = [];
      ticks = 0;
      updates = [];
      const remote = make(redis);
      app = createServerlessApp({
        remote,
        log: () => {},
        cronSecret: "cron",
        webhookSecret: "hook",
        notifier: { notify: async (a) => { await new Promise((r) => setTimeout(r, 20)); remote.store.load(); notified.push(a); }, handleUpdates: async (u) => updates.push(...u) },
        runTick: async () => { ticks++; },
        build: ({ store, notify }) => {
          const x = express();
          x.post("/buy", (_q, res) => { const db = store.load(); db.purchases.push(1); store.save(db); notify({ id: 1 }); res.json({ n: db.purchases.length }); });
          x.get("/", (_q, res) => res.send("page"));
          return x;
        },
      });
    });

    it("saves the change and finishes the alert before replying", async () => {
      const r = await request(app).post("/buy");
      expect(r.body).to.deep.equal({ n: 1 });
      expect(notified).to.have.length(1);
      expect(JSON.parse(redis.data.get("walletcard:db")).purchases).to.have.length(1);
      expect(redis.data.has("walletcard:db:lock")).to.equal(false);
    });

    it("the page needs no storage", async () => {
      redis.down = true;
      expect((await request(app).get("/")).text).to.equal("page");
    });

    it("answers 503 when storage is down, and 500 (not success) when the save fails", async () => {
      redis.down = true;
      expect((await request(app).post("/buy")).status).to.equal(503);
      redis.down = false;
      redis.failWrites = true;
      const r = await request(app).post("/buy");
      expect(r.status).to.equal(500);
      expect(r.body.error).to.include("could not save");
    });

    it("the timer and the Telegram webhook need their secrets", async () => {
      expect((await request(app).post("/internal/tick")).status).to.equal(401);
      expect((await request(app).post("/internal/tick").set("authorization", "Bearer wrong")).status).to.equal(401);
      expect(ticks).to.equal(0);
      expect((await request(app).post("/internal/tick").set("authorization", "Bearer cron")).status).to.equal(200);
      expect(ticks).to.equal(1);
      expect((await request(app).post("/internal/telegram").send({ update_id: 1 })).status).to.equal(401);
      await request(app).post("/internal/telegram").set("x-telegram-bot-api-secret-token", "hook").send({ update_id: 2 });
      expect(updates).to.deep.equal([{ update_id: 2 }]);
    });
  });
});
