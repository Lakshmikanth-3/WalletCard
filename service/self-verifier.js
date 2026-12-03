// SelfAgentVerifier for our HTTP routes. This is the line judges are asked to link:
// the verifier decides who is served before any payment or card is touched.
// Prefer the pre-packaged copy made by scripts/bundle-self.js (needed on Vercel).
const fs = require("fs");
const path = require("path");
const vendored = path.join(__dirname, "vendor", "self-agent-sdk.cjs");
const { SelfAgentVerifier } = fs.existsSync(vendored) ? require(vendored) : require("@selfxyz/agent-sdk");

/**
 * network: "testnet" (Celo Sepolia, mock passports) or "mainnet".
 * sybilLimit: how many agents one person may use here (default 1; 0 = unlimited, for testing only).
 * minAge: our credit product is adults only.
 */
// DO NOT add .requireOFAC() here. It only reads ofac[0] (the passport-number check), which is always
// false for Aadhaar and other non-passport documents, so every Aadhaar holder would be refused
// (Self Discord, ticket #307). If sanctions screening is ever needed, use .includeCredentials() and
// check credentials.ofac[1] or [2] ourselves.
function buildSelfVerifier({ network = "testnet", sybilLimit = 1, minAge = 18, perMinute = 30 } = {}) {
  const b = SelfAgentVerifier.create().network(network).sybilLimit(sybilLimit).rateLimit({ perMinute });
  if (minAge) b.requireAge(minAge);
  return b.build();
}

module.exports = { buildSelfVerifier };
