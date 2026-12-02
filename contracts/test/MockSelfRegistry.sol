// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Test double for the assumed Self Agent ID registry interface.
contract MockSelfRegistry {
    mapping(address => bytes32) public humanOf;

    function verify(address agent, bytes32 humanId) external {
        humanOf[agent] = humanId;
    }

    function isVerifiedAgent(address agent) external view returns (bool) {
        return humanOf[agent] != bytes32(0);
    }

    function getHumanId(address agent) external view returns (bytes32) {
        return humanOf[agent];
    }
}
