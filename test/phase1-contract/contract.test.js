const { expect } = require("chai");
const { ethers } = require("hardhat");

const U = (n) => ethers.parseUnits(String(n), 6);
const H1 = ethers.id("human-priya");

describe("Phase 1: CardPool contract", () => {
  let usdt, pool, admin, service, backer, priya, priya2, agent, merchant, stranger;

  beforeEach(async () => {
    [admin, service, backer, priya, priya2, agent, merchant, stranger] = await ethers.getSigners();
    usdt = await (await ethers.getContractFactory("MockUSDT")).deploy();
    pool = await (await ethers.getContractFactory("CardPool")).deploy(usdt, U(5), admin, service);
    await usdt.mint(backer, U(50));
    await usdt.mint(priya, U(20));
    await usdt.connect(backer).approve(pool, U(50));
    await pool.connect(backer).deposit(U(30));
  });

  const open = () => pool.connect(service).openCard(H1, priya, agent);

  it("only service can open cards", async () => {
    await expect(pool.connect(stranger).openCard(H1, priya, agent)).to.be.reverted;
    await expect(open()).to.emit(pool, "CardOpened").withArgs(1, H1, priya.address, U(5));
  });

  it("second wallet of same human gets the same card (revoke is not escape)", async () => {
    await open();
    await pool.connect(agent).pay(1, merchant, U(4), ethers.ZeroHash);
    await pool.connect(service).openCard(H1, priya2, ethers.ZeroAddress);
    expect(await pool.cardCount()).to.equal(1);
    expect(await pool.cardOfWallet(priya2)).to.equal(1);
    const c = await pool.cards(1);
    expect(c.owed).to.equal(U(4));
  });

  it("agent pays merchant from pool, within limit", async () => {
    await open();
    await expect(pool.connect(agent).pay(1, merchant, U(4), ethers.ZeroHash)).to.emit(pool, "Paid");
    expect(await usdt.balanceOf(merchant)).to.equal(U(4));
    await expect(pool.connect(agent).pay(1, merchant, U(2), ethers.ZeroHash)).to.be.revertedWithCustomError(pool, "OverLimit");
  });

  it("strangers cannot spend a card", async () => {
    await open();
    await expect(pool.connect(stranger).pay(1, stranger, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(pool, "NotSpender");
  });

  it("repay reduces owed; cannot overpay", async () => {
    await open();
    await pool.connect(agent).pay(1, merchant, U(4), ethers.ZeroHash);
    await usdt.connect(priya).approve(pool, U(10));
    await expect(pool.connect(priya).repay(1, U(2))).to.emit(pool, "Repaid").withArgs(1, priya.address, U(2), U(2));
    await expect(pool.connect(priya).repay(1, U(3))).to.be.revertedWithCustomError(pool, "BadAmount");
    expect(await pool.totalOwed()).to.equal(U(2));
  });

  it("frozen card cannot spend; limit can grow", async () => {
    await open();
    await pool.connect(service).freeze(1, "revoked");
    await expect(pool.connect(agent).pay(1, merchant, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(pool, "CardFrozen");
    await pool.connect(service).unfreeze(1);
    await expect(pool.connect(service).setLimit(1, U(15))).to.emit(pool, "LimitChanged").withArgs(1, U(5), U(15));
    expect(await pool.available(1)).to.equal(U(15));
  });

  it("backer can only withdraw idle funds", async () => {
    await open();
    await pool.connect(agent).pay(1, merchant, U(5), ethers.ZeroHash);
    await expect(pool.connect(backer).withdraw(U(26))).to.be.revertedWithCustomError(pool, "NotEnoughIdle");
    await pool.connect(backer).withdraw(U(25));
    expect(await usdt.balanceOf(backer)).to.equal(U(45));
  });

  it("holder can revoke an agent", async () => {
    await open();
    await pool.connect(priya).setSpender(agent, false);
    await expect(pool.connect(agent).pay(1, merchant, U(1), ethers.ZeroHash)).to.be.revertedWithCustomError(pool, "NotSpender");
  });
});
