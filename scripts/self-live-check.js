// LIVE check of our Self identity code against the REAL Celo Sepolia registry, and give the verified
// agent a little test USDC so it can pay for its own score.
require("dns").setDefaultResultOrder("ipv4first");
require("dotenv").config();
const { ethers } = require("ethers");
const { makeSelfChecker } = require("../service/self");

const REGISTRY = "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379"; // Self Agent ID, Celo Sepolia
const provider = new ethers.JsonRpcProvider("https://forno.celo-sepolia.celo-testnet.org", 11142220, { staticNetwork: true });

(async () => {
  const agent = new ethers.Wallet(process.env.SELF_AGENT_KEY);
  console.log("agent address:", agent.address, "| agentId:", process.env.SELF_AGENT_ID);

  try {
    const r = await fetch(`https://agent-api.self.xyz/api/agent/info/11142220/${process.env.SELF_AGENT_ID}`);
    const j = await r.json();
    console.log("Self API:", r.status, JSON.stringify(j).slice(0, 300));
  } catch (e) {
    console.log("Self API unreachable:", e.message);
  }

  const check = makeSelfChecker({ registry: REGISTRY, runner: provider });
  const mine = await check(agent.address);
  console.log("our checker, registered agent  ->", mine.verified ? `VERIFIED (agentId ${mine.agentId}, humanId ${mine.humanId.slice(0, 14)}...)` : `refused ${mine.reason || ""}`);
  const stranger = await check(ethers.Wallet.createRandom().address);
  console.log("our checker, unregistered key  ->", stranger.verified ? "VERIFIED (WRONG)" : "refused");

  const abi = ["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"];
  const usdc = new ethers.Contract("0x01C5C0122039549AD1493B8220cABEdD739BC44E", abi, new ethers.Wallet(process.env.ALTANA_USER_KEY, provider));
  if ((await usdc.balanceOf(agent.address)) < 50000n) {
    const tx = await usdc.transfer(agent.address, 200000n);
    await tx.wait();
    console.log("funded the agent with 0.2 test USDC:", tx.hash);
  }
  await new Promise((r) => setTimeout(r, 3000));
  console.log("agent USDC:", ethers.formatUnits(await usdc.balanceOf(agent.address), 6));
})().catch((e) => { console.error("FAILED:", String(e.shortMessage || e.message).slice(0, 300)); process.exit(1); });
