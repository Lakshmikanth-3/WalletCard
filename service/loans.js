// Business loans (LoanDesk). A verified person applies with their business plan and documents, a LENDER
// (an organisation with the on-chain LENDER role) reviews, can ask for a meeting, and writes the rules:
// amount, instalments, who may be paid, the cap per payment, an expiry. The money sits in escrow and
// moves only inside those rules. The security agent watches every spend and locks the loan on suspicious
// activity; only that loan's lender can release it.
//
// Everything a person or lender does is a signed message, checked here. The lender role itself is checked
// on-chain, so the service cannot invent a lender.
const crypto = require("crypto");
const { ethers } = require("ethers");

const AUTH_WINDOW_SEC = 120;
const DAY = 86400;
const MAX = { name: 80, purpose: 2000, docs: 10, docName: 80, docText: 8000, note: 500, recipients: 10, amount: 1_000_000 };

const fmt = (v) => ethers.formatUnits(v, 6);
const sha = (s) => "0x" + crypto.createHash("sha256").update(s).digest("hex");

class LoanError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// What each signature covers (the app signs exactly this text).
const applyMessage = (wallet, ts, payloadHash) => `WalletCard:apply:${wallet.toLowerCase()}:${ts}:${payloadHash}`;
const lenderMessage = (action, id, ts, extra = "") => `WalletCard:lender:${action}:${id}:${ts}${extra ? ":" + extra : ""}`;
const loanMessage = (action, id, ts, extra = "") => `WalletCard:loan:${action}:${id}:${ts}${extra ? ":" + extra : ""}`;

function payloadHashOf({ businessName, purpose, amount, documents }) {
  return ethers.id(JSON.stringify({ businessName, purpose, amount: String(amount), documents: documents.map((d) => d.sha256) })).slice(0, 18);
}

/** Pure security rules for a spend attempt on a loan. Returns { decision, lock, reasons }. */
function evaluateSpend({ loan, to, amount, allowed, now, attempts = [] }) {
  const reasons = [];
  if (!allowed) reasons.push("Payment to a recipient the lender did not approve");
  if (amount > loan.cap) reasons.push("Payment above the lender's cap per payment");
  const recent = attempts.filter((a) => now - a.at <= 5 * 60).length;
  if (recent + 1 >= 4) reasons.push("4 spend attempts within 5 minutes");
  if (now > loan.expiry) return { decision: "block", lock: false, reasons: ["The loan has expired"] };
  return reasons.length ? { decision: "block", lock: true, reasons } : { decision: "allow", lock: false, reasons };
}

function createLoans({ desk, store, checkSelf, notifyParty = async () => {}, clock = () => Math.floor(Date.now() / 1000), graceSec = 86400 }) {
  const load = () => {
    const db = store.load();
    for (const k of ["applications", "loanActivity"]) db[k] = db[k] || [];
    return db;
  };
  const mutate = (fn) => {
    const db = load();
    const out = fn(db);
    store.save(db);
    return out;
  };
  const note = (kind, fields) => mutate((db) => void db.loanActivity.push({ at: clock(), kind, ...fields }));
  const tell = (msg) => Promise.resolve(notifyParty(msg)).catch(() => {});

  function checkTime(ts) {
    const t = Number(ts);
    if (!Number.isInteger(t) || Math.abs(clock() - t) > AUTH_WINDOW_SEC) throw new LoanError(401, "stale or missing timestamp");
    return t;
  }
  function signerOf(message, signature) {
    try {
      return ethers.verifyMessage(message, signature);
    } catch {
      throw new LoanError(401, "bad or missing signature");
    }
  }
  /** A signature from a wallet that holds the LENDER role on-chain. */
  async function lenderAuth(action, id, { ts, signature }, extra = "") {
    const signer = signerOf(lenderMessage(action, id, checkTime(ts), extra), signature);
    if (!(await desk.hasRole(await desk.LENDER_ROLE(), signer))) throw new LoanError(403, "not a registered lender");
    return signer;
  }
  async function loanParty(loanId, action, body, extra = "") {
    const signer = signerOf(loanMessage(action, loanId, checkTime(body.ts), extra), body.signature);
    const l = await desk.loans(loanId);
    if (l.borrower === ethers.ZeroAddress) throw new LoanError(404, "no such loan");
    const who = signer.toLowerCase() === l.borrower.toLowerCase() ? "borrower" : signer.toLowerCase() === l.lender.toLowerCase() ? "lender" : null;
    if (!who) throw new LoanError(403, "not a party to this loan");
    return { signer, who, loan: l };
  }

  const appView = (a, forLender) => {
    const { humanId, documents, ...rest } = a;
    return { ...rest, documents: documents.map((d) => ({ name: d.name, sha256: d.sha256, ...(forLender ? { text: d.text } : {}) })), ...(forLender ? { humanId } : {}) };
  };

  // ---------------------------------------------------------------- applying

  async function apply(body) {
    const { wallet, businessName, purpose, documents = [], email, ts, signature } = body || {};
    if (!ethers.isAddress(wallet || "")) throw new LoanError(400, "bad wallet");
    const amount = Number(body.amount);
    if (!(amount > 0) || amount > MAX.amount) throw new LoanError(400, "amount must be above 0 and at most " + MAX.amount);
    if (typeof businessName !== "string" || !businessName.trim() || businessName.length > MAX.name) throw new LoanError(400, "business name is required (80 characters at most)");
    if (typeof purpose !== "string" || !purpose.trim() || purpose.length > MAX.purpose) throw new LoanError(400, "say what the money is for (2000 characters at most)");
    if (!Array.isArray(documents) || documents.length > MAX.docs) throw new LoanError(400, "at most 10 documents");
    const docs = documents.map((d) => {
      if (!d || typeof d.name !== "string" || !d.name || d.name.length > MAX.docName) throw new LoanError(400, "each document needs a name");
      if (typeof d.text !== "string" || d.text.length > MAX.docText) throw new LoanError(400, "each document needs its text (8000 characters at most)");
      return { name: d.name, text: d.text, sha256: sha(d.text) };
    });
    const clean = { businessName: businessName.trim(), purpose: purpose.trim(), amount, documents: docs };
    const signer = signerOf(applyMessage(wallet, checkTime(ts), payloadHashOf(clean)), signature);
    if (signer.toLowerCase() !== wallet.toLowerCase()) throw new LoanError(401, "signature does not match wallet");

    const self = await checkSelf(wallet);
    if (!self.verified) throw new LoanError(403, "Self Agent ID not verified");
    const open = load().applications.find((a) => a.humanId === self.humanId && !["rejected", "closed"].includes(a.status));
    if (open) throw new LoanError(409, "you already have an application in progress", { applicationId: open.id });

    const app = mutate((db) => {
      const a = { id: db.applications.length + 1, wallet: wallet.toLowerCase(), humanId: self.humanId, businessName: clean.businessName, purpose: clean.purpose, amount, documents: docs, email: email || null, status: "submitted", submittedAt: clock(), history: [{ at: clock(), event: "submitted" }] };
      db.applications.push(a);
      return a;
    });
    await tell({ to: "lender", subject: `WalletCard: new loan application #${app.id}`, text: `${app.businessName} asks for ${amount} USDT.\nPurpose: ${app.purpose.slice(0, 300)}\nDocuments: ${docs.length}\nReview it in the lender dashboard.` });
    return appView(app, false);
  }

  async function lenderList(query) {
    await lenderAuth("list", 0, query);
    return { applications: load().applications.map((a) => appView(a, true)) };
  }

  async function myApplications(wallet, body) {
    if (!ethers.isAddress(wallet || "")) throw new LoanError(400, "bad wallet");
    const signer = signerOf(loanMessage("mine", wallet.toLowerCase(), checkTime(body.ts)), body.signature);
    if (signer.toLowerCase() !== wallet.toLowerCase()) throw new LoanError(403, "not your wallet");
    return { applications: load().applications.filter((a) => a.wallet === wallet.toLowerCase()).map((a) => appView(a, false)) };
  }

  // ---------------------------------------------------------------- lender decides

  function checkTerms(t, app) {
    if (!t || typeof t !== "object") throw new LoanError(400, "terms are required to approve");
    const principal = Number(t.principal), cap = Number(t.perPaymentCap), instalments = Number(t.instalments), intervalDays = Number(t.intervalDays || 30);
    if (!(principal > 0) || principal > MAX.amount) throw new LoanError(400, "bad amount");
    if (!(cap > 0) || cap > principal) throw new LoanError(400, "the cap per payment must be above 0 and at most the amount");
    if (!Number.isInteger(instalments) || instalments < 1 || instalments > 24) throw new LoanError(400, "instalments must be 1 to 24");
    if (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 365) throw new LoanError(400, "days between instalments must be 1 to 365");
    const recipients = [...new Set((t.recipients || []).map((r) => String(r).toLowerCase()))];
    if (!recipients.length || recipients.length > MAX.recipients || !recipients.every((r) => ethers.isAddress(r))) throw new LoanError(400, "give 1 to 10 recipient addresses");
    if (recipients.includes(app.wallet)) throw new LoanError(400, "the borrower's own wallet cannot be a recipient");
    const spendDays = Number(t.spendDays || instalments * intervalDays);
    if (!Number.isInteger(spendDays) || spendDays < 1 || spendDays > 730) throw new LoanError(400, "spending window must be 1 to 730 days");
    return { principal, perPaymentCap: cap, instalments, intervalDays, recipients, spendDays };
  }

  async function review(id, body) {
    const decision = String((body || {}).decision || "");
    if (!["meeting", "approve", "reject"].includes(decision)) throw new LoanError(400, "decision must be meeting, approve or reject");
    const lender = await lenderAuth("review", id, body, decision);
    const app = load().applications.find((a) => a.id === Number(id));
    if (!app) throw new LoanError(404, "no such application");
    if (["rejected", "active", "closed"].includes(app.status)) throw new LoanError(409, "this application is already " + app.status);
    const comment = String(body.note || "").slice(0, MAX.note);
    let terms = null, meetingAt = null;
    if (decision === "meeting") {
      meetingAt = Number(body.meetingAt);
      if (!Number.isInteger(meetingAt) || meetingAt <= clock()) throw new LoanError(400, "pick a meeting time in the future");
    }
    if (decision === "approve") terms = checkTerms(body.terms, app);

    mutate((db) => {
      const a = db.applications.find((x) => x.id === app.id);
      a.status = decision === "meeting" ? "meeting" : decision === "approve" ? "approved" : "rejected";
      a.lender = lender.toLowerCase();
      if (meetingAt) a.meetingAt = meetingAt;
      if (terms) a.terms = terms;
      a.history.push({ at: clock(), event: a.status, by: lender.toLowerCase(), note: comment });
    });
    const words = { meeting: `The lender would like to meet you on ${new Date(meetingAt * 1000).toUTCString()}.`, approve: `Approved: ${terms && terms.principal} USDT. The lender will now fund the loan on-chain.`, reject: "The lender declined this application." };
    await tell({ to: "borrower", email: app.email, subject: `WalletCard application #${app.id}: ${decision}`, text: `${words[decision]}${comment ? "\nNote: " + comment : ""}` });
    return appView(load().applications.find((a) => a.id === app.id), true);
  }

  /** After the lender funded the loan on-chain, check it matches what was approved, then mark it active. */
  async function activate(id, body) {
    const lender = await lenderAuth("activate", id, body, String(body.loanId));
    const app = load().applications.find((a) => a.id === Number(id));
    if (!app) throw new LoanError(404, "no such application");
    if (app.status !== "approved") throw new LoanError(409, "only an approved application can be activated");
    if (app.lender !== lender.toLowerCase()) throw new LoanError(403, "a different lender approved this application");
    const loanId = Number(body.loanId);
    if (!Number.isInteger(loanId) || loanId < 1) throw new LoanError(400, "bad loan id");
    const l = await desk.loans(loanId);
    const t = app.terms;
    const wrong = [];
    if (l.borrower.toLowerCase() !== app.wallet) wrong.push("borrower");
    if (l.lender.toLowerCase() !== lender.toLowerCase()) wrong.push("lender");
    if (l.humanId !== app.humanId) wrong.push("person");
    if (l.principal !== ethers.parseUnits(String(t.principal), 6)) wrong.push("amount");
    if (l.perPaymentCap !== ethers.parseUnits(String(t.perPaymentCap), 6)) wrong.push("cap per payment");
    if (Number(l.instalments) !== t.instalments) wrong.push("instalments");
    for (const r of t.recipients) if (!(await desk.allowedTo(loanId, r))) wrong.push("recipient " + r);
    if (wrong.length) throw new LoanError(409, "the on-chain loan does not match the approved terms: " + wrong.join(", "));
    mutate((db) => {
      const a = db.applications.find((x) => x.id === app.id);
      Object.assign(a, { status: "active", loanId, activatedAt: clock(), expiry: Number(l.expiry) });
      a.history.push({ at: clock(), event: "active", loanId });
    });
    await tell({ to: "borrower", email: app.email, subject: `WalletCard loan #${loanId} is ready`, text: `Your ${t.principal} USDT loan is funded. You can pay the approved recipients only, up to ${t.perPaymentCap} USDT per payment.` });
    return appView(load().applications.find((a) => a.id === app.id), true);
  }

  // ---------------------------------------------------------------- spending and watching

  const owedOf = async (loanId) => ethers.formatUnits(await desk.owed(loanId), 6);

  async function loanView(loanId, who) {
    const l = await desk.loans(loanId);
    const view = {
      loanId: Number(loanId), borrower: l.borrower, lender: l.lender, principal: fmt(l.principal), spent: fmt(l.spent), repaid: fmt(l.repaid), owed: fmt(l.spent - l.repaid),
      perPaymentCap: fmt(l.perPaymentCap), instalments: Number(l.instalments), expiry: Number(l.expiry), locked: l.locked,
    };
    if (l.locked) view.releaseHash = await desk.releaseHash(loanId);
    const app = load().applications.find((a) => a.loanId === Number(loanId));
    if (app) view.recipients = app.terms.recipients;
    view.activity = load().loanActivity.filter((x) => x.loanId === Number(loanId)).slice(-50);
    return view;
  }

  async function getLoan(loanId, query) {
    await loanParty(loanId, "view", query);
    return loanView(loanId);
  }

  async function lockLoan(loanId, reason, by) {
    const l = await desk.loans(loanId);
    if (l.locked) return null;
    const tx = await desk.lock(loanId, reason);
    await tx.wait();
    note("locked", { loanId: Number(loanId), reason, by, tx: tx.hash });
    const app = load().applications.find((a) => a.loanId === Number(loanId));
    await tell({ to: "lender", subject: `WalletCard loan #${loanId} LOCKED`, text: `The loan was locked: ${reason}.\nThe money cannot move until you release it in the lender dashboard.` });
    if (app) await tell({ to: "borrower", email: app.email, subject: `WalletCard loan #${loanId} locked`, text: `Your loan was locked: ${reason}. Contact your lender to have it released.` });
    return tx.hash;
  }

  async function spend(loanId, body) {
    const { to, amount } = body || {};
    if (!ethers.isAddress(to || "")) throw new LoanError(400, "bad recipient");
    let amt;
    try {
      amt = ethers.parseUnits(String(amount), 6);
    } catch {
      throw new LoanError(400, "bad amount");
    }
    if (amt <= 0n) throw new LoanError(400, "bad amount");
    const { who, loan } = await loanParty(loanId, "spend", body, `${to.toLowerCase()}:${String(amount)}`);
    if (who !== "borrower") throw new LoanError(403, "only the borrower spends");
    const id = Number(loanId);
    if (loan.locked) {
      note("blocked", { loanId: id, to: to.toLowerCase(), amount: Number(amount), reason: "loan is locked" });
      throw new LoanError(423, "this loan is locked until the lender releases it");
    }
    const now = clock();
    const attempts = load().loanActivity.filter((x) => x.loanId === id && x.attempt).map((x) => ({ at: x.at }));
    const verdict = evaluateSpend({ loan: { cap: Number(fmt(loan.perPaymentCap)), expiry: Number(loan.expiry) }, to, amount: Number(amount), allowed: await desk.allowedTo(id, to), now, attempts });
    note(verdict.decision === "allow" ? "spend" : "blocked", { loanId: id, to: to.toLowerCase(), amount: Number(amount), attempt: true, ...(verdict.reasons.length ? { reason: verdict.reasons.join("; ") } : {}) });
    if (verdict.decision === "block") {
      const lock = verdict.lock ? await lockLoan(id, verdict.reasons.join("; "), "security agent") : null;
      throw new LoanError(403, "blocked by the security agent", { reasons: verdict.reasons, locked: !!lock, lockTx: lock });
    }
    const tx = await desk.spend(id, to, amt);
    await tx.wait();
    note("paid", { loanId: id, to: to.toLowerCase(), amount: Number(amount), tx: tx.hash });
    return { tx: tx.hash, loanId: id, to, amount: String(amount) };
  }

  async function lenderLock(loanId, body) {
    const l = await desk.loans(loanId);
    if (l.borrower === ethers.ZeroAddress) throw new LoanError(404, "no such loan");
    const signer = await lenderAuth("lock", loanId, body);
    if (signer.toLowerCase() !== l.lender.toLowerCase()) throw new LoanError(403, "this is another lender's loan");
    const tx = await lockLoan(loanId, "locked by the lender", "lender");
    return { locked: true, tx };
  }

  /** The lender signed the contract's release hash; the contract itself verifies it. */
  async function lenderRelease(loanId, body) {
    const l = await desk.loans(loanId);
    if (l.borrower === ethers.ZeroAddress) throw new LoanError(404, "no such loan");
    if (!l.locked) throw new LoanError(409, "the loan is not locked");
    const tx = await desk.releaseBySig(loanId, String((body || {}).signature || "")).catch((e) => {
      throw new LoanError(403, "the lender's signature was not accepted: " + (e.reason || e.shortMessage || e.message));
    });
    await tx.wait();
    note("released", { loanId: Number(loanId), tx: tx.hash });
    return { released: true, tx: tx.hash };
  }

  /** Timer: a missed instalment locks the loan and tells the lender. */
  async function tick() {
    const now = clock();
    const out = [];
    for (const app of load().applications.filter((a) => a.status === "active")) {
      const l = await desk.loans(app.loanId);
      if (l.locked) continue;
      const n = app.terms.instalments;
      let owe = 0n;
      for (let i = 1; i <= n; i++) {
        if (now <= app.activatedAt + i * app.terms.intervalDays * DAY + graceSec) break;
        owe = (l.spent * BigInt(i) + BigInt(n) - 1n) / BigInt(n); // what should be repaid by instalment i
      }
      if (owe > l.repaid) {
        await lockLoan(app.loanId, "instalment overdue", "scheduler");
        out.push(app.loanId);
      } else if (l.repaid === l.spent && l.spent > 0n && l.spent === l.principal) {
        mutate((db) => void (db.applications.find((x) => x.id === app.id).status = "closed"));
      }
    }
    return out;
  }

  return { apply, lenderList, myApplications, review, activate, getLoan, spend, lenderLock, lenderRelease, tick, owedOf };
}

module.exports = { createLoans, LoanError, evaluateSpend, applyMessage, lenderMessage, loanMessage, payloadHashOf, sha };
