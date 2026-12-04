const { expect } = require("chai");
const request = require("supertest");
const { ethers } = require("hardhat");
const { createApp } = require("../../service/app");
const { createLoans, applyMessage, lenderMessage, loanMessage, payloadHashOf, sha } = require("../../service/loans");
const { memoryStore } = require("../../service/store");

const U = (n) => ethers.parseUnits(String(n), 6);
const DAY = 86400;

describe("Phase 21: business loan service (apply, review, rules, lock, release)", () => {
  let usdt, desk, api, store, loans, notices, base, off, lender, stranger, borrower, supplier, other, service, humanOf;
  const now = () => base + off;

  beforeEach(async () => {
    [service, lender, stranger, borrower, supplier, other] = await ethers.getSigners();
    usdt = await (await ethers.getContractFactory("MockUSDT")).deploy();
    desk = await (await ethers.getContractFactory("LoanDesk")).deploy(usdt, service, service);
    await desk.grantRole(await desk.LENDER_ROLE(), lender);
    await usdt.mint(lender, U(1000));
    await usdt.connect(lender).approve(desk, U(1000));
    base = (await ethers.provider.getBlock("latest")).timestamp;
    off = 0;
    store = memoryStore();
    notices = [];
    humanOf = (w) => ethers.id("human:" + w.toLowerCase());
    const checkSelf = async (w) => (w.toLowerCase() === other.address.toLowerCase() ? { verified: false } : { verified: true, humanId: humanOf(w) });
    loans = createLoans({ desk, store, checkSelf, notifyParty: async (m) => void notices.push(m), clock: now });
    api = request(createApp({ pool: null, store, loans, loanDesk: desk, vault: null, checkSelf, underwrite: async () => ({}), notify: () => {}, clock: now }));
  });

  const doc = { name: "Shop lease", text: "Lease for unit 4, 12 months, rent 120 USDT." };
  const applyBody = async (w = borrower, over = {}) => {
    const clean = { businessName: "Meera Tailors", purpose: "Buy fabric and a sewing machine", amount: 300, documents: [{ ...doc, sha256: sha(doc.text) }], ...over };
    const ts = now();
    return { wallet: w.address, businessName: clean.businessName, purpose: clean.purpose, amount: clean.amount, documents: [doc], email: "meera@example.com", ts, signature: await w.signMessage(applyMessage(w.address, ts, payloadHashOf(clean))) };
  };
  const lsign = async (who, action, id, extra = "") => ({ ts: now(), signature: await who.signMessage(lenderMessage(action, id, now(), extra)) });
  const bsign = async (who, action, id, extra = "") => ({ ts: now(), signature: await who.signMessage(loanMessage(action, id, now(), extra)) });
  const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const terms = (over = {}) => ({ principal: 100, perPaymentCap: 40, instalments: 4, intervalDays: 30, recipients: [supplier.address], ...over });

  async function approved() {
    await api.post("/loans/applications").send(await applyBody()).expect(200);
    const body = { decision: "approve", terms: terms(), ...(await lsign(lender, "review", 1, "approve")) };
    await api.post("/lender/applications/1/review").send(body).expect(200);
  }
  async function funded(over = {}) {
    await approved();
    const t = { ...terms(), ...over };
    await desk.connect(lender).createLoan(humanOf(borrower.address), borrower.address, U(t.principal), t.instalments, U(t.perPaymentCap), now() + 200 * DAY, t.recipients);
    await api.post("/lender/applications/1/activate").send({ loanId: 1, ...(await lsign(lender, "activate", 1, "1")) }).expect(200);
  }
  const spend = async (to, amount, who = borrower) => api.post("/loans/1/spend").send({ to, amount, ...(await bsign(who, "spend", 1, `${to.toLowerCase()}:${amount}`)) });

  describe("applying", () => {
    it("takes a signed application from a Self-verified person and tells the lender", async () => {
      const r = await api.post("/loans/applications").send(await applyBody()).expect(200);
      expect(r.body).to.include({ id: 1, status: "submitted", businessName: "Meera Tailors" });
      expect(r.body.humanId).to.equal(undefined);
      expect(r.body.documents[0]).to.deep.equal({ name: "Shop lease", sha256: sha(doc.text) }); // no text back to the public form
      expect(notices.map((n) => n.to)).to.deep.equal(["lender"]);
    });

    it("refuses a wallet that is not Self-verified, a wrong signature, a changed payload and a second open application", async () => {
      expect((await api.post("/loans/applications").send(await applyBody(other))).status).to.equal(403);
      const forged = await applyBody();
      forged.signature = await stranger.signMessage(applyMessage(borrower.address, forged.ts, "0x00"));
      expect((await api.post("/loans/applications").send(forged)).status).to.equal(401);
      const tampered = await applyBody();
      tampered.amount = 999999; // changed after signing
      expect((await api.post("/loans/applications").send(tampered)).status).to.equal(401);
      await api.post("/loans/applications").send(await applyBody()).expect(200);
      expect((await api.post("/loans/applications").send(await applyBody())).status).to.equal(409);
    });

    it("validates the form", async () => {
      for (const over of [{ amount: 0 }, { amount: 5_000_000 }, { businessName: "" }, { purpose: "" }]) {
        const b = await applyBody(borrower, over);
        Object.assign(b, over);
        b.signature = await borrower.signMessage(applyMessage(borrower.address, b.ts, payloadHashOf({ businessName: b.businessName, purpose: b.purpose, amount: b.amount, documents: [{ sha256: sha(doc.text) }] })));
        expect((await api.post("/loans/applications").send(b)).status, JSON.stringify(over)).to.equal(400);
      }
    });
  });

  describe("the lender's review", () => {
    beforeEach(async () => void (await api.post("/loans/applications").send(await applyBody()).expect(200)));

    it("only a wallet with the on-chain lender role can see or decide", async () => {
      const q = await lsign(stranger, "list", 0);
      expect((await api.get(`/lender/applications?${qs(q)}`)).status).to.equal(403);
      const body = { decision: "reject", ...(await lsign(stranger, "review", 1, "reject")) };
      expect((await api.post("/lender/applications/1/review").send(body)).status).to.equal(403);
      const ok = await api.get(`/lender/applications?${qs(await lsign(lender, "list", 0))}`).expect(200);
      expect(ok.body.applications[0].documents[0].text).to.equal(doc.text); // the lender reads the documents
      expect(ok.body.applications[0].humanId).to.be.a("string");
    });

    it("schedules a meeting and the borrower is told", async () => {
      const meetingAt = now() + 2 * DAY;
      const r = await api.post("/lender/applications/1/review").send({ decision: "meeting", meetingAt, note: "bring your sales book", ...(await lsign(lender, "review", 1, "meeting")) }).expect(200);
      expect(r.body.status).to.equal("meeting");
      const n = notices.at(-1);
      expect(n).to.include({ to: "borrower", email: "meera@example.com" });
      expect(n.text).to.include("meet you").and.include("bring your sales book");
      const past = await api.post("/lender/applications/1/review").send({ decision: "meeting", meetingAt: now() - 5, ...(await lsign(lender, "review", 1, "meeting")) });
      expect(past.status).to.equal(400);
    });

    it("rejects, and a rejected application cannot be approved afterwards", async () => {
      await api.post("/lender/applications/1/review").send({ decision: "reject", note: "not now", ...(await lsign(lender, "review", 1, "reject")) }).expect(200);
      const again = await api.post("/lender/applications/1/review").send({ decision: "approve", terms: terms(), ...(await lsign(lender, "review", 1, "approve")) });
      expect(again.status).to.equal(409);
    });

    it("approval needs sensible terms, and the borrower cannot be a recipient", async () => {
      for (const bad of [{ perPaymentCap: 500 }, { instalments: 0 }, { recipients: [] }, { recipients: [borrower.address] }, { recipients: ["nope"] }, { principal: 0 }]) {
        const r = await api.post("/lender/applications/1/review").send({ decision: "approve", terms: terms(bad), ...(await lsign(lender, "review", 1, "approve")) });
        expect(r.status, JSON.stringify(bad)).to.equal(400);
      }
    });

    it("a signature for one decision cannot be reused for another", async () => {
      const asReject = await lsign(lender, "review", 1, "reject");
      const r = await api.post("/lender/applications/1/review").send({ decision: "approve", terms: terms(), ...asReject });
      expect(r.status).to.equal(403); // the changed text recovers some other address, which is not a lender
      expect((await api.get(`/lender/applications?${qs(await lsign(lender, "list", 0))}`)).body.applications[0].status).to.equal("submitted");
    });
  });

  describe("funding and activation", () => {
    beforeEach(approved);

    it("activates only when the on-chain loan matches the approved terms", async () => {
      const act = async () => api.post("/lender/applications/1/activate").send({ loanId: 1, ...(await lsign(lender, "activate", 1, "1")) });
      await desk.connect(lender).createLoan(humanOf(borrower.address), borrower.address, U(90), 4, U(40), now() + 100 * DAY, [supplier.address]); // 90, not 100
      const r = await act();
      expect(r.status).to.equal(409);
      expect(r.body.error).to.include("amount");
    });

    it("rejects a loan for another borrower or with an extra missing recipient", async () => {
      await desk.connect(lender).createLoan(humanOf(other.address), other.address, U(100), 4, U(40), now() + 100 * DAY, [stranger.address]);
      const r = await api.post("/lender/applications/1/activate").send({ loanId: 1, ...(await lsign(lender, "activate", 1, "1")) });
      expect(r.status).to.equal(409);
      expect(r.body.error).to.include("borrower").and.include("recipient");
    });

    it("works when it matches, and tells the borrower", async () => {
      await desk.connect(lender).createLoan(humanOf(borrower.address), borrower.address, U(100), 4, U(40), now() + 100 * DAY, [supplier.address]);
      const r = await api.post("/lender/applications/1/activate").send({ loanId: 1, ...(await lsign(lender, "activate", 1, "1")) }).expect(200);
      expect(r.body).to.include({ status: "active", loanId: 1 });
      expect(notices.at(-1).subject).to.include("ready");
    });
  });

  describe("spending, watching and locking", () => {
    beforeEach(() => funded());

    it("pays an approved recipient inside the cap and records it", async () => {
      const r = await spend(supplier.address, 30).then((x) => (expect(x.status, JSON.stringify(x.body)).to.equal(200), x));
      expect(await usdt.balanceOf(supplier)).to.equal(U(30));
      const v = await api.get(`/loans/1?${qs(await bsign(borrower, "view", 1))}`).expect(200);
      expect(v.body).to.include({ spent: "30.0", owed: "30.0", locked: false });
      expect(v.body.activity.some((a) => a.kind === "paid" && a.tx === r.body.tx)).to.equal(true);
    });

    it("a payment to an unapproved address is blocked, LOCKS the loan on-chain, and both sides are told", async () => {
      const r = await spend(other.address, 10);
      expect(r.status).to.equal(403);
      expect(r.body).to.include({ locked: true });
      expect(await usdt.balanceOf(other)).to.equal(0n);
      expect((await desk.loans(1)).locked).to.equal(true);
      expect(notices.filter((n) => /LOCKED|locked/.test(n.subject)).map((n) => n.to).sort()).to.deep.equal(["borrower", "lender"]);
      expect((await spend(supplier.address, 5)).status).to.equal(423); // nothing moves while locked
    });

    it("a payment over the lender's cap locks the loan too", async () => {
      expect((await spend(supplier.address, 41)).status).to.equal(403);
      expect((await desk.loans(1)).locked).to.equal(true);
    });

    it("four quick attempts lock the loan", async () => {
      for (let i = 0; i < 3; i++) expect((await spend(supplier.address, 1)).status).to.equal(200);
      const r = await spend(supplier.address, 1);
      expect(r.status).to.equal(403);
      expect(r.body.reasons.join()).to.include("4 spend attempts");
    });

    it("only the borrower can spend, and a signature for one payment cannot pay another", async () => {
      expect((await spend(supplier.address, 5, stranger)).status).to.equal(403);
      const sig = await bsign(borrower, "spend", 1, `${supplier.address.toLowerCase()}:5`);
      const r = await api.post("/loans/1/spend").send({ to: supplier.address, amount: 6, ...sig });
      expect(r.status).to.equal(403); // a different amount recovers some other address, not the borrower
      expect(await usdt.balanceOf(supplier)).to.equal(0n);
    });

    it("only the lender can release: a stranger's, the borrower's and the service's signatures fail", async () => {
      await spend(other.address, 10); // locks
      const hash = (await api.get(`/loans/1?${qs(await bsign(borrower, "view", 1))}`)).body.releaseHash;
      expect(hash).to.match(/^0x[0-9a-f]{64}$/);
      for (const who of [stranger, borrower, service]) {
        const r = await api.post("/lender/loans/1/release").send({ signature: await who.signMessage(ethers.getBytes(hash)) });
        expect(r.status).to.equal(403);
      }
      expect((await desk.loans(1)).locked).to.equal(true);
      const ok = await api.post("/lender/loans/1/release").send({ signature: await lender.signMessage(ethers.getBytes(hash)) }).expect(200);
      expect(ok.body.released).to.equal(true);
      expect((await spend(supplier.address, 5)).status).to.equal(200);
    });

    it("the lender can lock by hand; another lender cannot touch this loan", async () => {
      await desk.grantRole(await desk.LENDER_ROLE(), stranger);
      expect((await api.post("/lender/loans/1/lock").send(await lsign(stranger, "lock", 1))).status).to.equal(403);
      await api.post("/lender/loans/1/lock").send(await lsign(lender, "lock", 1)).expect(200);
      expect((await desk.loans(1)).locked).to.equal(true);
    });

    it("a missed instalment locks the loan; a repaid one does not", async () => {
      await spend(supplier.address, 40);
      off = 29 * DAY;
      expect(await loans.tick()).to.deep.equal([]); // first instalment not yet due
      off = 32 * DAY;
      expect(await loans.tick()).to.deep.equal([1]); // 10 USDT was due (a quarter of 40) and nothing was repaid
      expect((await desk.loans(1)).locked).to.equal(true);
    });

    it("an instalment paid on time keeps the loan open", async () => {
      await spend(supplier.address, 40);
      await usdt.mint(borrower, U(10));
      await usdt.connect(borrower).approve(desk, U(10));
      await desk.connect(borrower).repay(1, U(10));
      off = 32 * DAY;
      expect(await loans.tick()).to.deep.equal([]);
      expect((await desk.loans(1)).locked).to.equal(false);
    });
  });
});
