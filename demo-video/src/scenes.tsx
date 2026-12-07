import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { BLUE, GREEN, RED, FONT, MONO, clamp, sp, Background, Headline, Glass, Screen, Person, Card3D, Logo, Tag, Label } from "./ui";

/* ---------- 1. The problem: a bank queue, paperwork, waiting ---------- */
export const Problem: React.FC<{ frames: number }> = ({ frames }) => {
  const f = useCurrentFrame();
  const fly = interpolate(f, [frames - 70, frames - 10], [0, 1], clamp);
  return (
    <AbsoluteFill>
      <Background tint="#8a9bb8" />
      {/* bank building */}
      <svg style={{ position: "absolute", left: 1180, top: 210 }} width="600" height="520" viewBox="0 0 600 520">
        <polygon points="300,10 590,120 10,120" fill="#1a2440" stroke="#3a4a72" strokeWidth="3" />
        <text x="300" y="98" textAnchor="middle" fill="#8ea0c8" fontFamily={MONO} fontSize="34" letterSpacing="10">BANK</text>
        {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={50 + i * 110} y="130" width="50" height="330" fill="#141c33" stroke="#2c3a60" />)}
        <rect x="0" y="460" width="600" height="40" fill="#1a2440" />
      </svg>
      {/* queue */}
      {[0, 1, 2, 3].map((i) => <Person key={i} x={1060 - i * 150} y={820} s={0.95} color={["#5a6b8f", "#6f5a8f", "#8f6f5a", BLUE][i]} mood={i === 3 ? "tired" : "neutral"} bob={i} />)}
      {/* forms piling up */}
      {Array.from({ length: 12 }).map((_, i) => {
        const appear = interpolate(f, [30 + i * 12, 45 + i * 12], [0, 1], clamp);
        const x = 260 + (i % 4) * 30 + fly * Math.sin(i * 1.7) * 700, y = 640 - i * 14 - fly * (300 + i * 40);
        return <div key={i} style={{ position: "absolute", left: x, top: y, width: 150, height: 190, background: "#f3f0e8", borderRadius: 4, opacity: appear * (1 - fly * 0.4), transform: `rotate(${(i % 3 - 1) * 6 + fly * i * 30}deg) scale(${1 - fly * 0.4})`, boxShadow: "0 8px 20px #0007", padding: 14 }}>
          {Array.from({ length: 7 }).map((__, k) => <div key={k} style={{ height: 6, background: "#c9c4b6", margin: "10px 0", width: `${60 + ((k * 37 + i * 11) % 40)}%` }} />)}
        </div>;
      })}
      {/* clock */}
      <div style={{ position: "absolute", left: 160, top: 170, width: 150, height: 150, borderRadius: "50%", border: "6px solid #c9d6f2", background: "#0c1430" }}>
        <div style={{ position: "absolute", left: 72, top: 20, width: 6, height: 55, background: "#fff", transformOrigin: "50% 100%", transform: `rotate(${f * 9}deg)` }} />
        <div style={{ position: "absolute", left: 72, top: 40, width: 6, height: 35, background: BLUE, transformOrigin: "50% 100%", transform: `rotate(${f * 0.75}deg)` }} />
      </div>
      {/* phone: under review */}
      <Glass style={{ position: "absolute", left: 1480, top: 760 - interpolate(f, [120, 160], [0, 40], clamp), width: 300, padding: 22, opacity: interpolate(f, [120, 150], [0, 1], clamp) }}>
        <Label>Loan application</Label>
        <div style={{ fontSize: 30, fontWeight: 700, marginTop: 8, color: "#f5c451" }}>Under review</div>
        <div style={{ fontSize: 18, color: "#9fb3d9", marginTop: 6 }}>Day {Math.min(21, 1 + Math.floor(f / 12))} of waiting</div>
      </Glass>
      <Headline text="Need credit? Prepare for paperwork." at={10} y={70} />
      <Headline text="Forms. Statements. Waiting. More waiting." at={140} y={150} size={40} color="#9fb3d9" />
    </AbsoluteFill>
  );
};

/* ---------- 2. Meet WalletCard: data streams into a phone, logo reveal ---------- */
export const Intro: React.FC<{ frames: number }> = () => {
  const f = useCurrentFrame();
  const rows = ["+ 120.00 USDT  client payment", "- 18.40 USDT   groceries", "+ 95.00 USDT   client payment", "- 7.10 USDT    transport", "+ 120.00 USDT  client payment", "- 30.00 USDT   rent share"];
  return (
    <AbsoluteFill>
      <Background />
      <div style={{ position: "absolute", left: 260, top: 200, width: 360, height: 700, borderRadius: 48, border: "3px solid #ffffff30", background: "linear-gradient(180deg,#0e1730,#060a16)", boxShadow: "0 50px 120px #000c", transform: `perspective(1200px) rotateY(${18 + Math.sin(f / 60) * 6}deg) translateY(${Math.sin(f / 40) * 10}px)`, overflow: "hidden", padding: 28 }}>
        <Label style={{ fontSize: 14 }}>Wallet history</Label>
        {rows.map((r, i) => {
          const p = interpolate(f, [10 + i * 14, 28 + i * 14], [0, 1], clamp);
          return <div key={i} style={{ fontFamily: MONO, fontSize: 17, color: r.startsWith("+") ? GREEN : "#c9d6f2", margin: "22px 0", opacity: p, transform: `translateX(${(1 - p) * 60}px)` }}>{r}</div>;
        })}
      </div>
      {/* streams from phone to logo */}
      {Array.from({ length: 14 }).map((_, i) => {
        const t = ((f * 2.2 + i * 37) % 300) / 300;
        return <div key={i} style={{ position: "absolute", left: 640 + t * 560, top: 360 + i * 26 + Math.sin(t * 6 + i) * 30 - t * (i * 26 - 180), width: 60, height: 3, borderRadius: 3, background: `linear-gradient(90deg, transparent, ${BLUE})`, opacity: 0.8 * (1 - t) }} />;
      })}
      <Logo x={1340} y={420} size={220} at={40} />
      <Headline text="Meet WalletCard" at={55} y={590} size={84} />
      <div style={{ position: "absolute", left: 960, right: 120, top: 700, textAlign: "center", fontFamily: FONT, fontSize: 36, color: "#c9d6f2", opacity: sp(f, 85) }}>Credit for people. Controlled capital for businesses.</div>
      <Tag text="BUILT ON CELO" style={{ left: 1255, top: 790, opacity: sp(f, 110) }} />
    </AbsoluteFill>
  );
};

/* ---------- 3. Personal credit: verify, analyse, limit, card ---------- */
export const Credit: React.FC<{ frames: number }> = ({ frames }) => {
  const f = useCurrentFrame();
  const factors: [string, number][] = [["Regular income", 0.8], ["Repayment history", 0.6], ["Average balance", 0.7], ["Net flow", 0.75], ["Wallet age", 0.5]];
  const showReal = f > frames - 150;
  const steps = ["Connect wallet", "Self Agent ID: one real person", "Wallet history scored", "Card issued"];
  return (
    <AbsoluteFill>
      <Background />
      {!showReal ? (
        <>
          <Person x={260} y={760} s={1.25} mood="happy" />
          {/* steps */}
          {steps.map((s, i) => {
            const p = sp(f, 20 + i * 70);
            return <div key={i} style={{ position: "absolute", left: 420, top: 250 + i * 110, display: "flex", alignItems: "center", gap: 18, opacity: p, transform: `translateX(${(1 - p) * -40}px)`, fontFamily: FONT, fontSize: 30, color: "#fff" }}>
              <div style={{ width: 52, height: 52, borderRadius: "50%", background: p > 0.9 ? GREEN : "#ffffff22", display: "grid", placeItems: "center", fontWeight: 700, color: "#03140c" }}>{i + 1}</div>{s}
            </div>;
          })}
          {/* factor bars */}
          <Glass style={{ position: "absolute", left: 1000, top: 200, width: 560, padding: 30, opacity: sp(f, 150) }}>
            <Label>Underwriting agent</Label>
            {factors.map(([n, v], i) => {
              const w = interpolate(f, [170 + i * 18, 230 + i * 18], [0, v], clamp);
              return <div key={n} style={{ marginTop: 18 }}><div style={{ fontSize: 22, color: "#c9d6f2" }}>{n}</div><div style={{ height: 12, borderRadius: 6, background: "#ffffff18", marginTop: 6 }}><div style={{ width: `${w * 100}%`, height: "100%", borderRadius: 6, background: `linear-gradient(90deg, ${BLUE}, ${GREEN})` }} /></div></div>;
            })}
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 26, opacity: interpolate(f, [300, 330], [0, 1], clamp) }}>
              <div><div style={{ fontSize: 54, fontWeight: 800 }}>740</div><div style={{ fontFamily: MONO, fontSize: 15, color: "#f5c451" }}>DEMO SCORE (TESTNET)</div></div>
              <div style={{ textAlign: "right" }}><div style={{ fontSize: 54, fontWeight: 800, color: GREEN }}>50 USDT</div><div style={{ fontFamily: MONO, fontSize: 15, color: "#9fb3d9" }}>PERSONAL LIMIT</div></div>
            </div>
          </Glass>
          {f > 330 ? <Card3D x={1280} y={820} w={440} at={340} /> : null}
          <Tag text="SELF AGENT ID" color={GREEN} style={{ left: 420, top: 160, opacity: sp(f, 90) }} />
        </>
      ) : (
        <Screen src="card.png" at={frames - 150} y={520} w={1400} focus="40% 25%" zoom={[1, 1.15]} label="The real app: your card, with a guided tour" />
      )}
      <Headline text={f < 120 ? "Verify your identity." : f < 300 ? "Understand your wallet activity." : "Receive a personal credit limit."} at={0} y={60} size={56} />
    </AbsoluteFill>
  );
};

/* ---------- 4. Buy now, repay in instalments, the limited agent ---------- */
export const Buy: React.FC<{ frames: number }> = ({ frames }) => {
  const f = useCurrentFrame();
  const third = frames / 3;
  const flow = ["Checkout", "Security agent", "Card pool", "Shop paid"];
  return (
    <AbsoluteFill>
      <Background tint="#2d6bff" />
      {f < third ? (
        <>
          {flow.map((s, i) => {
            const p = sp(f, 15 + i * 35);
            return <React.Fragment key={s}>
              <Glass style={{ position: "absolute", left: 170 + i * 420, top: 430, width: 320, padding: "34px 20px", textAlign: "center", opacity: p, transform: `translateY(${(1 - p) * 40}px)` }}>
                <div style={{ fontSize: 32, fontWeight: 700 }}>{s}</div>
                <div style={{ fontFamily: MONO, fontSize: 16, color: i === 1 ? GREEN : "#9fb3d9", marginTop: 10 }}>{["1 LAPTOP STAND", "CHECKS PASSED", "PAYS NOW", "20 USDT"][i]}</div>
              </Glass>
              {i < 3 ? <div style={{ position: "absolute", left: 500 + i * 420, top: 500, width: 80 * interpolate(f, [40 + i * 35, 70 + i * 35], [0, 1], clamp), height: 4, background: BLUE }} /> : null}
            </React.Fragment>;
          })}
        </>
      ) : f < third * 2 ? (
        <Screen src="pay.png" at={third} y={540} w={1450} focus="55% 70%" zoom={[1.05, 1.35]} label="Real checkout: 2% fee in the last instalment, due dates shown" />
      ) : (
        <>
          {/* the restricted pathway */}
          <div style={{ position: "absolute", left: 200, top: 420, width: 1100, height: 120, borderRadius: 60, border: `3px solid ${GREEN}`, background: `${GREEN}14`, boxShadow: `0 0 40px ${GREEN}33` }} />
          <div style={{ position: "absolute", left: 220 + interpolate(f, [third * 2 + 20, frames - 40], [0, 900], clamp), top: 440, width: 80, height: 80, borderRadius: "50%", background: GREEN, display: "grid", placeItems: "center", fontFamily: MONO, fontWeight: 700, color: "#03140c" }}>AGENT</div>
          <Label style={{ position: "absolute", left: 1330, top: 462, color: GREEN, fontSize: 24 }}>Repay card</Label>
          {[["Send elsewhere", 230], ["Other funds", 690]].map(([t, x]) => <div key={t as string} style={{ position: "absolute", left: x as number, top: 240, width: 240, padding: 16, borderRadius: 14, border: `2px dashed ${RED}`, color: RED, fontFamily: FONT, fontSize: 24, textAlign: "center" }}>{t}<div style={{ fontFamily: MONO, fontSize: 15 }}>BLOCKED</div></div>)}
          <Glass style={{ position: "absolute", left: 1330, top: 560, width: 460, padding: 26, opacity: sp(f, third * 2 + 20) }}>
            {[["Can", "pay back your card"], ["Cannot", "anything else"], ["Cap", "5 USDT a week"], ["Until", "the date you choose"], ["Stop it", "one transaction"]].map(([a, b]) => <div key={a} style={{ fontSize: 24, margin: "8px 0" }}><b style={{ color: a === "Cannot" ? RED : GREEN }}>{a}:</b> {b}</div>)}
          </Glass>
          <Tag text="ALTANA SESSION KEY" color={GREEN} style={{ left: 200, top: 600 }} />
        </>
      )}
      <Headline text={f < third ? "Buy what you need." : f < third * 2 ? "Repay in instalments." : "Your agent. Your rules. Your control."} y={70} size={56} />
    </AbsoluteFill>
  );
};

/* ---------- 5. A founder needs more ---------- */
export const Startup: React.FC<{ frames: number }> = ({ frames }) => {
  const f = useCurrentFrame();
  const half = frames * 0.55;
  return (
    <AbsoluteFill>
      <Background tint="#7a5cff" />
      {f < half ? (
        <>
          <Person x={300} y={820} s={1.3} color="#7a5cff" />
          {/* desk with items */}
          <div style={{ position: "absolute", left: 160, top: 820, width: 620, height: 18, borderRadius: 9, background: "#26314f" }} />
          {["Sewing machine", "Fabric stock", "Supplier order"].map((t, i) => <Glass key={t} style={{ position: "absolute", left: 520 + i * 240, top: 330 + (i % 2) * 70, width: 210, padding: 18, textAlign: "center", fontSize: 22, opacity: sp(f, 10 + i * 18) }}>{t}</Glass>)}
          {/* limit vs need */}
          <Glass style={{ position: "absolute", left: 1000, top: 560, width: 760, padding: 30, opacity: sp(f, 70) }}>
            <Label>Card limit vs what the business needs</Label>
            <div style={{ marginTop: 20, fontSize: 22 }}>Card limit</div>
            <div style={{ height: 22, background: "#ffffff18", borderRadius: 11 }}><div style={{ width: `${interpolate(f, [90, 130], [0, 10], clamp)}%`, height: "100%", background: BLUE, borderRadius: 11 }} /></div>
            <div style={{ marginTop: 16, fontSize: 22 }}>Needed</div>
            <div style={{ height: 22, background: "#ffffff18", borderRadius: 11 }}><div style={{ width: `${interpolate(f, [110, 170], [0, 100], clamp)}%`, height: "100%", background: "#f5c451", borderRadius: 11 }} /></div>
          </Glass>
        </>
      ) : (
        <Screen src="loan.png" at={half} y={540} w={1450} focus="50% 40%" zoom={[1, 1.12]} label="Real business-loan form: business, purpose, amount, documents" />
      )}
      <Headline text={f < half ? "Building a business needs more than a small credit limit." : "Apply for business funding."} y={70} size={f < half ? 48 : 56} />
    </AbsoluteFill>
  );
};

/* ---------- 6. Lender review ---------- */
export const Lender: React.FC<{ frames: number }> = ({ frames }) => {
  const f = useCurrentFrame();
  const steps = ["Applied", "Review", "Meeting", "Approved"];
  const showReal = f > frames - 150;
  return (
    <AbsoluteFill>
      <Background tint="#2dbf8f" />
      {!showReal ? (
        <>
          <div style={{ position: "absolute", left: 200, right: 200, top: 260, display: "flex", gap: 20 }}>
            {steps.map((s, i) => {
              const on = interpolate(f, [30 + i * 55, 50 + i * 55], [0, 1], clamp);
              return <div key={s} style={{ flex: 1, borderTop: `6px solid ${on > 0.5 ? GREEN : "#ffffff30"}`, paddingTop: 16, fontFamily: FONT, fontSize: 32, fontWeight: 700, color: on > 0.5 ? "#fff" : "#ffffff60" }}>{i + 1}. {s}</div>;
            })}
          </div>
          <Glass style={{ position: "absolute", left: 200, top: 420, width: 700, padding: 30, opacity: sp(f, 60) }}>
            <Label>Lender sets the terms</Label>
            {[["Amount", "30 USDT"], ["Instalments", "3, every 7 days"], ["Approved suppliers", "2 addresses"], ["Cap per payment", "12 USDT"]].map(([a, b], i) => <div key={a} style={{ display: "flex", justifyContent: "space-between", fontSize: 26, margin: "14px 0", opacity: interpolate(f, [90 + i * 15, 110 + i * 15], [0, 1], clamp) }}><span style={{ color: "#9fb3d9" }}>{a}</span><b>{b}</b></div>)}
          </Glass>
          <Glass style={{ position: "absolute", left: 1000, top: 420, width: 720, padding: 30, opacity: sp(f, 120) }}>
            <Label>Who decides</Label>
            <div style={{ fontSize: 28, marginTop: 16 }}><b style={{ color: GREEN }}>Self Agent ID</b> verifies who the founder is.</div>
            <div style={{ fontSize: 28, marginTop: 14 }}><b style={{ color: "#f5c451" }}>The lender</b> makes the lending decision.</div>
          </Glass>
          <Person x={1400} y={980} s={0.9} color="#2dbf8f" mood="happy" />
        </>
      ) : (
        <Screen src="lender.png" at={frames - 150} y={540} w={1450} focus="45% 30%" zoom={[1, 1.18]} label="Real lender desk, with a sample loan from start to finish" />
      )}
      <Headline text="Apply. Review. Meeting. Approval." y={70} size={56} />
    </AbsoluteFill>
  );
};

/* ---------- 7. Escrow: approved supplier passes, unknown payee locks the loan ---------- */
export const Escrow: React.FC<{ frames: number }> = ({ frames }) => {
  const f = useCurrentFrame();
  const a = interpolate(f, [90, 150], [0, 1], clamp); // approved payment
  const b = interpolate(f, [210, 260], [0, 1], clamp); // blocked attempt
  const locked = f > 260;
  const released = f > frames - 90;
  return (
    <AbsoluteFill>
      <Background tint={locked && !released ? RED : BLUE} />
      {/* vault */}
      <div style={{ position: "absolute", left: 760, top: 330, width: 400, height: 400, perspective: 1200 }}>
        <div style={{ width: "100%", height: "100%", transform: `rotateY(${-20 + Math.sin(f / 50) * 8}deg) rotateX(10deg)`, borderRadius: 30, border: `3px solid ${locked && !released ? RED : BLUE}`, background: "linear-gradient(160deg,#ffffff18,#ffffff05)", boxShadow: `0 0 80px ${locked && !released ? RED : BLUE}55`, display: "grid", placeItems: "center", fontFamily: FONT, color: "#fff", textAlign: "center" }}>
          <div>
            <Label>Escrow</Label>
            <div style={{ fontSize: 72, fontWeight: 800 }}>{f < 150 ? "30" : "20"} USDT</div>
            <div style={{ fontFamily: MONO, fontSize: 22, color: locked && !released ? RED : GREEN, marginTop: 8 }}>{released ? "RELEASED BY LENDER" : locked ? "LOCKED" : "ACTIVE"}</div>
          </div>
        </div>
      </div>
      {/* approved supplier */}
      <Glass style={{ position: "absolute", left: 1400, top: 300, width: 380, padding: 24 }}>
        <Label style={{ color: GREEN }}>Approved supplier</Label><div style={{ fontSize: 26, marginTop: 8 }}>Cloth supplier</div>
        <div style={{ fontFamily: MONO, color: GREEN, marginTop: 6, opacity: a }}>+10 USDT received</div>
      </Glass>
      <div style={{ position: "absolute", left: 1160, top: 380, width: 240 * a, height: 5, background: GREEN, boxShadow: `0 0 20px ${GREEN}` }} />
      {/* unknown payee */}
      <Glass style={{ position: "absolute", left: 140, top: 600, width: 380, padding: 24, opacity: interpolate(f, [180, 200], [0, 1], clamp) }}>
        <Label style={{ color: RED }}>Not on the list</Label><div style={{ fontSize: 26, marginTop: 8 }}>Unknown address</div>
        <div style={{ fontFamily: MONO, color: RED, marginTop: 6, opacity: locked ? 1 : 0 }}>PAYMENT BLOCKED</div>
      </Glass>
      <div style={{ position: "absolute", left: 760 - 240 * b, top: 650, width: 240 * b, height: 5, background: RED }} />
      {locked && !released ? <div style={{ position: "absolute", left: 600, top: 560, width: 14, height: 200, background: RED, boxShadow: `0 0 40px ${RED}`, borderRadius: 7 }} /> : null}
      {locked ? <Glass style={{ position: "absolute", left: 1400, top: 600, width: 380, padding: 24, opacity: interpolate(f, [270, 290], [0, 1], clamp) }}><Label style={{ color: "#f5c451" }}>Lender alert</Label><div style={{ fontSize: 24, marginTop: 8 }}>{released ? "Reviewed and released" : "Loan locked. Review needed."}</div></Glass> : null}
      <Tag text="REAL RELEASE ON SEPOLIA: 0x9f40…8f8f" color="#9fb3d9" style={{ left: 700, top: 800 }} />
      <Headline text={f < 90 ? "Funds held in escrow." : f < 200 ? "Approved suppliers only." : !released ? "Rule broken: the loan locks." : "Only the lender can release it."} y={70} size={56} color={locked && !released ? "#ffb3b5" : "#fff"} />
    </AbsoluteFill>
  );
};

/* ---------- 8. The whole system and final reveal ---------- */
export const Reveal: React.FC<{ frames: number }> = ({ frames }) => {
  const f = useCurrentFrame();
  const nodes = [["Self Agent ID", "verifies the person"], ["Underwriting", "reads wallet history"], ["Altana", "limits the agent"], ["Celo", "runs every transaction"], ["CardPool", "personal credit"], ["LoanDesk", "escrow and suppliers"], ["x402", "agents pay for data"], ["Security agent", "stops misuse"]];
  const phase2 = frames * 0.38, phase3 = frames * 0.62;
  return (
    <AbsoluteFill>
      <Background />
      {f < phase2 ? (
        <>
          {nodes.map(([n, d], i) => {
            const ang = (i / nodes.length) * Math.PI * 2 + f / 240;
            const p = sp(f, i * 8);
            return <Glass key={n} style={{ position: "absolute", left: 960 + Math.cos(ang) * 600 - 150, top: 560 + Math.sin(ang) * 300 - 50, width: 300, padding: "16px 18px", textAlign: "center", opacity: p }}><div style={{ fontSize: 26, fontWeight: 700 }}>{n}</div><div style={{ fontSize: 18, color: "#9fb3d9" }}>{d}</div></Glass>;
          })}
          <Logo x={960} y={560} size={170} at={10} />
        </>
      ) : f < phase3 ? (
        <>
          {[["PERSONAL CREDIT", ["Verified identity", "Wallet analysis", "Credit limit", "Card", "Instalments"], BLUE], ["BUSINESS FUNDING", ["Application", "Lender review", "Approval", "Escrow", "Supplier payments"], "#2dbf8f"]].map(([t, items, c], k) => (
            <Glass key={t as string} style={{ position: "absolute", left: 160 + k * 820, top: 250, width: 780, padding: 34, opacity: sp(f, phase2 + k * 15) }}>
              <Label style={{ color: c as string }}>{t as string}</Label>
              {(items as string[]).map((s, i) => <div key={s} style={{ fontSize: 34, margin: "18px 0", opacity: interpolate(f, [phase2 + 20 + i * 10, phase2 + 35 + i * 10], [0, 1], clamp) }}>{i + 1}. {s}</div>)}
            </Glass>
          ))}
        </>
      ) : f < frames - 150 ? (
        <Screen src="proof.png" at={phase3} y={540} w={1450} focus="45% 30%" zoom={[1, 1.15]} label="Proof on-chain: every claim links to a real Celo Sepolia transaction" />
      ) : (
        <>
          <Logo x={960} y={360} size={220} at={frames - 150} />
          <Headline text="WalletCard" at={frames - 135} y={500} size={110} />
          <Headline text="Credit for people. Controlled capital for businesses." at={frames - 115} y={650} size={40} color="#c9d6f2" />
          <Headline text="Built on Celo. Powered by limited, verifiable agents." at={frames - 95} y={715} size={30} color="#9fb3d9" />
          <Headline text="walletcard-xi.vercel.app" at={frames - 80} y={800} size={34} color={BLUE} />
          <Tag text="HACKATHON BUILD · CELO SEPOLIA TESTNET · NOT A LICENSED BANK" style={{ left: 560, top: 900, opacity: sp(f, frames - 70) }} />
        </>
      )}
      {f < phase3 ? <Headline text={f < phase2 ? "One system, each part with one job." : "Two paths. One platform."} y={70} size={56} /> : null}
    </AbsoluteFill>
  );
};
