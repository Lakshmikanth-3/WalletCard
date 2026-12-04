const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: process.env.ENV_FILE || ".env" });
const { makeWallet } = require("./tagged-wallet");

const NET = process.env.NETWORK || "celoSepolia";
const RPC = NET === "celo" ? process.env.CELO_RPC || "https://forno.celo.org" : process.env.CELO_SEPOLIA_RPC || "https://forno.celo-sepolia.celo-testnet.org";

const provider = new ethers.JsonRpcProvider(RPC);
// Every service transaction is tagged for hackathon attribution (mandatory on mainnet).
const service = process.env.SERVICE_KEY
  ? makeWallet({ key: process.env.SERVICE_KEY, provider, network: NET, suffix: process.env.ATTRIBUTION_DATA_SUFFIX })
  : null;

function abi(name) {
  const p = path.join(__dirname, "..", "artifacts", "contracts", `${name}.sol`, `${name}.json`);
  return JSON.parse(fs.readFileSync(p, "utf8")).abi;
}

const pool = process.env.CARDPOOL_ADDRESS ? new ethers.Contract(process.env.CARDPOOL_ADDRESS, abi("CardPool"), service || provider) : null;

const loanDesk = process.env.LOANDESK_ADDRESS ? new ethers.Contract(process.env.LOANDESK_ADDRESS, abi("LoanDesk"), service || provider) : null;

const U = (n) => ethers.parseUnits(String(n), 6);
const fmt = (v) => ethers.formatUnits(v, 6);

module.exports = { ethers, provider, service, pool, loanDesk, U, fmt, NET };
