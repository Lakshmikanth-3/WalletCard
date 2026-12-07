// Records a real, scripted walkthrough of WalletCard in Chrome (1920x1080) as frames + a timeline.
// The browser talks to a WalletCard service on Celo Sepolia; a test wallet (the Self-verified agent) signs.
//   node demo-video/scripts/record.js http://127.0.0.1:8790
// Output: demo-video/rec/frames/*.jpg, demo-video/rec/frames.txt (ffmpeg concat list), demo-video/rec/steps.json
require("dotenv").config({ path: require("path").join(__dirname, "..", "..", ".env"), quiet: true });
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");
const { ethers } = require("ethers");

const site = (process.argv[2] || "http://127.0.0.1:8790").replace(/\/$/, "");
const OUT = path.join(__dirname, "..", "rec");
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "frames"), { recursive: true });
const CHROME = ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"].find(fs.existsSync);
const wallets = { borrower: new ethers.Wallet(process.env.SELF_AGENT_KEY), lender: new ethers.Wallet(process.env.DEPLOYER_KEY) };
let who = "borrower";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const steps = [];
const t0 = Date.now();
let FR = null;
const step = (label) => { if (FR) console.log("  frames so far", FR.length); steps.push({ t: (Date.now() - t0) / 1000, label }); console.log(((Date.now() - t0) / 1000).toFixed(1) + "s", label); };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wc-rec-"));
  const port = 9600 + Math.floor(Math.random() * 300);
  const proc = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--window-size=1920,1080", "about:blank"], { stdio: "ignore" });
  let tabs;
  for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.length) break; } catch {} await sleep(300); }
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = async (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); return; }
    if (d.method === "Runtime.bindingCalled" && d.params.name === "__rpc") {
      const { rid, method, params } = JSON.parse(d.params.payload);
      let result, error;
      try {
        const w = wallets[who];
        if (method === "eth_requestAccounts" || method === "eth_accounts") result = [w.address.toLowerCase()];
        else if (method === "personal_sign") { const msg = params[0]; result = await w.signMessage(msg.startsWith("0x") && /^0x[0-9a-f]*$/i.test(msg) ? ethers.getBytes(msg) : msg); }
        else if (method === "eth_chainId") result = "0xaa044c";
        else error = "unsupported in the recording wallet: " + method;
      } catch (e) { error = e.message; }
      send("Runtime.evaluate", { expression: `window.__rpcDone(${rid}, ${JSON.stringify(result ?? null)}, ${JSON.stringify(error ?? null)})` });
    }
  };
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "evaluate failed"); return r.result.value; };
  const waitFor = async (cond, ms = 60000) => { for (let t = 0; t < ms; t += 300) { if (await ev(cond).catch(() => false)) return true; await sleep(300); } return false; };

  await send("Page.enable"); await send("Runtime.enable");
  await send("Runtime.addBinding", { name: "__rpc" });
  await send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  // Test wallet + a visible cursor so viewers can follow the clicks.
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    (()=>{let n=0;const waiting={};
    window.__rpcDone=(rid,result,error)=>{const w=waiting[rid];delete waiting[rid];error?w.rej(new Error(error)):w.res(result)};
    window.ethereum={isMetaMask:true,request:({method,params})=>new Promise((res,rej)=>{const rid=++n;waiting[rid]={res,rej};window.__rpc(JSON.stringify({rid,method,params}))})};
    addEventListener('DOMContentLoaded',()=>{const c=document.createElement('div');c.id='__cur';c.style.cssText='position:fixed;z-index:99999;left:960px;top:540px;width:26px;height:26px;border-radius:50%;background:#fff;border:3px solid #3d8bff;box-shadow:0 0 0 6px #3d8bff44,0 4px 14px #0008;pointer-events:none;transition:left .7s cubic-bezier(.4,0,.2,1),top .7s cubic-bezier(.4,0,.2,1),transform .15s';document.body.appendChild(c);});
    })();` });

  // Frame grabber: screenshots as fast as Chrome gives them, each with its own timestamp.
  const frames = []; FR = frames;
  let grabbing = true;
  const grab = async () => {
    while (grabbing) {
      try {
        const r = await Promise.race([send("Page.captureScreenshot", { format: "jpeg", quality: 80 }), sleep(4000).then(() => { throw new Error("screenshot timed out"); })]);
        const f = path.join(OUT, "frames", String(frames.length).padStart(5, "0") + ".jpg");
        fs.writeFileSync(f, Buffer.from(r.data, "base64"));
        frames.push({ f, t: Date.now() });
      } catch (e) { if (!grab.err) { grab.err = 1; console.log("screenshot error:", e.message); } await sleep(50); }
    }
  };
  let grabbing$ = null;

  const cursorTo = async (sel) => {
    await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return;e.scrollIntoView({block:'center',behavior:'smooth'});})()`);
    await sleep(700);
    await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}),c=document.getElementById('__cur');if(!e||!c)return;const r=e.getBoundingClientRect();c.style.left=(r.left+Math.min(r.width/2,140)-13)+'px';c.style.top=(r.top+r.height/2-13)+'px';})()`);
    await sleep(800);
  };
  const click = async (sel) => {
    await cursorTo(sel);
    await ev(`(()=>{const c=document.getElementById('__cur');c.style.transform='scale(.7)';setTimeout(()=>c.style.transform='',150);const e=document.querySelector(${JSON.stringify(sel)});e&&e.click();})()`);
    await sleep(400);
  };
  const type = async (sel, text, per = 70) => {
    await cursorTo(sel);
    await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.focus();e.value='';e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    for (const ch of text) { await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.value+=${JSON.stringify(ch)};e.dispatchEvent(new Event('input',{bubbles:true}))})()`); await sleep(per); }
    await sleep(300);
  };
  const scrollBy = async (px, ms) => { const n = Math.max(1, Math.round(ms / 40)); for (let i = 0; i < n; i++) { await ev(`scrollBy(0, ${px / n})`); await sleep(40); } };

  // ---------- 1. Landing page
  await send("Page.navigate", { url: site + "/#/" });
  await sleep(3500);
  grabbing$ = grab();
  await sleep(500);
  step("Landing page");
  await sleep(2500);
  const h = await ev("document.body.scrollHeight - innerHeight");
  await scrollBy(Math.min(h, 4200), 12000);
  await sleep(1200);
  await ev("scrollTo({top:0,behavior:'smooth'})"); await sleep(1500);

  // ---------- 2. Open the app, tour, connect
  step("Open the app");
  await click("#appLink"); await sleep(2200);
  step("Guided tour");
  await sleep(2000); await click("#tourNext"); await sleep(2200); await click("#tourBox button");
  step("Connect wallet (Self-verified test agent)");
  await click("#connectBtn");
  await waitFor("/0x/.test(document.getElementById('connectBtn').textContent)", 20000);
  await sleep(1500);

  // ---------- 3. Get the card
  step("Verify with Self, score and get the card");
  await click("#openBtn");
  await waitFor("document.getElementById('sLimit').textContent.trim() !== '-'", 60000);
  await sleep(2500);
  step("Show number and CVV");
  await sleep(4000); // let the card's on-chain call finish first
  for (let i = 0; i < 4; i++) {
    await click("[onclick=\"reveal()\"]");
    if (await waitFor("!!card.pan", 25000)) break;
    console.log("  reveal retry", i + 1);
    await sleep(3000);
  }
  await cursorTo("#miniCard"); await sleep(2500);

  // ---------- 4. How much do you need -> pay
  step("How much do you need? 1 USDT");
  await type("#needAmt", "1", 200);
  await click("[onclick=\"route2need()\"]"); await sleep(2200);
  step("Checkout with the card");
  await click("[onclick=\"fillCheckout()\"]"); await sleep(800);
  console.log("  card filled:", await ev("document.getElementById('pan').value.length"));
  await type("#merchant", ethers.Wallet.createRandom().address, 22);
  await cursorTo("#feeBox"); await sleep(3000);
  step("Pay: security agent checks, pool pays the shop on Celo Sepolia");
  await click("[onclick=\"pay()\"]");
  const paid = await waitFor("document.getElementById('out').textContent.includes('\"tx\"')||document.getElementById('out').textContent.includes('error')", 90000);
  const payOut = await ev("document.getElementById('out').textContent");
  console.log("pay result:", payOut.slice(0, 160).replace(/\s+/g, " "));
  await cursorTo("#out"); await sleep(3500);

  // ---------- 5. Repayment schedule
  step("Repayment schedule");
  await click("[data-go=card]"); await sleep(1200);
  await click("[onclick=\"schedule()\"]");
  await waitFor("!!document.querySelector('#sched table')", 30000);
  await cursorTo("#sched"); await sleep(3500);

  // ---------- 6. Business loan application
  step("Business loan application");
  await click("[data-go=loan]"); await sleep(1500);
  await type("#bName", "Meena Tailoring", 60);
  await type("#bPurpose", "Cloth and thread for 40 school uniforms ordered by a local school.", 30);
  await type("#bAmount", "30", 150);
  step("Send to lenders");
  await click("[onclick=\"applyLoan()\"]");
  await waitFor("document.getElementById('out').textContent.length > 5 && document.getElementById('out').textContent !== '-'", 60000);
  await cursorTo("#steps"); await sleep(3500);

  // ---------- 7. Lender reviews
  step("Lender desk: the lender reviews");
  who = "lender";
  await click("[data-go=lender]"); await sleep(1200);
  await click("#connectBtn"); await sleep(2500);
  await click("[onclick=\"lenderList()\"]");
  await waitFor("document.getElementById('lApps').children.length > 0", 60000);
  await cursorTo("#lApps"); await sleep(2500);
  step("Lender asks for a meeting");
  await type("#dNote", "Please bring the school's order letter.", 35);
  await click("[onclick=\"decide()\"]");
  await waitFor("document.getElementById('out').textContent.includes('meeting')||document.getElementById('out').textContent.includes('error')", 60000);
  await sleep(3000);

  // ---------- 8. Proof
  step("Proof on-chain");
  await click("[data-go=proof]"); await sleep(4500);
  step("End");
  await sleep(1000);

  grabbing = false; await grabbing$;
  // ffmpeg concat list with each frame's real duration
  let list = "";
  frames.forEach((fr, i) => { const d = i + 1 < frames.length ? (frames[i + 1].t - fr.t) / 1000 : 0.1; list += `file '${fr.f.replace(/\\/g, "/")}'\nduration ${d.toFixed(3)}\n`; });
  list += `file '${frames[frames.length - 1].f.replace(/\\/g, "/")}'\n`;
  fs.writeFileSync(path.join(OUT, "frames.txt"), list);
  const start = frames[0].t;
  fs.writeFileSync(path.join(OUT, "steps.json"), JSON.stringify(steps.map((s) => ({ ...s, t: Math.max(0, s.t - (start - t0) / 1000) })), null, 2));
  console.log("frames:", frames.length, "seconds:", ((frames[frames.length - 1].t - start) / 1000).toFixed(1), "paid:", paid);
  ws.close(); proc.kill();
  process.exit(0);
})().catch((e) => { console.error("RECORDING FAILED:", e.message); process.exit(1); });
