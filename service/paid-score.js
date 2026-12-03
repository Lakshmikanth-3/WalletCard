// The paid, Self-gated credit-score endpoint (Self Agent ID track + x402 requirement).
//
//   GET /score?wallet=0x...     price: 0.01 USDC through Celo's x402 facilitator
//   GET /card/:wallet/status    price: 0.01 USDC, same layers (merchants' agents check a card)
//
// Order of the layers (this order is the product):
//   1. wallet parameter is validated          -> a bad request never costs the agent money
//   2. SelfAgentVerifier.auth()               -> an unverified agent gets 401/403 and is NEVER asked to pay
//   3. x402 payment middleware                -> verified agents get a 402 challenge, then pay
//   4. handler                                -> score and limit
const { ethers } = require("ethers");
const { paymentMiddleware, x402ResourceServer } = require("@x402/express");
const { HTTPFacilitatorClient } = require("@x402/core/server");
const { ExactEvmScheme } = require("@x402/evm/exact/server");

// Verified at https://x402.celo.org/skill.md. On Celo Sepolia only USDC is available.
const X402 = {
  testnet: {
    network: "eip155:11142220",
    facilitator: "https://api.x402.sepolia.celo.org",
    asset: "0x01C5C0122039549AD1493B8220cABEdD739BC44E",
    name: "USDC",
    version: "2",
  },
  mainnet: {
    network: "eip155:42220",
    facilitator: "https://api.x402.celo.org",
    asset: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C",
    name: "USDC",
    version: "2",
  },
};

/** Facilitator client that sends the dashboard API key (https://x402.celo.org) on every call. */
function makeFacilitator({ network = "testnet", apiKey }) {
  if (!apiKey) throw new Error("X402_API_KEY is required (create it at https://x402.celo.org)");
  const headers = { "X-API-Key": apiKey };
  return new HTTPFacilitatorClient({
    url: X402[network].facilitator,
    createAuthHeaders: async () => ({ verify: headers, settle: headers, supported: headers }),
  });
}

// The human's nullifier never leaves the service in clear: logs carry only its hash.
const humanHash = (nullifier) => ethers.keccak256(ethers.toBeHex(BigInt(nullifier ?? 0), 32));

/**
 * @param verifier   a SelfAgentVerifier (or anything with auth())
 * @param facilitator an x402 FacilitatorClient (makeFacilitator(), or a fake in tests)
 * @param underwrite ({ wallets, poolAvailable }) -> { score, limit, topFactors }
 */
function mountPaidScore({ app, cardStatus = null, statusAmount = "10000", verifier, facilitator, network = "testnet", payTo, amount = "10000", underwrite, store, poolAvailable = () => 0, clock = () => Math.floor(Date.now() / 1000) }) {
  if (!ethers.isAddress(payTo || "")) throw new Error("payTo must be the seller wallet address");
  const cfg = X402[network];
  if (!cfg) throw new Error("network must be testnet or mainnet");

  const resourceServer = new x402ResourceServer(facilitator).register("eip155:*", new ExactEvmScheme());

  // An explicit asset object, never a "$0.01" string: on Celo that silently resolves to USDC.
  const priced = (value, description) => ({
    accepts: [{ scheme: "exact", network: cfg.network, payTo, price: { amount: value, asset: cfg.asset, extra: { name: cfg.name, version: cfg.version } } }],
    description,
  });
  const routes = { "GET /score": priced(amount, "WalletCard credit score and limit for a wallet") };
  if (cardStatus) routes["GET /card/:wallet/status"] = priced(statusAmount, "Is this wallet's WalletCard active, and what is its limit");
  const guarded = cardStatus ? ["/score", "/card/:wallet/status"] : ["/score"];

  // 1. validate before anything is charged
  app.use("/score", (req, res, next) => {
    if (!ethers.isAddress(String(req.query.wallet || ""))) return res.status(400).json({ error: "wallet must be an address" });
    next();
  });
  if (cardStatus) {
    // A wallet with no card is answered here, so the agent is not charged for nothing.
    app.use("/card/:wallet/status", async (req, res, next) => {
      if (!ethers.isAddress(req.params.wallet)) return res.status(400).json({ error: "bad wallet" });
      try {
        req.card = await cardStatus(req.params.wallet);
      } catch (e) {
        return res.status(500).json({ error: e.shortMessage || e.message });
      }
      if (!req.card) return res.status(404).json({ error: "no card" });
      res.locals.card = req.card;
      next();
    });
  }
  // 2. Self Agent ID first: unverified agents are turned away before a payment is requested
  for (const path of guarded) app.use(path, verifier.auth());
  // 3. then x402 (routes FIRST, then the server)
  app.use(paymentMiddleware(routes, resourceServer));

  // 4. the paid result
  app.get("/score", async (req, res) => {
    try {
      const wallet = String(req.query.wallet);
      const agent = req.agent || {};
      const r = await underwrite({ wallets: [wallet], poolAvailable: await poolAvailable() });
      if (store) {
        // Dispute kit: who (as a hash) asked for which score, and when.
        const db = store.load();
        db.disputeLog = db.disputeLog || [];
        db.disputeLog.push({ kind: "score", at: clock(), agentId: String(agent.agentId ?? ""), humanHash: humanHash(agent.nullifier), wallet: wallet.toLowerCase(), score: r.score });
        store.save(db);
      }
      res.json({ wallet, score: r.score, limit: r.limit, topFactors: r.topFactors, agentId: String(agent.agentId ?? ""), proofExpiresAt: agent.proofExpiresAt ?? null });
    } catch (e) {
      res.status(500).json({ error: e.shortMessage || e.message });
    }
  });

  if (cardStatus) {
    app.get("/card/:wallet/status", (req, res) => {
      try {
        const agent = req.agent || {};
        const card = res.locals.card;
        if (store) {
          const db = store.load();
          db.disputeLog = db.disputeLog || [];
          db.disputeLog.push({ kind: "status", at: clock(), agentId: String(agent.agentId ?? ""), humanHash: humanHash(agent.nullifier), wallet: req.params.wallet.toLowerCase() });
          store.save(db);
        }
        res.json({ ...card, agentId: String(agent.agentId ?? "") });
      } catch (e) {
        res.status(500).json({ error: e.shortMessage || e.message });
      }
    });
  }

  return { routes, config: cfg };
}

module.exports = { mountPaidScore, makeFacilitator, humanHash, X402 };
