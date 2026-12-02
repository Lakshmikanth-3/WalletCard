const { ethers } = require("hardhat");

const U = (n) => ethers.parseUnits(String(n), 6);
const HUMAN = ethers.id("human-priya");

// Fresh chain state: 100 USDT pool, Priya holds 100 USDT for repayments.
async function deploy() {
  const [admin, backer, priya, priya2, agent, merchant, stranger] = await ethers.getSigners();
  const usdt = await (await ethers.getContractFactory("MockUSDT")).deploy();
  const pool = await (await ethers.getContractFactory("CardPool")).deploy(usdt, U(5), admin, admin);
  await usdt.mint(backer, U(200));
  await usdt.mint(priya, U(100));
  await usdt.connect(backer).approve(pool, U(200));
  await pool.connect(backer).deposit(U(100));
  const spend = (n) => pool.connect(agent).pay(1, merchant, U(n), ethers.ZeroHash);
  const repay = async (n) => {
    await usdt.connect(priya).approve(pool, U(n));
    return pool.connect(priya).repay(1, U(n));
  };
  return { usdt, pool, admin, backer, priya, priya2, agent, merchant, stranger, spend, repay };
}

module.exports = { U, HUMAN, deploy };
