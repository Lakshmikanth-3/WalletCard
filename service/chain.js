const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const NET = process.env.NETWORK || "celoSepolia";
const RPC = NET === "celo" ? process.env.CELO_RPC || "https://forno.celo.org" : process.env.CELO_SEPOLIA_RPC || "https://forno.celo-sepolia.celo-testnet.org";

const provider = new ethers.JsonRpcProvider(RPC);
const service = process.env.SERVICE_KEY ? new ethers.Wallet(process.env.SERVICE_KEY, provider) : null;

function abi(name) {
  const p = path.join(__dirname, "..", "artifacts", "contracts", `${name}.sol`, `${name}.json`);
  return JSON.parse(fs.readFileSync(p, "utf8")).abi;
}

const pool = process.env.CARDPOOL_ADDRESS ? new ethers.Contract(process.env.CARDPOOL_ADDRESS, abi("CardPool"), service || provider) : null;

const U = (n) => ethers.parseUnits(String(n), 6);
const fmt = (v) => ethers.formatUnits(v, 6);

module.exports = { ethers, provider, service, pool, U, fmt, NET };
