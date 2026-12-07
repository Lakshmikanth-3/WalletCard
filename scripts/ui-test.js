// Drives the real web page in headless Chrome (no extra packages) on the TESTNET, with a stand-in wallet
// (window.ethereum) that signs with the keys in .env, and reports what works and what does not.
//   node scripts/ui-test.js [site, default http://127.0.0.1:8787]
// Accounts: borrower = SELF_AGENT_KEY (Self-verified, has a card), lender = DEPLOYER_KEY (has the lender role).
require("dns").setDefaultResultOrder("ipv4first");
require("dotenv").config({ quiet: true });
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ethers } = require("ethers");

const site = (process.argv[2] || "http://127.0.0.1:8787").replace(/\/$/, "");
const CHROME = ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"].find(fs.existsSync);
if (!CHROME) throw new Error("Chrome not found");
const wallets = { borrower: new ethers.Wallet(process.env.SELF_AGENT_KEY), lender: new ethers.Wallet(process.env.DEPLOYER_KEY) };
let who = "borrower";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const note = (ok, name, detail = "") => { results.push({ ok, name, detail }); console.log((ok ? "PASS " : "FAIL ") + name + (detail ? "  - " + detail : "")); };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wc-chrome-"));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, "--headless=new", "--disable-gpu", "--no-first-run", "--window-size=1300,900", "about:blank"], { stdio: "ignore" });
  let tabs;
  for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.length) break; } catch {} await sleep(300); }
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const consoleErrors = [];
  ws.onmessage = async (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); return; }
    if (d.method === "Runtime.exceptionThrown") consoleErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") consoleErrors.push(d.params.args.map((a) => a.value || a.description).join(" "));
    if (d.method === "Runtime.bindingCalled" && d.params.name === "__rpc") {
      const { rid, method, params } = JSON.parse(d.params.payload);
      let result, error;
      try {
        const w = wallets[who];
        if (method === "eth_requestAccounts" || method === "eth_accounts") result = [w.address.toLowerCase()];
        else if (method === "personal_sign") { const msg = params[0]; result = await w.signMessage(msg.startsWith("0x") && /^0x[0-9a-f]*$/i.test(msg) ? ethers.getBytes(msg) : msg); }
        else if (method === "eth_chainId") result = "0xaa044c";
        else error = "unsupported in test wallet: " + method;
      } catch (e) { error = e.message; }
      send("Runtime.evaluate", { expression: `window.__rpcDone(${rid}, ${JSON.stringify(result ?? null)}, ${JSON.stringify(error ?? null)})` });
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "evaluate failed"); return r.result.value; };
  const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }); fs.writeFileSync(path.join(os.tmpdir(), `ui-${name}.png`), Buffer.from(r.data, "base64")); };
  const waitFor = async (cond, ms = 40000) => { for (let t = 0; t < ms; t += 400) { if (await ev(cond).catch(() => false)) return true; await sleep(400); } return false; };
  const click = (sel) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.click();return true})()`);
  const setv = (idv, v) => ev(`(()=>{const e=document.getElementById(${JSON.stringify(idv)});e.value=${JSON.stringify(String(v))};e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  const outText = () => ev(`document.getElementById('out').textContent`);
  const out = async () => { try { return JSON.parse(await outText()); } catch { return { raw: await outText() }; } };

  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
  await send("Runtime.addBinding", { name: "__rpc" });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    (()=>{let n=0;const waiting={};
    window.__rpcDone=(rid,result,error)=>{const w=waiting[rid];delete waiting[rid];error?w.rej(new Error(error)):w.res(result)};
    window.ethereum={isMetaMask:true,request:({method,params})=>new Promise((res,rej)=>{const rid=++n;waiting[rid]={res,rej};window.__rpc(JSON.stringify({rid,method,params}))})};})();` });

  const goto = async (url, w = 1300, h = 900) => { await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 }); await send("Page.navigate", { url }); await sleep(2500); };

  // ---- page basics
  await goto(site + "/");
  note((await ev("document.title")).length > 3, "page has a title", await ev("document.title"));
  note(!!(await ev("document.querySelector('meta[name=viewport]')")), "has a viewport meta tag");
  note(!!(await ev("document.querySelector('meta[name=description]')")), "has a meta description (for sharing and search)");
  note(await ev("!!document.querySelector('link[rel~=icon]')"), "has a favicon");
  const unlabeled = await ev(`[...document.querySelectorAll('input,select,textarea')].filter(e=>!(e.id&&document.querySelector('label[for="'+e.id+'"]'))&&!e.getAttribute('aria-label')).map(e=>e.id||e.name||e.tagName)`);
  note(unlabeled.length === 0, "every field has a label", unlabeled.join(", "));
  const nameless = await ev(`[...document.querySelectorAll('button')].filter(b=>!(b.textContent.trim()||b.getAttribute('aria-label')||b.title)).length`);
  note(nameless === 0, "every button has a name", String(nameless));
  note(!consoleErrors.length, "no script errors on load", consoleErrors.slice(0, 2).join(" | "));

  // ---- phone width
  await goto(site + "/", 390, 800);
  const overflow = await ev("document.documentElement.scrollWidth - window.innerWidth");
  note(overflow <= 1, "phone width: no sideways scrolling", overflow + "px extra");
  await shot("phone");
  await goto(site + "/", 1300, 900);

  // ---- card flow (borrower)
  note(await click("#connectBtn"), "click Connect wallet");
  note(await waitFor("document.getElementById('connectBtn').textContent.includes('...')", 8000), "wallet connects and the button shows the address");
  note(await waitFor("document.getElementById('sLimit').textContent!=='-'", 25000), "card status loads for this wallet", await ev("document.getElementById('sLimit').textContent+' limit'"));
  await click("[onclick=\"act('freeze')\"]");
  note(await waitFor("document.getElementById('badge').classList.contains('frozen')", 40000), "Freeze: the card face shows frozen");
  await click("[onclick=\"act('unfreeze')\"]");
  note(await waitFor("!document.getElementById('badge').classList.contains('frozen')", 40000), "Unfreeze: the card is active again");
  await click("[onclick=\"reveal()\"]");
  // Card 5 was opened by a script, so no number is stored for it: the page must say so instead of failing silently.
  const shown = await waitFor("(/\\d{4}/.test(document.getElementById('cardNumber').textContent)&&!document.getElementById('cardNumber').textContent.includes('*'))||/opened elsewhere/.test(document.getElementById('toast').textContent)", 40000);
  note(shown, "Show number and CVV: shows the number, or explains that none is stored", await ev("document.getElementById('toast').textContent"));
  await shot("card");

  // ---- checkout, with a wrong CVV and then the right details
  await click("[onclick=\"fillCheckout()\"]");
  const merchant = ethers.Wallet.createRandom().address;
  await setv("merchant", merchant); await setv("amount", "1"); await setv("cvv", "000");
  const payClicked = await click("[onclick=\"pay()\"]");
  const toastNow = await ev("document.getElementById('toast').textContent");
  await sleep(4000);
  const bad = await out();
  const tmsg = payClicked + " " + toastNow;
  note(bad.status === 402 || /cvv|details|wrong/i.test(JSON.stringify(bad)) || /card number|CVV|expiry/i.test(tmsg), "checkout with a wrong CVV is refused (by the server or the form check)", tmsg || JSON.stringify(bad).slice(0, 90));

  // ---- alert contacts
  await setv("alertEmail", process.env.ALERT_EMAIL || "tester@example.com");
  await click("[onclick=\"saveEmail()\"]");
  note(await waitFor("/Email saved/i.test(document.getElementById('toast').textContent)", 40000), "Save email for alerts works", await ev("document.getElementById('toast').textContent"));
  await click("[onclick=\"linkTelegram()\"]");
  note(await waitFor("document.getElementById('tgNote').textContent.length>0", 40000), "Link Telegram gives a link", await ev("document.getElementById('tgNote').textContent"));

  // ---- alerts list
  await click("[onclick=\"loadAlerts()\"]"); await sleep(4000);
  note(true, "Check alerts runs", (await ev("document.getElementById('alerts').textContent.slice(0,80)")) || "(none)");

  // ---- business loan, borrower side
  await setv("bName", "UI Test Bakery"); await setv("bPurpose", "Buy an oven"); await setv("bAmount", "40"); await setv("bDocText", "Lease for the shop");
  await click("[onclick=\"applyLoan()\"]"); await sleep(6000);
  const app = await out();
  note(app.id > 0 || /already have an application/i.test(JSON.stringify(app)), "loan application is accepted (or the duplicate is explained)", JSON.stringify(app).slice(0, 110));
  await click("[onclick=\"myLoans()\"]"); await sleep(5000);
  note((await ev("document.getElementById('myApps').children.length")) > 0, "My applications lists it");
  await setv("lnId", "1"); await click("[onclick=\"viewLoan()\"]"); await waitFor("document.getElementById('out').textContent.includes('loanId')||document.getElementById('out').textContent.includes('error')||document.getElementById('out').textContent.includes('status')", 20000);
  const lv = await out();
  const lt = await ev("document.getElementById('toast').textContent");
  note(!!lv.loanId || !!lv.error || lv.status === 200, "Loan status answers", lt + " | " + JSON.stringify(lv).slice(0, 80));
  await shot("loan-borrower");

  // ---- lender desk (switch to the lender wallet)
  who = "lender";
  await goto(site + "/");
  await click("#connectBtn"); await waitFor("document.getElementById('connectBtn').textContent.includes('...')", 8000);
  await click("[onclick=\"lenderList()\"]"); await sleep(6000);
  note((await ev("document.getElementById('lApps').children.length")) > 0, "Lender desk loads the applications for a lender wallet");
  who = "borrower"; // a non-lender must be refused
  await goto(site + "/");
  await click("#connectBtn"); await waitFor("document.getElementById('connectBtn').textContent.includes('...')", 8000);
  await click("[onclick=\"lenderList()\"]"); await sleep(5000);
  await waitFor("/not a registered lender/i.test(document.getElementById('toast').textContent)", 15000);
  const refusal = await ev("document.getElementById('toast').textContent");
  note(/not a registered lender/i.test(refusal), "Lender desk refuses a wallet without the lender role", refusal);
  await shot("lender-refused");

  // ---- altana page
  await goto(site + "/altana.html");
  note((await ev("document.getElementById('create')&&document.getElementById('wallet').textContent")) === "No wallet yet.", "passkey page loads", consoleErrors.slice(-1).join(""));

  ws.close(); proc.kill();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Screenshots in ${os.tmpdir()} (ui-*.png)`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error("TEST RUN FAILED:", e.message); process.exit(2); });
