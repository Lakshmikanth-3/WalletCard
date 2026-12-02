// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Test double with the same read interface as the real Self Agent ID registry
///         (docs.self.xyz/docs/agent-id/smart-contracts). Behaviour copied on purpose:
///         isVerifiedAgent stays true after the proof expires, so callers must check isProofFresh.
contract MockSelfRegistry {
    uint256 public nextAgentId = 1;
    mapping(bytes32 => uint256) public agentIdOf; // agentKey => agentId
    mapping(uint256 => uint256) public nullifierOf; // agentId => human nullifier
    mapping(uint256 => bool) public expired;
    mapping(uint256 => bool) public deregistered; // the person removed the agent: the expiry date does not change

    /// @dev Test helper: register `agent` as belonging to the human identified by `humanId`.
    function verify(address agent, bytes32 humanId) external {
        bytes32 key = bytes32(uint256(uint160(agent)));
        uint256 id = nextAgentId++;
        agentIdOf[key] = id;
        nullifierOf[id] = uint256(humanId);
    }

    function expire(address agent) external {
        expired[agentIdOf[bytes32(uint256(uint160(agent)))]] = true;
    }

    function deregister(address agent) external {
        deregistered[agentIdOf[bytes32(uint256(uint160(agent)))]] = true;
    }

    function hasHumanProof(uint256 agentId) external view returns (bool) {
        return agentId != 0 && !deregistered[agentId];
    }

    function isVerifiedAgent(bytes32 agentKey) external view returns (bool) {
        return agentIdOf[agentKey] != 0; // true even after expiry, like the real contract
    }

    function getAgentId(bytes32 agentKey) external view returns (uint256) {
        return agentIdOf[agentKey];
    }

    function isProofFresh(uint256 agentId) external view returns (bool) {
        return agentId != 0 && !expired[agentId];
    }

    function getHumanNullifier(uint256 agentId) external view returns (uint256) {
        return nullifierOf[agentId];
    }
}
