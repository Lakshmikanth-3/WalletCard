// Public RPC endpoints sit behind load balancers: a read right after our own transaction can be
// answered by a node that has not seen it yet (we saw "owed 10" one second after a repayment).
// Prefer computing the new value locally; where we must read, poll until it shows what we wrote.
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** Call `read` until `ok(value)`; after `tries` attempts return the last value (never throws on staleness). */
async function readUntil(read, ok, { tries = 12, delayMs = 300, sleep = sleepMs } = {}) {
  let value = await read();
  for (let i = 1; i < tries && !ok(value); i++) {
    await sleep(delayMs);
    value = await read();
  }
  return value;
}

module.exports = { readUntil };
