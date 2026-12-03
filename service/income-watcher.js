// "Pays when you get paid" (PRD F21): watch stablecoin transfers INTO the wallet of a card that has
// an open plan, and tell the payment agent so it can repay the next instalment early.
const { ethers } = require("ethers");

const TRANSFER = ethers.id("Transfer(address,address,uint256)");

function createIncomeWatcher({ provider, tokenAddress, pool, store, onIncome, log = () => {} }) {
  let last = null; // last block already looked at

  async function poll() {
    const head = await provider.getBlockNumber();
    if (last === null) {
      last = head; // start from now: old transfers are history, not new income
      return [];
    }
    if (head <= last) return [];
    const poolAddr = (await pool.getAddress()).toLowerCase();
    const found = [];
    const open = store.load().plans.filter((p) => p.status === "active" || p.status === "defaulted");
    for (const plan of open) {
      const holder = (await pool.cards(plan.cardId)).holder;
      const logs = await provider.getLogs({ address: tokenAddress, topics: [TRANSFER, null, ethers.zeroPadValue(holder, 32)], fromBlock: last + 1, toBlock: head });
      let total = 0n;
      for (const l of logs) {
        const from = ethers.getAddress("0x" + l.topics[1].slice(26)).toLowerCase();
        if (from === poolAddr || from === holder.toLowerCase()) continue; // our own flows are not income
        total += BigInt(l.data);
      }
      if (total > 0n) found.push({ cardId: plan.cardId, amount: total });
    }
    last = head; // only advance after every read succeeded, so a network error loses nothing
    for (const f of found) {
      log(`card ${f.cardId}: income of ${ethers.formatUnits(f.amount, 6)} arrived`);
      await onIncome(f.cardId, f.amount);
    }
    return found;
  }

  return { poll };
}

module.exports = { createIncomeWatcher };
