const { ethers, network } = require("hardhat");

// Mainnet USD₮ from PRD §11.3; on testnet set TOKEN_ADDRESS or a MockUSDT is deployed.
const MAINNET_USDT = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e";

async function main() {
  const [deployer] = await ethers.getSigners();
  let token = process.env.TOKEN_ADDRESS || (network.name === "celo" ? MAINNET_USDT : "");
  if (!token) {
    const mock = await (await ethers.getContractFactory("MockUSDT")).deploy();
    await mock.waitForDeployment();
    token = await mock.getAddress();
    console.log("MockUSDT:", token);
  }
  const service = process.env.SERVICE_ADDRESS || deployer.address;
  const startLimit = ethers.parseUnits(process.env.START_LIMIT || "5", 6);
  const pool = await (await ethers.getContractFactory("CardPool")).deploy(token, startLimit, deployer.address, service);
  await pool.waitForDeployment();
  console.log(`network=${network.name} token=${token} service=${service}`);
  console.log("CARDPOOL_ADDRESS=" + (await pool.getAddress()));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
