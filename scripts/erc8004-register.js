// Register the agent wallet in the ERC-8004 identity registry, tagged with the ERC-8021 attribution suffix.
//   ENV_FILE=.env.mainnet node scripts/erc8004-register.js          # estimate only, sends nothing
//   ENV_FILE=.env.mainnet node scripts/erc8004-register.js --send   # send the registration
// Uses DEPLOYER_KEY, CELO_RPC (or RPC_URL) and ATTRIBUTION_DATA_SUFFIX from the env file.
require("dotenv").config({ path: process.env.ENV_FILE || ".env", quiet: true });
const { ethers } = require("ethers");

const REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"; // same address on Celo mainnet and Sepolia
const ABI = [
  "function register(string agentURI) returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
];
const send = process.argv.includes("--send");

(async () => {
  const rpc = process.env.CELO_RPC || process.env.RPC_URL || "https://forno.celo.org";
  const provider = new ethers.JsonRpcProvider(rpc);
  const { chainId } = await provider.getNetwork();
  const wallet = new ethers.Wallet(process.env.DEPLOYER_KEY, provider);
  const suffix = process.env.ATTRIBUTION_DATA_SUFFIX || "";
  if (!/^0x([0-9a-fA-F]{2})+$/.test(suffix)) throw new Error("ATTRIBUTION_DATA_SUFFIX is missing: refusing to send an untagged transaction");
  if ((await provider.getCode(REGISTRY)) === "0x") throw new Error("no ERC-8004 registry at " + REGISTRY + " on chain " + chainId);

  // A short URI: the registry stores it on-chain, and every 32 bytes costs gas (a full JSON data: URI was ~3x the cost).
  const uri = process.env.AGENT_URI || "https://walletcard-xi.vercel.app";

  const reg = new ethers.Contract(REGISTRY, ABI, wallet);
  const owned = await reg.balanceOf(wallet.address);
  const data = reg.interface.encodeFunctionData("register", [uri]) + suffix.slice(2);
  const tx = { to: REGISTRY, data };
  const gas = await provider.estimateGas({ ...tx, from: wallet.address });
  // Pay the current price plus a small margin, not ethers' default cap of twice the base fee.
  const price = (BigInt(await provider.send("eth_gasPrice", [])) * 12n) / 10n;
  const balance = await provider.getBalance(wallet.address);
  console.log("chain", chainId.toString(), "wallet", wallet.address);
  console.log("agents already owned by this wallet:", owned.toString());
  console.log("balance:", ethers.formatEther(balance), "CELO");
  console.log("gas estimate:", gas.toString(), "at", ethers.formatUnits(price, "gwei"), "gwei max");
  console.log("max cost:", ethers.formatEther(gas * price), "CELO");
  if (!send) return console.log("estimate only. Add --send to register.");

  const sent = await wallet.sendTransaction({ ...tx, gasLimit: (gas * 12n) / 10n, maxFeePerGas: price, maxPriorityFeePerGas: ethers.parseUnits("2.5", "gwei") });
  console.log("sent", sent.hash);
  const rc = await sent.wait();
  const log = rc.logs.map((l) => { try { return reg.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Transfer");
  console.log("status", rc.status === 1 ? "success" : "failed", "gas used", rc.gasUsed.toString(), "cost", ethers.formatEther(rc.gasUsed * rc.gasPrice), "CELO");
  if (log) console.log("ERC-8004 agentId:", log.args.tokenId.toString());
  console.log("tagged:", rc.status === 1 && sent.data.endsWith(suffix.slice(2).toLowerCase()));
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
