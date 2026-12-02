// SelfAgentVerifier for our HTTP routes. This is the line judges are asked to link:
// the verifier decides who is served before any payment or card is touched.
const { SelfAgentVerifier } = require("@selfxyz/agent-sdk");

/**
 * network: "testnet" (Celo Sepolia, mock passports) or "mainnet".
 * sybilLimit: how many agents one person may use here (default 1; 0 = unlimited, for testing only).
 * minAge: our credit product is adults only.
 */
function buildSelfVerifier({ network = "testnet", sybilLimit = 1, minAge = 18, perMinute = 30 } = {}) {
  const b = SelfAgentVerifier.create().network(network).sybilLimit(sybilLimit).rateLimit({ perMinute });
  if (minAge) b.requireAge(minAge);
  return b.build();
}

module.exports = { buildSelfVerifier };
