const { expect } = require("chai");
const { ethers } = require("hardhat");
const crypto = require("crypto");
const request = require("supertest");
const { createNotifier } = require("../../service/notifier");
const { createApp, openMessage, actionMessage } = require("../../service/app");
const { createVault } = require("../../service/vault");
const { memoryStore } = require("../../service/store");
const { makeSelfChecker } = require("../../service/self");
const { scoreWallet, MONTH, DAY } = require("../../service/underwriting");
const { deploy, U } = require("../helpers");

const NOW = 1_800_000_000;
const alert = { id: 7, cardId: 1, action: "freeze", amount: 15, merchant: "0xabc", reasons: ["3 purchase attempts within 5 minutes"], status: "open" };

// Fake Telegram: records calls; `fail` makes it answer 500.
function fakeFetch({ fail = false } = {}) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, body: init && init.body ? JSON.parse(init.body) : null });
    return fail
      ? { ok: false, status: 500, json: async () => ({ ok: false, description: "boom" }) }
      : { ok: true, status: 200, json: async () => ({ ok: true, result: [] }) };
  };
  f.calls = calls;
  return f;
}
const fakeMailer = ({ fail = false } = {}) => {
  const sent = [];
  return { sent, sendMail: async (m) => (fail ? Promise.reject(new Error("smtp down")) : void sent.push(m)) };
};

describe("Phase 11: fraud alerts by Telegram and email", () => {
  let store, fetchImpl, mailer, notifier, now;
  const build = (over = {}) => {
    fetchImpl = over.fetchImpl || fakeFetch();
    mailer = over.mailer || fakeMailer();
    notifier = createNotifier({
      store,
      clock: () => now,
      telegram: { token: "123:ABC" },
      email: { transport: mailer, from: "WalletCard <alerts@example.com>" },
      fallback: over.fallback || {},
      appUrl: "https://walletcard.example",
      fetchImpl,
      ...over.extra,
    });
  };
  beforeEach(() => {
    store = memoryStore();
    now = NOW;
    build();
  });
  const withContacts = (c) => store.save({ ...store.load(), contacts: { 1: c } });

  it("sends on both channels, with amount, merchant and reason", async () => {
    withContacts({ email: "arun@example.com", telegramChatId: "555" });
    const r = await notifier.notify(alert);
    expect(r).to.deep.equal([{ channel: "telegram", ok: true }, { channel: "email", ok: true }]);
    const tg = fetchImpl.calls[0];
    expect(tg.url).to.equal("https://api.telegram.org/bot123:ABC/sendMessage");
    expect(tg.body.chat_id).to.equal("555");
    expect(tg.body).to.not.have.property("parse_mode"); // plain text only
    for (const text of [tg.body.text, mailer.sent[0].text]) {
      expect(text).to.include("FROZEN").and.include("15 USDT").and.include("0xabc").and.include("3 purchase attempts");
      expect(text).to.include("https://walletcard.example");
    }
    expect(mailer.sent[0]).to.include({ to: "arun@example.com" });
    expect(mailer.sent[0].subject).to.include("was this you");
  });

  it("a blocked-only alert is worded differently from a freeze", async () => {
    withContacts({ email: "arun@example.com" });
    await notifier.notify({ ...alert, action: "block" });
    expect(mailer.sent[0].text).to.include("BLOCKED").and.not.include("FROZEN");
  });

  it("Telegram down: the email still goes out, and nothing throws", async () => {
    const logs = [];
    build({ fetchImpl: fakeFetch({ fail: true }), extra: { log: (m) => logs.push(m) } });
    withContacts({ email: "arun@example.com", telegramChatId: "555" });
    const r = await notifier.notify(alert);
    expect(r.find((x) => x.channel === "telegram")).to.include({ ok: false });
    expect(r.find((x) => x.channel === "email").ok).to.equal(true);
    expect(mailer.sent).to.have.length(1);
    expect(logs[0]).to.include("telegram failed");
  });

  it("email down: Telegram still goes out", async () => {
    build({ mailer: fakeMailer({ fail: true }) });
    withContacts({ email: "arun@example.com", telegramChatId: "555" });
    const r = await notifier.notify(alert);
    expect(r.find((x) => x.channel === "email").ok).to.equal(false);
    expect(fetchImpl.calls).to.have.length(1);
  });

  it("no contacts and no fallback: nothing is sent and nothing breaks", async () => {
    expect(await notifier.notify(alert)).to.deep.equal([]);
    expect(fetchImpl.calls).to.have.length(0);
  });

  it("the operator fallback gets a copy, without sending twice to the same place", async () => {
    build({ fallback: { email: "ops@example.com", telegramChatId: "999" } });
    withContacts({ email: "ops@example.com", telegramChatId: "555" });
    await notifier.notify(alert);
    expect(mailer.sent.map((m) => m.to)).to.deep.equal(["ops@example.com"]);
    expect(fetchImpl.calls.map((c) => c.body.chat_id)).to.have.members(["555", "999"]);
  });

  it("rejects bad email addresses, including header injection", () => {
    for (const bad of ["", "nope", "a@b", "a b@c.com", "a@b.com\nBcc: x@y.com", "<x>@y.com"]) {
      expect(() => notifier.setEmail(1, bad), bad).to.throw("bad email");
    }
    notifier.setEmail(1, "arun@example.com");
    expect(store.load().contacts[1].email).to.equal("arun@example.com");
  });

  describe("linking a Telegram chat with a one-time code", () => {
    const start = (code, over = {}) => ({ update_id: 10, message: { chat: { id: 4242, type: "private" }, text: `/start ${code}`, ...over } });

    it("links the chat and confirms, then the code cannot be reused", async () => {
      const { code, url } = notifier.createTelegramLink(1, "walletcard_bot");
      expect(url).to.equal(`https://t.me/walletcard_bot?start=${code}`);
      expect(await notifier.handleUpdates([start(code)])).to.equal(11);
      expect(store.load().contacts[1].telegramChatId).to.equal("4242");
      expect(fetchImpl.calls.at(-1).body.text).to.include("linked");
      store.save({ ...store.load(), contacts: {} });
      await notifier.handleUpdates([start(code)]);
      expect(store.load().contacts[1]).to.equal(undefined); // already used
    });

    it("an expired code is refused", async () => {
      const { code } = notifier.createTelegramLink(1);
      now += 16 * 60;
      await notifier.handleUpdates([start(code)]);
      expect((store.load().contacts || {})[1]).to.equal(undefined);
      expect(fetchImpl.calls.at(-1).body.text).to.include("expired");
    });

    it("ignores group chats, other commands, wrong codes and junk updates", async () => {
      const { code } = notifier.createTelegramLink(1);
      await notifier.handleUpdates([
        start(code, { chat: { id: 1, type: "group" } }),
        start("wrongwrongwrong"),
        { update_id: 20, message: { chat: { id: 2, type: "private" }, text: "hello" } },
        { update_id: 21 },
        { update_id: 22, message: { chat: { id: 2, type: "private" } } },
      ]);
      expect((store.load().contacts || {})[1]).to.equal(undefined);
    });
  });

  describe("through the API and a real fraud event", () => {
    let c, api, alerts, arun, stranger;
    const hist = () => {
      const incoming = [], outgoing = [];
      for (let k = 0; k < 6; k++) {
        incoming.push({ amount: U(300), ts: NOW - k * MONTH - DAY, from: "0x" + "c".repeat(40) });
        outgoing.push({ amount: U(150), ts: NOW - k * MONTH - 2 * DAY, to: "0x" + "5".repeat(40) });
      }
      return { incoming, outgoing, balances: [{ ts: NOW - DAY, balance: U(200) }], firstSeen: NOW - 200 * DAY };
    };
    const sign = async (who, action, id, extra = "") => ({ ts: NOW, signature: await who.signMessage(actionMessage(action, id, NOW, extra)) });

    async function boot({ configured = true, notify } = {}) {
      c = await deploy();
      [arun, stranger] = [c.priya, (await ethers.getSigners())[10]];
      store = memoryStore();
      build();
      const registry = await (await ethers.getContractFactory("MockSelfRegistry")).deploy();
      await registry.verify(arun.address, ethers.id("human:arun"));
      api = request(
        createApp({
          pool: c.pool,
          store,
          vault: createVault({ key: crypto.randomBytes(32), store, clock: () => NOW }),
          underwrite: async ({ poolAvailable }) => scoreWallet({ history: hist(), now: NOW, poolAvailable }),
          checkSelf: makeSelfChecker({ registry: await registry.getAddress(), runner: ethers.provider }),
          notify: notify || ((a) => notifier.notify(a)),
          notifier: configured ? notifier : null,
          botUsername: () => "walletcard_bot",
          clock: () => NOW,
        })
      );
      return (await api.post("/cards").send({ wallet: arun.address, signature: await arun.signMessage(openMessage(arun.address)) })).body.cardDetails;
    }
    const wrongCvv = (card) => api.post("/checkout").send({ ...card, cvv: card.cvv === "000" ? "111" : "000", merchant: c.merchant.address, amount: "5", plan: { type: "full" } });

    it("contacts need the cardholder's signature and a valid address", async () => {
      await boot();
      const put = async (who, email) => api.put("/cards/1/contacts").send({ email, ...(await sign(who, "contacts", 1, ethers.id(email).slice(2, 18))) });
      expect((await api.put("/cards/1/contacts").send({ email: "a@b.com" })).status).to.equal(401);
      expect((await put(stranger, "evil@example.com")).status).to.equal(403);
      expect((await put(arun, "not-an-email")).status).to.equal(400);
      expect((await put(arun, "arun@example.com")).status).to.equal(200);
      expect(store.load().contacts[1].email).to.equal("arun@example.com");
    });

    it("someone cannot swap the email by replaying a signature made for another address", async () => {
      await boot();
      const sig = await sign(arun, "contacts", 1, ethers.id("arun@example.com").slice(2, 18));
      expect((await api.put("/cards/1/contacts").send({ email: "attacker@example.com", ...sig })).status).to.equal(403);
      expect((store.load().contacts || {})[1]).to.equal(undefined);
    });

    it("telegram-link: 501 when not configured, a link when it is", async () => {
      await boot({ configured: false });
      expect((await api.post("/cards/1/telegram-link").send(await sign(arun, "telegram", 1))).status).to.equal(501);
      await boot();
      expect((await api.post("/cards/1/telegram-link").send(await sign(stranger, "telegram", 1))).status).to.equal(403);
      const r = await api.post("/cards/1/telegram-link").send(await sign(arun, "telegram", 1));
      expect(r.body.url).to.match(/^https:\/\/t\.me\/walletcard_bot\?start=/);
    });

    it("a locked card sends BOTH a Telegram message and an email to the cardholder", async () => {
      const card = await boot();
      store.save({ ...store.load(), contacts: { 1: { email: "arun@example.com", telegramChatId: "555" } } });
      await wrongCvv(card);
      await wrongCvv(card);
      expect((await wrongCvv(card)).status).to.equal(403);
      // Delivery is fire-and-forget by design, so wait for it (up to 3s) instead of guessing a delay.
      for (let i = 0; i < 60 && !(mailer.sent.length && fetchImpl.calls.length); i++) await new Promise((r) => setTimeout(r, 50));
      expect(mailer.sent).to.have.length(1);
      expect(fetchImpl.calls).to.have.length(1);
      expect(mailer.sent[0].text).to.include("FROZEN").and.include("wrong CVV");
      expect(mailer.sent[0].text).to.not.include(card.pan).and.not.include(card.cvv);
    });

    it("a notifier that throws or rejects never breaks checkout", async () => {
      for (const notify of [() => { throw new Error("sync boom"); }, () => Promise.reject(new Error("async boom"))]) {
        const card = await boot({ notify });
        await wrongCvv(card);
        await wrongCvv(card);
        const r = await wrongCvv(card);
        expect(r.status).to.equal(403);
        expect(r.body.error).to.equal("card locked");
        expect((await c.pool.cards(1)).frozen).to.equal(true);
      }
    });
  });
});
