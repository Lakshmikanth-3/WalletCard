// Full card cycle on the in-process Hardhat chain:
// verify -> open -> agent pays merchant -> plan -> session repays -> limit up -> revoke -> freeze.
const { ethers } = require("hardhat");
const { limitFor } = require("../service/score");
const U = (n) => ethers.parseUnits(String(n), 6);
const f = (v) => ethers.formatUnits(v, 6);

async function main() {
  const [admin, backer, priya, agent, session, merchant, priya2] = await ethers.getSigners();
  const usdt = await (await ethers.getContractFactory("MockUSDT")).deploy();
  const pool = await (await ethers.getContractFactory("CardPool")).deploy(usdt, U(5), admin, admin);
  await usdt.mint(backer, U(50));
  await usdt.mint(session, U(10)); // user's Altana wallet holds their own USD₮
  await usdt.connect(backer).approve(pool, U(30));
  await pool.connect(backer).deposit(U(30));
  const human = ethers.id("human:priya");

  await pool.openCard(human, priya, agent);
  console.log("card opened, limit", f((await pool.cards(1)).limit));

  await pool.connect(agent).pay(1, merchant, U(4), ethers.id("x402:ai-service"));
  console.log("agent paid merchant 4, owed", f((await pool.cards(1)).owed));

  for (const n of [1, 2]) {
    await usdt.connect(session).approve(pool, U(2));
    await pool.connect(session).repay(1, U(2));
    await pool.recordOnTime(1);
    const c = await pool.cards(1);
    const newLimit = U(limitFor(Number(c.onTimeRepayments)));
    if (newLimit > c.limit) await pool.setLimit(1, newLimit);
    console.log(`instalment ${n} repaid, owed ${f((await pool.cards(1)).owed)}, limit ${f((await pool.cards(1)).limit)}`);
  }

  await pool.openCard(human, priya2, ethers.ZeroAddress);
  console.log("second wallet -> card", (await pool.cardOfWallet(priya2)).toString(), "(same card)");

  await pool.freeze(1, "session revoked");
  try { await pool.connect(agent).pay(1, merchant, U(1), ethers.ZeroHash); } catch { console.log("frozen card: payment refused ✓"); }
}
main().catch((e) => { console.error(e); process.exit(1); });
