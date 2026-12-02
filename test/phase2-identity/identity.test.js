const { expect } = require("chai");
const { ethers } = require("hardhat");
const { makeSelfChecker } = require("../../service/self");
const { deploy, U } = require("../helpers");

describe("Phase 2: identity (Self check, mock registry)", () => {
  let ctx, registry, check;
  const H = ethers.id("passport-priya");

  beforeEach(async () => {
    ctx = await deploy();
    registry = await (await ethers.getContractFactory("MockSelfRegistry")).deploy();
    check = makeSelfChecker({ registry: await registry.getAddress(), runner: ethers.provider });
  });

  it("refuses an unverified wallet", async () => {
    expect(await check(ctx.stranger.address)).to.deep.equal({ verified: false });
  });

  it("returns the human id (the Self nullifier) for a verified wallet", async () => {
    await registry.verify(ctx.priya.address, H);
    const r = await check(ctx.priya.address);
    expect(r).to.include({ verified: true, humanId: H });
    expect(r.agentId).to.equal(1n);
  });

  it("an expired proof is refused, even though the registry still says 'verified'", async () => {
    await registry.verify(ctx.priya.address, H);
    await registry.expire(ctx.priya.address);
    expect(await registry.isVerifiedAgent(ethers.zeroPadValue(ctx.priya.address, 32))).to.equal(true); // the trap the docs warn about
    expect(await check(ctx.priya.address)).to.deep.equal({ verified: false, reason: "PROOF_EXPIRED" });
  });

  it("a deregistered agent is refused even though its expiry date is still in the future", async () => {
    await registry.verify(ctx.priya.address, H);
    await registry.deregister(ctx.priya.address);
    expect(await registry.isProofFresh(1)).to.equal(true); // the date alone would let it through
    expect(await check(ctx.priya.address)).to.deep.equal({ verified: false, reason: "NO_HUMAN_PROOF" });
  });

  it("an agent key that was never registered has agent id 0 and is refused", async () => {
    expect(await check(ctx.agent.address)).to.deep.equal({ verified: false });
  });

  it("two wallets of one human share one card and one debt", async () => {
    for (const w of [ctx.priya, ctx.priya2]) await registry.verify(w.address, H);
    await ctx.pool.openCard((await check(ctx.priya.address)).humanId, ctx.priya, ctx.agent);
    await ctx.spend(4);
    await ctx.pool.openCard((await check(ctx.priya2.address)).humanId, ctx.priya2, ethers.ZeroAddress);
    expect(await ctx.pool.cardCount()).to.equal(1);
    expect((await ctx.pool.cards(await ctx.pool.cardOfWallet(ctx.priya2))).owed).to.equal(U(4));
  });

  it("two different humans get two cards", async () => {
    await ctx.pool.openCard(H, ctx.priya, ethers.ZeroAddress);
    await ctx.pool.openCard(ethers.id("passport-arun"), ctx.stranger, ethers.ZeroAddress);
    expect(await ctx.pool.cardCount()).to.equal(2);
  });

  it("fails closed when the registry cannot be read", async () => {
    const broken = makeSelfChecker({ registry: await ctx.usdt.getAddress(), runner: ethers.provider });
    let failed = false;
    await broken(ctx.priya.address).catch(() => (failed = true));
    expect(failed).to.equal(true);
  });
});
