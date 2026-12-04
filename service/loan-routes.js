// HTTP routes for business loans (see loans.js). Mounted only when a LoanDesk is configured.
const { LoanError } = require("./loans");

function mountLoanRoutes(app, loans) {
  const route = (fn) => async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (e) {
      if (e instanceof LoanError) return res.status(e.status).json({ error: e.message, ...e.extra });
      res.status(500).json({ error: e.shortMessage || e.message });
    }
  };
  const id = (v) => (/^[1-9]d*$/.test(String(v)) ? String(v) : (() => { throw new LoanError(400, "bad id"); })());
  const both = (req) => ({ ...req.query, ...req.body });

  // borrower
  app.post("/loans/applications", route((req) => loans.apply(req.body)));
  app.get("/loans/applications/mine", route((req) => loans.myApplications(req.query.wallet, req.query)));
  app.get("/loans/:loanId", route((req) => loans.getLoan(id(req.params.loanId), req.query)));
  app.post("/loans/:loanId/spend", route((req) => loans.spend(id(req.params.loanId), req.body)));

  // lender
  app.get("/lender/applications", route((req) => loans.lenderList(req.query)));
  app.post("/lender/applications/:id/review", route((req) => loans.review(id(req.params.id), req.body)));
  app.post("/lender/applications/:id/activate", route((req) => loans.activate(id(req.params.id), req.body)));
  app.post("/lender/loans/:loanId/lock", route((req) => loans.lenderLock(id(req.params.loanId), both(req))));
  app.post("/lender/loans/:loanId/release", route((req) => loans.lenderRelease(id(req.params.loanId), req.body)));
}

module.exports = { mountLoanRoutes };
