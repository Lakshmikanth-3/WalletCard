// Self Agent ID check. Returns { verified, humanId } for an agent/wallet address.
//
// OPEN QUESTION (PRD §16 Q3): confirm the real registry functions on Celoscan. The ABI below
// is our ASSUMED interface (mirrored by contracts/test/MockSelfRegistry.sol for tests).
const { ethers } = require("ethers");

const REGISTRY_ABI = [
  "function isVerifiedAgent(address agent) view returns (bool)",
  "function getHumanId(address agent) view returns (bytes32)",
];

function makeSelfChecker({ mode = "registry", registry, runner }) {
  if (mode === "dev") {
    return async (address) => ({ verified: true, humanId: ethers.id("dev:" + address.toLowerCase()) });
  }
  const reg = new ethers.Contract(registry, REGISTRY_ABI, runner);
  return async (address) => {
    if (!(await reg.isVerifiedAgent(address))) return { verified: false };
    // No address-based fallback: it would silently break one-person-one-card.
    return { verified: true, humanId: await reg.getHumanId(address) };
  };
}

module.exports = { makeSelfChecker, REGISTRY_ABI };
