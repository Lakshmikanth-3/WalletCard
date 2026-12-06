// Express app factory: all dependencies are injected so it can be tested on a local chain.
const express = require("express");
const path = require("path");
const { ethers } = require("ethers");
const { createCheckout, CheckoutError } = require("./checkout");
const { readUntil } = require("./chain-read");
const { mountPaidScore } = require("./paid-score");
const { mountLoanRoutes } = require("./loan-routes");

const digest16 = (s) => require("crypto").createHash("sha256").update(String(s)).digest("hex").slice(0, 16); // short fingerprint a browser can also compute
const fmt = (v) => ethers.formatUnits(v, 6);
const AUTH_WINDOW_SEC = 120;

// Message a cardholder signs to prove control of a linked wallet.
const openMessage = (wallet, agent) => `WalletCard:open:${wallet.toLowerCase()}:${(agent || "").toLowerCase()}`;
const actionMessage = (action, id, ts, extra = "") => `WalletCard:${action}:${id}:${ts}${extra ? ":" + extra : ""}`;

function createApp({ pool, store, checkSelf, vault, underwrite, notify, periodOpts = {}, merchants = [], paid = null, loans = null, loanDesk = null, notifier = null, botUsername = () => null, clock = () => Math.floor(Date.now() / 1000), network = "local", rateLimit = 60, fee = { bps: 0, to: null } }) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, "..", "web")));
  // What a merchant's agent learns about a card. null = this wallet has no card.
  async function cardStatus(wallet) {
    const id = await pool.cardOfWallet(wallet);
    if (id === 0n) return null;
    const v = await cardView(id);
    return { cardId: v.cardId, active: !v.frozen, limit: v.limit, onTimeRepayments: v.onTimeRepayments };
  }
  // Paid, Self-gated score and card status (x402). Mounted only when a verifier, facilitator and payTo are configured.
  if (paid) mountPaidScore({ app, ...paid, underwrite, store, clock, cardStatus, poolAvailable: async () => Number(fmt(await pool.idle())) });
  if (loans) mountLoanRoutes(app, loans);
  const co = createCheckout({ pool, store, vault, clock, notify, planOpts: periodOpts, merchants, feeBps: fee.bps, feeTo: fee.to });

  // Tiny per-IP limiter for checkout (R: brute-forcing card details).
  const hits = new Map();
  const limited = (req) => {
    const minute = Math.floor(clock() / 60);
    const k = req.ip + ":" + minute;
    hits.set(k, (hits.get(k) || 0) + 1);
    for (const key of hits.keys()) if (!key.endsWith(":" + minute)) hits.delete(key);
    return hits.get(k) > rateLimit;
  };

  const route = (fn) => async (req, res) => {
    try {
      if (!pool) return res.status(500).json({ error: "CARDPOOL_ADDRESS not set" });
      await fn(req, res);
    } catch (e) {
      if (e instanceof CheckoutError) return res.status(e.status).json({ error: e.message, ...e.extra });
      res.status(500).json({ error: e.shortMessage || e.message });
    }
  };
  const bad = (res, error, code = 400) => res.status(code).json({ error });
  const validId = (v) => /^[1-9]\d*$/.test(String(v));

  // Signed request from a wallet linked to the card. Returns null if ok, else sends the error.
  async function auth(req, res, action, cardId, extra = "") {
    const { ts, signature } = { ...req.query, ...req.body };
    const t = Number(ts);
    if (!Number.isInteger(t) || Math.abs(clock() - t) > AUTH_WINDOW_SEC) return bad(res, "stale or missing timestamp", 401);
    let signer;
    try {
      signer = ethers.verifyMessage(actionMessage(action, cardId, t, extra), signature);
    } catch {
      return bad(res, "bad or missing signature", 401);
    }
    if ((await pool.cardOfWallet(signer)) !== BigInt(cardId)) return bad(res, "not your card", 403);
    return null;
  }

  async function cardView(cardId) {
    const c = await pool.cards(cardId);
    return {
      cardId: Number(cardId),
      holder: c.holder,
      limit: fmt(c.limit),
      owed: fmt(c.owed),
      available: fmt(await pool.available(cardId)),
      frozen: c.frozen,
      onTimeRepayments: Number(c.onTimeRepayments),
      card: vault.masked(Number(cardId)),
    };
  }

  // Create card: Self check -> underwriting -> open -> issue number/CVV (shown once).
  app.post("/cards", route(async (req, res) => {
    const { wallet, agent, signature, name } = req.body || {};
    if (!ethers.isAddress(wallet)) return bad(res, "bad wallet");
    if (agent && !ethers.isAddress(agent)) return bad(res, "bad agent");
    let signer;
    try {
      signer = ethers.verifyMessage(openMessage(wallet, agent), signature);
    } catch {
      return bad(res, "bad or missing signature", 401);
    }
    if (signer.toLowerCase() !== wallet.toLowerCase()) return bad(res, "signature does not match wallet", 401);

    const self = await checkSelf(wallet);
    if (!self.verified) return bad(res, "Self Agent ID not verified", 403);

    const existing = await pool.cardOfHuman(self.humanId);
    const link = (cardId) => {
      const db = store.load();
      db.wallets = db.wallets || {};
      db.wallets[cardId] = [...new Set([...(db.wallets[cardId] || []), wallet.toLowerCase()])];
      store.save(db);
    };

    if (existing !== 0n) {
      await (await pool.openCard(self.humanId, wallet, agent || ethers.ZeroAddress)).wait();
      link(Number(existing));
      return res.json({ issued: false, ...(await cardView(existing)) });
    }

    const uw = await underwrite({ wallets: [wallet], humanId: self.humanId, poolAvailable: Number(fmt(await pool.idle())) });
    if (uw.limit <= 0) return res.status(422).json({ error: "score too low for a card", score: uw.score, topFactors: uw.topFactors });

    const tx = await pool.openCard(self.humanId, wallet, agent || ethers.ZeroAddress);
    await tx.wait();
    const cardId = await readUntil(() => pool.cardOfWallet(wallet), (v) => v !== 0n);
    await (await pool.setLimit(cardId, ethers.parseUnits(String(uw.limit), 6))).wait();
    link(Number(cardId));
    const shown = vault.issue(Number(cardId), (name || "WALLETCARD HOLDER").toUpperCase().slice(0, 26));
    const want = ethers.parseUnits(String(uw.limit), 6);
    const view = await readUntil(() => cardView(cardId), (v) => ethers.parseUnits(v.limit, 6) === want);
    res.json({ issued: true, tx: tx.hash, score: uw.score, topFactors: uw.topFactors, cardDetails: shown, ...view });
  }));

  app.get("/cards/:wallet", route(async (req, res) => {
    if (!ethers.isAddress(req.params.wallet)) return bad(res, "bad wallet");
    const id = await pool.cardOfWallet(req.params.wallet);
    if (id === 0n) return bad(res, "no card", 404);
    res.json(await cardView(id));
  }));

  // Full number + CVV only after a fresh signature from the cardholder (F6). Never given to agents.
  app.post("/cards/:cardId/reveal", route(async (req, res) => {
    if (!validId(req.params.cardId)) return bad(res, "bad cardId");
    if (await auth(req, res, "reveal", req.params.cardId)) return;
    let card;
    try {
      card = vault.reveal(Number(req.params.cardId));
    } catch {
      return bad(res, "no card details are stored for this card", 404);
    }
    res.json(card);
  }));

  for (const action of ["freeze", "unfreeze"]) {
    app.post(`/cards/:cardId/${action}`, route(async (req, res) => {
      if (!validId(req.params.cardId)) return bad(res, "bad cardId");
      if (await auth(req, res, action, req.params.cardId)) return;
      const id = Number(req.params.cardId);
      await (await (action === "freeze" ? pool.freeze(id, "user") : pool.unfreeze(id))).wait();
      res.json(await readUntil(() => cardView(id), (v) => v.frozen === (action === "freeze")));
    }));
  }

  // User rules (F28): perPurchaseCap, dailyCap, nightLock {fromHour,toHour}, blockedMerchants[].
  app.put("/cards/:cardId/rules", route(async (req, res) => {
    if (!validId(req.params.cardId)) return bad(res, "bad cardId");
    const rules = req.body.rules || {};
    if (await auth(req, res, "rules", req.params.cardId, digest16(JSON.stringify(rules)))) return;
    const db = store.load();
    db.rules = { ...(db.rules || {}), [req.params.cardId]: rules };
    store.save(db);
    res.json({ rules });
  }));

  // Where fraud alerts go (email now; Telegram via a one-time link to the bot).
  app.put("/cards/:cardId/contacts", route(async (req, res) => {
    if (!validId(req.params.cardId)) return bad(res, "bad cardId");
    if (!notifier) return bad(res, "alerts are not configured", 501);
    const address = String((req.body || {}).email || "");
    if (await auth(req, res, "contacts", req.params.cardId, digest16(address))) return;
    try {
      notifier.setEmail(Number(req.params.cardId), address);
    } catch (e) {
      return bad(res, e.message);
    }
    res.json({ email: address });
  }));

  app.post("/cards/:cardId/telegram-link", route(async (req, res) => {
    if (!validId(req.params.cardId)) return bad(res, "bad cardId");
    if (!notifier || !notifier.channels.telegram) return bad(res, "telegram alerts are not configured", 501);
    if (await auth(req, res, "telegram", req.params.cardId)) return;
    res.json(notifier.createTelegramLink(Number(req.params.cardId), await botUsername()));
  }));

  app.get("/cards/:cardId/alerts", route(async (req, res) => {
    if (!validId(req.params.cardId)) return bad(res, "bad cardId");
    if (await auth(req, res, "alerts", req.params.cardId)) return;
    res.json({ alerts: (store.load().alerts || []).filter((a) => a.cardId === Number(req.params.cardId)) });
  }));

  app.get("/cards/:cardId/purchases", route(async (req, res) => {
    if (!validId(req.params.cardId)) return bad(res, "bad cardId");
    if (await auth(req, res, "purchases", req.params.cardId)) return;
    const db = store.load();
    const id = Number(req.params.cardId);
    res.json({ purchases: (db.purchases || []).filter((p) => p.cardId === id), plans: (db.plans || []).filter((p) => p.cardId === id) });
  }));

  // "Was this you?" The signer must belong to the alert's card.
  app.post("/alerts/:id/respond", route(async (req, res) => {
    const alert = (store.load().alerts || []).find((a) => a.id === Number(req.params.id));
    if (!alert) return bad(res, "no such alert", 404);
    const answer = req.body.answer;
    if (await auth(req, res, `alert${alert.id}`, alert.cardId, answer)) return;
    res.json(await co.respond(alert.id, answer));
  }));

  // Merchant checkout: card number + expiry + CVV are the credential.
  app.post("/checkout", route(async (req, res) => {
    if (limited(req)) return bad(res, "too many attempts", 429);
    res.json(await co.checkout(req.body || {}));
  }));

  // Card status (PRD §9.7). With x402 configured the paid, Self-gated handler above answers instead;
  // this free one only serves local development without payment keys.
  app.get("/card/:wallet/status", route(async (req, res) => {
    if (!ethers.isAddress(req.params.wallet)) return bad(res, "bad wallet");
    const status = await cardStatus(req.params.wallet);
    if (!status) return bad(res, "no card", 404);
    res.json(status);
  }));

  app.get("/config", async (_req, res) => {
    try {
      res.json({ network, cardPool: pool ? await pool.getAddress() : null, token: pool ? await pool.token() : null, loanDesk: loanDesk ? await loanDesk.getAddress() : null, platformFeeBps: fee.to ? fee.bps : 0, attributionSuffix: process.env.ATTRIBUTION_DATA_SUFFIX || null, attributionCode: process.env.ATTRIBUTION_CODE || null });
    } catch (e) {
      res.status(500).json({ error: e.shortMessage || e.message });
    }
  });

  return app;
}

module.exports = { createApp, openMessage, actionMessage, digest16 };
