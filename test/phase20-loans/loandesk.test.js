const { expect } = require("chai");
const { ethers } = require("hardhat");
const time = {
  latest: async () => (await ethers.provider.getBlock("latest")).timestamp,
  increaseTo: async (t) => {
    await ethers.provider.send("evm_setNextBlockTimestamp", [t]);
    await ethers.provider.send("evm_mine", []);
  },
};

const U = (n) => ethers.parseUnits(String(n), 6);
const HUMAN = ethers.id("human-meera");

describe("Phase 20: LoanDesk contract (lender-written rules, lock, release)", () => {
  let usdt, desk, admin, lender, other, borrower, supplier, stranger, service, expiry;

  beforeEach(async () => {
    [admin, lender, other, borrower, supplier, stranger, service] = await ethers.getSigners();
    usdt = await (await ethers.getContractFactory("MockUSDT")).deploy();
    desk = await (await ethers.getContractFactory("LoanDesk")).deploy(usdt, admin, service);
    await desk.grantRole(await desk.LENDER_ROLE(), lender);
    await desk.grantRole(await desk.LENDER_ROLE(), other);
    await usdt.mint(lender, U(1000));
    await usdt.mint(borrower, U(100));
    await usdt.connect(lender).approve(desk, U(1000));
    expiry = (await time.latest()) + 30 * 86400;
  });

  const create = (over = {}) =>
    desk.connect(over.from || lender).createLoan(over.human || HUMAN, borrower, over.amount || U(100), 4, over.cap || U(40), expiry, over.to || [supplier.address]);

  it("only a lender can fund a loan, and the money goes into escrow", async () => {
    await expect(desk.connect(stranger).createLoan(HUMAN, borrower, U(10), 1, U(10), expiry, [supplier.address])).to.be.reverted;
    await create();
    expect(await usdt.balanceOf(desk)).to.equal(U(100));
    expect(await usdt.balanceOf(lender)).to.equal(U(900));
    const l = await desk.loans(1);
    expect(l.lender).to.equal(lender.address);
    expect(l.perPaymentCap).to.equal(U(40));
    expect(await desk.allowedTo(1, supplier.address)).to.equal(true);
  });

  it("rejects nonsense terms and a second open loan for the same person", async () => {
    await expect(create({ amount: U(10), cap: U(20) })).to.be.revertedWithCustomError(desk, "BadAmount");
    await expect(create({ to: [] })).to.be.revertedWithCustomError(desk, "BadAmount");
    await create();
    await expect(create()).to.be.revertedWithCustomError(desk, "HasOpenLoan");
  });

  it("money moves only to approved recipients, within the cap and the principal", async () => {
    await create();
    await expect(desk.connect(borrower).spend(1, stranger.address, U(10))).to.be.revertedWithCustomError(desk, "NotAllowed");
    await expect(desk.connect(borrower).spend(1, supplier.address, U(41))).to.be.revertedWithCustomError(desk, "OverCap");
    await desk.connect(borrower).spend(1, supplier.address, U(40));
    await desk.connect(borrower).spend(1, supplier.address, U(40));
    await expect(desk.connect(borrower).spend(1, supplier.address, U(30))).to.be.revertedWithCustomError(desk, "OverPrincipal");
    expect(await usdt.balanceOf(supplier)).to.equal(U(80));
    expect(await desk.owed(1)).to.equal(U(80));
    await expect(desk.connect(stranger).spend(1, supplier.address, U(1))).to.be.revertedWithCustomError(desk, "NotBorrower");
  });

  it("the lender can add or remove a recipient; nobody else can", async () => {
    await create();
    await expect(desk.connect(borrower).setRecipient(1, stranger.address, true)).to.be.revertedWithCustomError(desk, "NotLender");
    await desk.connect(lender).setRecipient(1, stranger.address, true);
    await desk.connect(borrower).spend(1, stranger.address, U(5));
    await desk.connect(lender).setRecipient(1, stranger.address, false);
    await expect(desk.connect(borrower).spend(1, stranger.address, U(5))).to.be.revertedWithCustomError(desk, "NotAllowed");
  });

  it("an expired loan cannot be spent", async () => {
    await create();
    await time.increaseTo(expiry + 1);
    await expect(desk.connect(borrower).spend(1, supplier.address, U(1))).to.be.revertedWithCustomError(desk, "Expired");
  });

  describe("lock and release", () => {
    beforeEach(async () => {
      await create();
      await desk.connect(borrower).spend(1, supplier.address, U(40));
    });

    it("the service (security agent) can lock, and a locked loan pays nobody", async () => {
      await desk.connect(service).lock(1, "unknown recipient");
      await expect(desk.connect(borrower).spend(1, supplier.address, U(1))).to.be.revertedWithCustomError(desk, "LoanLocked");
      await expect(desk.connect(service).spend(1, supplier.address, U(1))).to.be.revertedWithCustomError(desk, "LoanLocked");
    });

    it("a stranger cannot lock", async () => {
      await expect(desk.connect(stranger).lock(1, "x")).to.be.revertedWithCustomError(desk, "NotLender");
    });

    it("only the lender of THAT loan can release it; not the service, not another lender, not the admin", async () => {
      await desk.connect(service).lock(1, "x");
      for (const who of [service, other, admin, borrower]) {
        await expect(desk.connect(who).release(1)).to.be.revertedWithCustomError(desk, "NotLender");
      }
      await desk.connect(lender).release(1);
      await desk.connect(borrower).spend(1, supplier.address, U(1));
    });

    it("a release signed by the lender works once; others' signatures and replays do not", async () => {
      await desk.connect(service).lock(1, "x");
      const hash = await desk.releaseHash(1);
      const good = await lender.signMessage(ethers.getBytes(hash));
      const bad = await other.signMessage(ethers.getBytes(hash));
      await expect(desk.connect(stranger).releaseBySig(1, bad)).to.be.revertedWithCustomError(desk, "BadSignature");
      await desk.connect(stranger).releaseBySig(1, good); // anyone may deliver it
      await desk.connect(borrower).spend(1, supplier.address, U(1));
      await desk.connect(service).lock(1, "again"); // a new lock is a new epoch
      await expect(desk.connect(stranger).releaseBySig(1, good)).to.be.revertedWithCustomError(desk, "BadSignature");
    });

    it("repayment still works while locked, and goes straight to the lender", async () => {
      await desk.connect(service).lock(1, "x");
      await usdt.connect(borrower).approve(desk, U(40));
      const before = await usdt.balanceOf(lender);
      await desk.connect(borrower).repay(1, U(40));
      expect(await usdt.balanceOf(lender)).to.equal(before + U(40));
      expect(await desk.owed(1)).to.equal(0n);
      await expect(desk.connect(borrower).repay(1, U(1))).to.be.revertedWithCustomError(desk, "BadAmount");
    });

    it("the lender reclaims only the unspent money, and only when locked or expired", async () => {
      await expect(desk.connect(lender).reclaim(1)).to.be.revertedWithCustomError(desk, "StillActive");
      await desk.connect(service).lock(1, "x");
      await expect(desk.connect(other).reclaim(1)).to.be.revertedWithCustomError(desk, "NotLender");
      const before = await usdt.balanceOf(lender);
      await desk.connect(lender).reclaim(1);
      expect(await usdt.balanceOf(lender)).to.equal(before + U(60));
      expect(await desk.unspent(1)).to.equal(0n);
      await usdt.connect(borrower).approve(desk, U(40));
      await desk.connect(borrower).repay(1, U(40));
      await create(); // the first loan is finished, so a new one may open
    });
  });
});
