const { expect } = require("chai");
const { ethers } = require("hardhat");
const { TaggedWallet, makeWallet, normaliseSuffix } = require("../../service/tagged-wallet");
const { U } = require("../helpers");

const SUFFIX = "0x63656c6f5f3161326233633464" + "80218021802180218021802180218021"; // any bytes: tag + marker
const KEY = ethers.Wallet.createRandom().privateKey;

describe("Phase 12: attribution tag on every transaction", () => {
  let wallet, usdt, pool;
  beforeEach(async () => {
    const [admin] = await ethers.getSigners();
    wallet = new TaggedWallet(KEY, ethers.provider, SUFFIX);
    await admin.sendTransaction({ to: wallet.address, value: ethers.parseEther("1") });
    usdt = await (await ethers.getContractFactory("MockUSDT")).deploy();
    pool = await (await ethers.getContractFactory("CardPool")).deploy(usdt, U(5), admin, wallet.address);
  });

  it("a contract call carries the tag at the end of its calldata and still works", async () => {
    const tx = await pool.connect(wallet).openCard(ethers.id("human"), wallet.address, ethers.ZeroAddress);
    await tx.wait();
    const onchain = await ethers.provider.getTransaction(tx.hash);
    expect(onchain.data.toLowerCase().endsWith(SUFFIX.slice(2).toLowerCase())).to.equal(true);
    expect(await pool.cardOfWallet(wallet.address)).to.equal(1n); // the call itself was not disturbed
  });

  it("a plain transfer is tagged too (data becomes just the suffix)", async () => {
    const tx = await wallet.sendTransaction({ to: ethers.Wallet.createRandom().address, value: 1n });
    await tx.wait();
    expect((await ethers.provider.getTransaction(tx.hash)).data).to.equal(SUFFIX.toLowerCase());
  });

  it("does not tag twice if the data already ends with the suffix", async () => {
    const data = "0x1234" + SUFFIX.slice(2);
    const tx = await wallet.sendTransaction({ to: ethers.Wallet.createRandom().address, data });
    expect((await ethers.provider.getTransaction(tx.hash)).data).to.equal(data.toLowerCase());
  });

  it("every state-changing call the service makes is tagged", async () => {
    const calls = [
      (p) => p.openCard(ethers.id("h"), wallet.address, ethers.ZeroAddress),
      (p) => p.setLimit(1, U(20)),
      (p) => p.freeze(1, "test"),
      (p) => p.unfreeze(1),
      (p) => p.reissue(1),
      (p) => p.recordOnTime(1),
    ];
    for (const call of calls) {
      const tx = await call(pool.connect(wallet));
      await tx.wait();
      expect((await ethers.provider.getTransaction(tx.hash)).data.toLowerCase().endsWith(SUFFIX.slice(2).toLowerCase())).to.equal(true);
    }
  });

  it("rejects a malformed suffix", () => {
    for (const bad of ["", "abc", "0x", "0xzz", "0x123"]) expect(() => normaliseSuffix(bad), bad).to.throw("ATTRIBUTION_DATA_SUFFIX");
  });

  it("mainnet without a suffix refuses to build a wallet; testnet allows a plain one", () => {
    expect(() => makeWallet({ key: KEY, provider: ethers.provider, network: "celo" })).to.throw("untagged");
    expect(makeWallet({ key: KEY, provider: ethers.provider, network: "celoSepolia" })).to.be.instanceOf(ethers.Wallet);
    expect(makeWallet({ key: KEY, provider: ethers.provider, network: "celo", suffix: SUFFIX })).to.be.instanceOf(TaggedWallet);
  });
});
