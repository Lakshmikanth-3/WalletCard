// Attribution (hackathon rule): on Celo mainnet every transaction must carry the entry's ERC-8021
// tag in its calldata, or it is never credited. Solidity ignores extra trailing calldata, so
// appending the suffix leaves every contract call working. Tagging here, in the one place the
// wallet is built, means no call site can forget it.
const { ethers } = require("ethers");

function normaliseSuffix(suffix) {
  if (!/^0x([0-9a-fA-F]{2})+$/.test(suffix || "")) throw new Error("ATTRIBUTION_DATA_SUFFIX must be 0x-prefixed hex bytes");
  return suffix.toLowerCase();
}

class TaggedWallet extends ethers.Wallet {
  constructor(key, provider, suffix) {
    super(key, provider);
    this.suffix = normaliseSuffix(suffix);
  }
  async sendTransaction(tx) {
    const data = typeof tx.data === "string" && tx.data.length ? tx.data : "0x";
    const tagged = data.toLowerCase().endsWith(this.suffix.slice(2)) && data.length >= this.suffix.length ? data : data + this.suffix.slice(2);
    // Tag first, then let ethers estimate gas: the estimate must include the extra calldata.
    return super.sendTransaction({ ...tx, data: tagged });
  }
}

/** Build a wallet; on mainnet a missing suffix is a hard error (never send an untagged tx). */
function makeWallet({ key, provider, network, suffix }) {
  if (suffix) return new TaggedWallet(key, provider, suffix);
  if (network === "celo") throw new Error("Mainnet needs ATTRIBUTION_DATA_SUFFIX (get it with: loops project get). Refusing to send untagged transactions.");
  return new ethers.Wallet(key, provider);
}

module.exports = { TaggedWallet, makeWallet, normaliseSuffix };
