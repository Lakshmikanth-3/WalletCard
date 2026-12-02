const { expect } = require("chai");
const { ethers } = require("hardhat");
const crypto = require("crypto");
const request = require("supertest");
const { createApp, openMessage, actionMessage } = require("../../service/app");
const { createVault, luhnValid } = require("../../service/vault");
const { memoryStore } = require("../../service/store");
const { makeSelfChecker } = require("../../service/self");
const { scoreWallet, MONTH, DAY } = require("../../service/underwriting");
const { createSessionExecutor, runDue } = require("../../service/payment-agent");
const { tick } = require("../../service/scheduler");
const { WEEK } = require("../../service/plan");
const { deploy, U } = require("../helpers");

const NOW0 = 1_800_000_000;
const CLIENT = "0x" + "c".repeat(40);
const SHOP = "0x" + "5".repeat(40);

// 300 USDT income every month for 6 months, 150 spent, ~200 balance, 200 days old (the PRD's Arun).
const arunHistory = () => {
  const incoming = [], outgoing = [];
  for (let k = 0; k < 6; k++) {
    incoming.push({ amount: U(300), ts: NOW0 - k * MONTH - DAY, from: CLIENT });
    outgoing.push({ amount: U(150), ts: NOW0 - k * MONTH - 2 * DAY, to: SHOP });
  }
  return { incoming, outgoing, balances: [{ ts: NOW0 - DAY, balance: U(200) }], firstSeen: NOW0 - 200 * DAY };
};
const emptyHistory = { incoming: [], outgoing: [], balances: [], firstSeen: 0 };

describe("Phase 10: the whole product, through the HTTP API", () => {
  let c, api, store, vault, now, alerts, arun, arun2, meera, newbie, nobody, shady, registry;

  async function build({ rateLimit } = {}) {
    c = await deploy();
    const signers = await ethers.getSigners();
    [arun, arun2, meera, newbie, nobody, shady] = [c.priya, c.priya2, signers[8], signers[9], signers[10], signers[11]];
    now = NOW0;
    alerts = [];
    store = memoryStore();
    vault = createVault({ key: crypto.randomBytes(32), store, clock: () => now });
    registry = await (await ethers.getContractFactory("MockSelfRegistry")).deploy();
    for (const [w, h] of [[arun, "arun"], [arun2, "arun"], [meera, "meera"], [newbie, "newbie"]]) await registry.verify(w.address, ethers.id("human:" + h));
    const rich = [arun.address, arun2.address, meera.address].map((a) => a.toLowerCase());
    const underwrite = async ({ wallets, poolAvailable }) =>
      scoreWallet({ history: rich.includes(wallets[0].toLowerCase()) ? arunHistory() : emptyHistory, now, poolAvailable });
    api = request(
      createApp({
        pool: c.pool,
        store,
        vault,
        underwrite,
        checkSelf: makeSelfChecker({ registry: await registry.getAddress(), runner: ethers.provider }),
        notify: (a) => alerts.push(a),
        merchants: [c.merchant.address.toLowerCase()],
        clock: () => now,
        rateLimit,
      })
    );
  }
  beforeEach(() => build());

  const sign = async (who, action, id, extra = "") => ({ ts: now, signature: await who.signMessage(actionMessage(action, id, now, extra)) });
  const open = (who, agent) =>
    api.post("/cards").send({ wallet: who.address, agent, name: "Arun K", signature: undefined }).then(async () =>
      api.post("/cards").send({ wallet: who.address, agent, name: "Arun K", signature: await who.signMessage(openMessage(who.address, agent)) })
    );
  const buy = (card, amount, plan = { type: "weekly", parts: 4 }, merchant = c.merchant.address) =>
    api.post("/checkout").send({ pan: card.pan, expiry: card.expiry, cvv: card.cvv, merchant, amount: String(amount), plan });
  const getArunCard = async () => (await open(arun, c.agent.address)).body;

  describe("getting a card", () => {
    it("W2: an unverified wallet is refused with 403", async () => {
      expect((await open(nobody)).status).to.equal(403);
    });

    it("someone else cannot open a card in your name (401)", async () => {
      const r = await api.post("/cards").send({ wallet: arun.address, signature: await nobody.signMessage(openMessage(arun.address)) });
      expect(r.status).to.equal(401);
      expect(await c.pool.cardCount()).to.equal(0);
    });

    it("a verified wallet with no history is declined, with reasons", async () => {
      const r = await open(newbie);
      expect(r.status).to.equal(422);
      expect(r.body.score).to.be.below(500);
      expect(r.body.topFactors).to.have.length(3);
      expect(await c.pool.cardCount()).to.equal(0);
    });

    it("W1: Arun gets a score, a limit and a card with number, CVV and expiry", async () => {
      const r = await open(arun, c.agent.address);
      expect(r.status).to.equal(200);
      expect(r.body.issued).to.equal(true);
      expect(r.body.score).to.be.within(720, 760);
      expect(r.body.limit).to.equal("50.0");
      const d = r.body.cardDetails;
      expect(d.pan).to.match(/^9\d{15}$/);
      expect(luhnValid(d.pan)).to.equal(true);
      expect(d.cvv).to.match(/^\d{3}$/);
      expect(r.body.card).to.not.have.property("pan"); // the status view is masked
      expect(r.body.card.last4).to.equal(d.pan.slice(-4));
    });

    it("a second wallet of the same person gets the same card, and no new number", async () => {
      const first = (await open(arun)).body;
      const second = (await open(arun2)).body;
      expect(second.issued).to.equal(false);
      expect(second.cardId).to.equal(first.cardId);
      expect(second).to.not.have.property("cardDetails");
      expect(await c.pool.cardCount()).to.equal(1);
    });
  });

  describe("buying and paying", () => {
    let card;
    beforeEach(async () => (card = (await getArunCard()).cardDetails));

    it("W3: a 40 USDT purchase, 4 weekly instalments, session policy for the agent", async () => {
      const before = await c.usdt.balanceOf(c.merchant);
      const r = await buy(card, 40);
      expect(r.status).to.equal(200);
      expect((await c.usdt.balanceOf(c.merchant)) - before).to.equal(U(40));
      expect(r.body.plan.instalments.map((i) => i.amount)).to.deep.equal(Array(4).fill(U(10).toString()));
      expect(r.body.plan.instalments.map((i) => i.dueAt)).to.deep.equal([1, 2, 3, 4].map((n) => now + n * WEEK));
      expect(r.body.session.spendCap.amount).to.equal(U(10).toString());
      expect(r.body.session.expiresAt).to.equal(now + 4 * WEEK + 2 * DAY);
      expect((await api.get(`/cards/${arun.address}`)).body).to.include({ owed: "40.0", available: "10.0" });
    });

    it("every plan type works: full, monthly and a chosen date", async () => {
      for (const [plan, n] of [[{ type: "full" }, 1], [{ type: "date", date: now + 10 * DAY }, 1], [{ type: "monthly", parts: 2 }, 2]]) {
        await build();
        const k = (await getArunCard()).cardDetails;
        const r = await buy(k, 10, plan);
        expect(r.status, JSON.stringify(r.body)).to.equal(200);
        expect(r.body.plan.instalments).to.have.length(n);
      }
    });

    it("one open plan at a time: a second purchase is refused with 409", async () => {
      await buy(card, 10);
      expect((await buy(card, 5)).status).to.equal(409);
    });

    it("over the limit is declined (402) and nothing is spent", async () => {
      const r = await buy(card, 60);
      expect(r.status).to.equal(402);
      expect((await c.pool.cards(1)).owed).to.equal(0n);
    });

    it("rejects bad input before touching the chain (400)", async () => {
      expect((await buy(card, "abc")).status).to.equal(400);
      expect((await buy(card, 0)).status).to.equal(400);
      expect((await buy(card, 5, { type: "weekly", parts: 3 })).status).to.equal(400);
      expect((await buy(card, 5, undefined, "not-an-address")).status).to.equal(400);
      expect((await c.pool.cards(1)).owed).to.equal(0n);
    });

    it("unknown or invalid card numbers are refused (402)", async () => {
      expect((await buy({ ...card, pan: "9000000000000000" }, 5)).status).to.equal(402);
      expect((await buy({ ...card, pan: "4111111111111111" }, 5)).status).to.equal(402);
    });

    it("the agent repays automatically, the limit grows, and the plan closes", async () => {
      const r = await buy(card, 40);
      const rescore = async (_id, { onTime }) =>
        U(scoreWallet({ history: arunHistory(), now, repayment: { onTime, late: 0, missed: 0 }, poolAvailable: 100 }).limit);
      const ex = createSessionExecutor({ pool: c.pool, token: c.usdt, signer: arun, session: r.body.session, clock: () => now });
      for (let week = 1; week <= 4; week++) {
        now = NOW0 + week * WEEK;
        await runDue({ pool: c.pool, token: c.usdt, store, executorFor: () => ex, walletFor: () => arun.address, now });
        await tick({ pool: c.pool, store, now, rescore });
      }
      const status = (await api.get(`/card/${arun.address}/status`)).body;
      expect(status).to.deep.equal({ cardId: 1, active: true, limit: "90.0", onTimeRepayments: 4 }); // W8: 50 -> 90
      expect((await c.pool.cards(1)).owed).to.equal(0n);
      expect(store.load().plans[0].status).to.equal("closed");
      expect((await buy(card, 20)).status).to.equal(200); // can buy again
    });
  });

  describe("W6: the security agent", () => {
    it("blocks the third rapid purchase, freezes the card, alerts, and a re-issue kills the stolen number", async () => {
      const card = (await open(meera)).body.cardDetails;
      const first = await buy(card, 15, { type: "weekly", parts: 2 }, shady.address);
      expect(first.status).to.equal(200); // 15 is under half the 50 limit
      expect((await buy(card, 15, undefined, shady.address)).status).to.equal(409);
      const third = await buy(card, 15, undefined, shady.address);
      expect(third.status).to.equal(403);
      expect(third.body).to.include({ frozen: true });
      expect(third.body.reasons[0]).to.include("3 purchase attempts");
      expect((await c.pool.cards(1)).frozen).to.equal(true);
      expect(alerts).to.have.length(1);
      expect(alerts[0]).to.include({ cardId: 1, action: "freeze", status: "open" });

      // The frozen card refuses everything else.
      expect((await buy(card, 1, undefined, c.merchant.address)).body.error).to.equal("card is frozen");

      // "Was this you?" -> No.
      const alertId = third.body.alertId;
      const stranger = await api.post(`/alerts/${alertId}/respond`).send({ answer: "no", ...(await sign(nobody, `alert${alertId}`, 1, "no")) });
      expect(stranger.status).to.equal(403);
      const no = await api.post(`/alerts/${alertId}/respond`).send({ answer: "no", ...(await sign(meera, `alert${alertId}`, 1, "no")) });
      expect(no.body.status).to.equal("fraud");
      expect(no.body.newCard.pan).to.not.equal(card.pan);
      expect((await buy(card, 1)).body.error).to.equal("unknown card"); // the stolen details are dead
      expect((await api.post(`/alerts/${alertId}/respond`).send({ answer: "no", ...(await sign(meera, `alert${alertId}`, 1, "no")) })).status).to.equal(409);

      // Meera unfreezes in one tap.
      expect((await api.post("/cards/1/unfreeze").send(await sign(nobody, "unfreeze", 1))).status).to.equal(403);
      expect((await api.post("/cards/1/unfreeze").send(await sign(meera, "unfreeze", 1))).body.frozen).to.equal(false);
    });

    it("three wrong CVVs lock and freeze the card, and raise an alert", async () => {
      const card = (await getArunCard()).cardDetails;
      const wrong = { ...card, cvv: card.cvv === "000" ? "111" : "000" };
      const attempt = () => api.post("/checkout").send({ ...wrong, merchant: c.merchant.address, amount: "5", plan: { type: "full" } });
      expect((await attempt()).status).to.equal(402);
      expect((await attempt()).status).to.equal(402);
      expect((await attempt()).status).to.equal(403);
      expect((await c.pool.cards(1)).frozen).to.equal(true);
      expect(alerts[0].rule).to.deep.equal(["wrong_cvv"]);
      expect((await buy(card, 5)).status).to.be.oneOf([402, 403]); // right details still refused
    });

    it("a big purchase at a new merchant is blocked; 'yes, it was me' trusts it", async () => {
      const card = (await getArunCard()).cardDetails;
      const blocked = await buy(card, 30, { type: "full" }, shady.address);
      expect(blocked.status).to.equal(403);
      expect(blocked.body.frozen).to.equal(false);
      expect((await c.pool.cards(1)).frozen).to.equal(false);
      const yes = await api.post(`/alerts/${blocked.body.alertId}/respond`).send({ answer: "yes", ...(await sign(arun, `alert${blocked.body.alertId}`, 1, "yes")) });
      expect(yes.body.status).to.equal("confirmed");
      expect((await buy(card, 30, { type: "full" }, shady.address)).status).to.equal(200);
    });

    it("user rules: a per-purchase cap, signed by the cardholder", async () => {
      const card = (await getArunCard()).cardDetails;
      const rules = { perPurchaseCap: 5 };
      const set = await api.put("/cards/1/rules").send({ rules, ...(await sign(arun, "rules", 1, ethers.id(JSON.stringify(rules)).slice(2, 18))) });
      expect(set.status).to.equal(200);
      const r = await buy(card, 10);
      expect(r.status).to.equal(403);
      expect(r.body.reasons).to.deep.equal(["Above your per-purchase cap"]);
      expect((await buy(card, 4)).status).to.equal(200);
    });

    it("manual freeze and unfreeze need the cardholder's signature", async () => {
      const card = (await getArunCard()).cardDetails;
      await open(arun2); // link a second wallet of the same person
      expect((await api.post("/cards/1/freeze").send(await sign(nobody, "freeze", 1))).status).to.equal(403);
      expect((await api.post("/cards/1/freeze").send(await sign(arun, "freeze", 1))).body.frozen).to.equal(true);
      expect((await buy(card, 5)).body.error).to.equal("card is frozen");
      await api.post("/cards/1/unfreeze").send(await sign(arun2, "unfreeze", 1)); // a linked wallet may unfreeze it too
      expect((await buy(card, 5)).status).to.equal(200);
    });

    it("a stale signature is refused (replay window)", async () => {
      await getArunCard();
      const old = await sign(arun, "freeze", 1);
      now += 600;
      expect((await api.post("/cards/1/freeze").send(old)).status).to.equal(401);
    });
  });

  describe("private data", () => {
    it("reveal returns the full number and CVV only to a signing cardholder", async () => {
      const shown = (await getArunCard()).cardDetails;
      expect((await api.post("/cards/1/reveal").send({})).status).to.equal(401);
      expect((await api.post("/cards/1/reveal").send(await sign(nobody, "reveal", 1))).status).to.equal(403);
      const r = await api.post("/cards/1/reveal").send(await sign(arun, "reveal", 1));
      expect(r.body).to.include({ pan: shown.pan, cvv: shown.cvv });
    });

    it("purchases and alerts are only visible to the cardholder", async () => {
      await getArunCard();
      expect((await api.get("/cards/1/alerts").query(await sign(nobody, "alerts", 1))).status).to.equal(403);
      expect((await api.get("/cards/1/alerts").query(await sign(arun, "alerts", 1))).status).to.equal(200);
      expect((await api.get("/cards/1/purchases").query(await sign(arun, "purchases", 1))).body.purchases).to.deep.equal([]);
    });

    it("the stored data holds no card number or CVV in plain text", async () => {
      const card = (await getArunCard()).cardDetails;
      await buy(card, 10);
      const raw = JSON.stringify(store.load());
      expect(raw).to.not.include(card.pan);
      expect(raw).to.not.include(`"${card.cvv}"`);
    });
  });

  it("checkout is rate limited (429)", async () => {
    await build({ rateLimit: 3 });
    const card = (await getArunCard()).cardDetails;
    for (let i = 0; i < 3; i++) await buy(card, 1, { type: "full" });
    expect((await buy(card, 1, { type: "full" })).status).to.equal(429);
  });
});
