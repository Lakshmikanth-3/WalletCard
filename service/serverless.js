// Runs the same API on a serverless host: storage session per request, the scheduler driven by an
// outside timer (POST /internal/tick), Telegram by webhook, and alerts finished before replying.
const express = require("express");
const crypto = require("crypto");

const same = (a, b) => {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return y.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** build({ store, notify }) -> the express app from service/app.js */
function createServerlessApp({ remote, build, notifier, runTick, cronSecret, webhookSecret, log = console.error }) {
  const pending = [];
  const notify = (alert) => {
    const p = Promise.resolve(notifier.notify(alert)).catch((e) => log("alert:", e.message));
    pending.push(p);
    return p;
  };
  const outer = express();
  outer.use(express.json());

  // Check secrets before touching storage.
  outer.use("/internal/tick", (req, res, next) => (same(req.headers.authorization, "Bearer " + cronSecret) && cronSecret ? next() : res.status(401).json({ error: "unauthorised" })));
  outer.use("/internal/telegram", (req, res, next) => (same(req.headers["x-telegram-bot-api-secret-token"], webhookSecret) ? next() : res.status(401).json({ error: "unauthorised" })));

  outer.use(async (req, res, next) => {
    if (req.path === "/" || req.path === "/config" || /\.[a-z0-9]+$/i.test(req.path)) return next(); // no data involved
    let release;
    try {
      release = await remote.open();
    } catch (e) {
      log(e.message);
      return res.status(503).json({ error: "storage unavailable, try again" });
    }
    const end = res.end.bind(res);
    let finishing = false;
    res.end = (...args) => {
      if (finishing) return res;
      finishing = true;
      Promise.allSettled(pending.splice(0))
        .then(release)
        .then(
          () => end(...args),
          (e) => {
            log("could not save:", e.message);
            res.statusCode = 500;
            res.removeHeader("content-length");
            res.setHeader("content-type", "application/json");
            end(JSON.stringify({ error: "could not save your change" }));
          }
        );
      return res;
    };
    next();
  });

  outer.post("/internal/tick", async (_req, res) => {
    try {
      await runTick(remote.store, notify);
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: e.shortMessage || e.message });
    }
  });
  outer.post("/internal/telegram", async (req, res) => {
    try {
      await notifier.handleUpdates([req.body]);
    } catch (e) {
      log("telegram:", e.message);
    }
    res.json({ ok: true }); // always 200, or Telegram keeps resending
  });

  outer.use(build({ store: remote.store, notify }));
  return outer;
}

module.exports = { createServerlessApp };
