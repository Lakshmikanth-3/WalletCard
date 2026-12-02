// Self Agent ID check. Returns { verified, humanId, agentId } for an agent/wallet address.
//
// Interface verified against https://docs.self.xyz/docs/agent-id/smart-contracts/ (2 Dec 2026):
//   isVerifiedAgent(bytes32 agentKey) -> bool        agentKey = bytes32(uint256(uint160(address)))
//   getAgentId(bytes32 agentKey)      -> uint256     0 when not registered
//   isProofFresh(uint256 agentId)     -> bool        isVerifiedAgent stays true AFTER expiry, so check this too
//   getHumanNullifier(uint256 agentId)-> uint256     one per human: our one-person-one-card key
const { ethers } = require("ethers");

const REGISTRY_ABI = [
  "function isVerifiedAgent(bytes32 agentKey) view returns (bool)",
  "function getAgentId(bytes32 agentKey) view returns (uint256)",
  "function hasHumanProof(uint256 agentId) view returns (bool)",
  "function isProofFresh(uint256 agentId) view returns (bool)",
  "function getHumanNullifier(uint256 agentId) view returns (uint256)",
];

const agentKeyOf = (address) => ethers.zeroPadValue(address, 32);

function makeSelfChecker({ mode = "registry", registry, runner }) {
  if (mode === "dev") {
    return async (address) => ({ verified: true, humanId: ethers.id("dev:" + address.toLowerCase()) });
  }
  const reg = new ethers.Contract(registry, REGISTRY_ABI, runner);
  return async (address) => {
    const key = agentKeyOf(address);
    if (!(await reg.isVerifiedAgent(key))) return { verified: false };
    const agentId = await reg.getAgentId(key);
    if (agentId === 0n) return { verified: false };
    // verified = hasHumanProof && isProofFresh. A person who deregisters the agent keeps a fresh expiry date,
    // so the date alone would miss a revocation (Self team, ticket #307).
    if (!(await reg.hasHumanProof(agentId))) return { verified: false, reason: "NO_HUMAN_PROOF" };
    if (!(await reg.isProofFresh(agentId))) return { verified: false, reason: "PROOF_EXPIRED" };
    // The nullifier is the same for every agent key of one person, so it is the card's human id.
    const nullifier = await reg.getHumanNullifier(agentId);
    return { verified: true, agentId, humanId: ethers.zeroPadValue(ethers.toBeHex(nullifier), 32) };
  };
}

module.exports = { makeSelfChecker, REGISTRY_ABI, agentKeyOf };
