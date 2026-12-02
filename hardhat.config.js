require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
require("dotenv").config({ path: process.env.ENV_FILE || ".env" });

const accounts = process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : [];

module.exports = {
  solidity: { version: "0.8.24", settings: { optimizer: { enabled: true, runs: 200 } } },
  networks: {
    celoSepolia: { url: process.env.CELO_SEPOLIA_RPC || "https://forno.celo-sepolia.celo-testnet.org", chainId: 11142220, accounts },
    celo: { url: process.env.CELO_RPC || "https://forno.celo.org", chainId: 42220, accounts },
  },
};
