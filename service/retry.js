// Retry network hiccups (ECONNRESET, timeouts) without hiding real failures.
const NETWORK = /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|Connect Timeout|UND_ERR/i;

function isNetworkError(e) {
  for (let x = e, i = 0; x && i < 5; x = x.cause, i++) if (NETWORK.test(`${x.code || ""} ${x.message || ""}`)) return true;
  return false;
}

/** Run fn until it succeeds. Only network errors are retried, and only until `deadline` (ms epoch). */
async function retryNetwork(fn, { deadline, delayMs = 5000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, onRetry = () => {} }) {
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      if (!isNetworkError(e) || now() + delayMs >= deadline) throw e;
      onRetry(e);
      await sleep(delayMs);
    }
  }
}

module.exports = { retryNetwork, isNetworkError };
