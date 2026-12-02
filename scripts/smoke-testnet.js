// Live smoke test on a real network (Celo Sepolia): fund pool, open card, pay merchant, repay.
// Uses DEPLOYER_KEY (backer + cardholder + token minter) and SERVICE_KEY (service role).
const { ethers } = require("hardhat");

const U = (n) => ethers.parseUnits(String(n), 6);

async function main() {
  const [deployer] = await ethers.getSigners();
  const service = new ethers.Wallet(process.env.SERVICE_KEY, ethers.provider);
  const pool = await ethers.getContractAt("CardPool", process.env.CARDPOOL_ADDRESS);
  const usdt = await ethers.getContractAt("MockUSDT", process.env.TOKEN_ADDRESS);
  const merchant = ethers.Wallet.createRandom().address;
  const wait = async (label, p) => {
    const tx = await p;
    const r = await tx.wait();
    console.log(`ok  ${label}  ${tx.hash}`);
    return r;
  };

  console.log("service CELO:", ethers.formatEther(await ethers.provider.getBalance(service.address)));
  await wait("mint 100 mock USDT", usdt.mint(deployer.address, U(100)));
  await wait("approve pool", usdt.approve(await pool.getAddress(), U(100)));
  await wait("backer deposits 60", pool.deposit(U(60)));
  const human = ethers.id("smoke-test-human-" + Date.now());
  await wait("service opens card", pool.connect(service).openCard(human, deployer.address, ethers.ZeroAddress));
  const cardId = await pool.cardOfWallet(deployer.address);
  await wait("service sets limit 50", pool.connect(service).setLimit(cardId, U(50)));
  await wait("service pays merchant 10 (checkout)", pool.connect(service).payFor(cardId, merchant, U(10), ethers.id("smoke")));
  console.log("merchant received:", ethers.formatUnits(await usdt.balanceOf(merchant), 6), "USDT; owed:", ethers.formatUnits((await pool.cards(cardId)).owed, 6));
  await wait("holder repays 10", pool.repay(cardId, U(10)));
  const c = await pool.cards(cardId);
  console.log("final owed:", ethers.formatUnits(c.owed, 6), "| limit:", ethers.formatUnits(c.limit, 6), "| totalRepaid:", ethers.formatUnits(await pool.totalRepaid(cardId), 6));
  console.log("service-only guard: stranger payFor reverts ->", await pool.connect(deployer).payFor.staticCall(cardId, merchant, 1, ethers.ZeroHash).then(() => "NOT PROTECTED", () => "protected"));
}

main().catch((e) => {
  console.error(e.shortMessage || e.message);
  process.exit(1);
});
