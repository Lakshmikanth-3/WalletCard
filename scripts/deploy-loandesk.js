// Deploy LoanDesk on the network given by --network (testnet by default use celoSepolia).
// The deployer becomes admin and gets the LENDER role (the demo lender). The service wallet is the security agent.
const { ethers, network } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  const token = process.env.TOKEN_ADDRESS;
  if (!token) throw new Error("TOKEN_ADDRESS is required");
  const service = process.env.SERVICE_ADDRESS || (process.env.SERVICE_KEY ? new ethers.Wallet(process.env.SERVICE_KEY).address : deployer.address);
  const desk = await (await ethers.getContractFactory("LoanDesk")).deploy(token, deployer.address, service);
  await desk.waitForDeployment();
  const addr = await desk.getAddress();
  for (let i = 0; i < 20 && (await ethers.provider.getCode(addr)) === "0x"; i++) await new Promise((r) => setTimeout(r, 2000)); // a lagging node may not show the contract yet
  if (process.env.DEMO_LENDER !== "0") await (await desk.grantRole(ethers.id("LENDER_ROLE"), deployer.address)).wait();
  console.log(`network=${network.name} token=${token} service=${service} lender=${deployer.address}`);
  console.log("LOANDESK_ADDRESS=" + addr);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
