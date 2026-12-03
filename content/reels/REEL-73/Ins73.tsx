// REEL-73 inserts (2026-12-03): motion graphics over the talking head. Only text + neutral icons, no third-party logos, no prices.
// Safe zone: title lives at y<500, subtitles at y>1390 (burned on top later) -> content stays in y 540..1380.
import React, {useMemo} from "react";
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, Easing} from "remotion";
import {ThreeCanvas} from "@remotion/three";
import * as THREE from "three";
import {RoundedBoxGeometry} from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const RED = "#E53935", YEL = "#F2E27D", FONT = "Inter, 'Inter Display', sans-serif";
const cl = {extrapolateLeft: "clamp", extrapolateRight: "clamp"} as const;
const ease = Easing.bezier(0.16, 1, 0.3, 1);
const sm = (a: number, b: number, x: number) => {const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t);};
const rnd = (n: number) => {const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s);};

// full-frame wrapper: background + short fade in/out (alpha PNG sequence -> face shows through the fade)
const Wrap: React.FC<{children: React.ReactNode; bg?: string}> = ({children, bg}) => {
  const f = useCurrentFrame(); const {durationInFrames: D} = useVideoConfig();
  const op = Math.min(sm(0, 5, f), 1 - sm(D - 5, D - 0.5, f));
  return (
    <AbsoluteFill style={{opacity: op, fontFamily: FONT}}>
      <AbsoluteFill style={{background: bg ?? "radial-gradient(ellipse at 50% 45%, #1d2433 0%, #0d1118 75%)"}} />
      {children}
    </AbsoluteFill>
  );
};

const Flag: React.FC<{s: number; pop: number}> = ({s, pop}) => (
  <svg width={s} height={s} viewBox="0 0 64 64" style={{transform: `scale(${pop}) rotate(${(1 - pop) * -25}deg)`, transformOrigin: "20% 90%"}}>
    <rect x="12" y="6" width="5" height="54" rx="2.5" fill="#f4f4f4" />
    <path d="M17 8 L56 14 L44 26 L56 38 L17 34 Z" fill={RED} />
  </svg>
);
const Tick: React.FC<{p: number; s: number; c?: string}> = ({p, s, c = RED}) => (
  <svg width={s} height={s} viewBox="0 0 64 64">
    <path d="M12 34 L26 48 L53 16" fill="none" stroke={c} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="70" strokeDashoffset={70 * (1 - p)} />
  </svg>
);
const Gift: React.FC<{s: number}> = ({s}) => (
  <svg width={s} height={s} viewBox="0 0 64 64">
    <rect x="8" y="26" width="48" height="30" rx="4" fill={RED} /><rect x="6" y="18" width="52" height="12" rx="3" fill="#ff6b64" />
    <rect x="28" y="18" width="8" height="38" fill={YEL} /><path d="M32 18 C20 4 10 12 20 18 Z M32 18 C44 4 54 12 44 18 Z" fill={YEL} />
  </svg>
);
const CardIcon: React.FC<{w: number}> = ({w}) => (
  <svg width={w} height={w * 0.64} viewBox="0 0 100 64">
    <defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5b7cff" /><stop offset="1" stopColor="#2a3a8c" /></linearGradient></defs>
    <rect width="100" height="64" rx="8" fill="url(#cg)" /><rect y="12" width="100" height="10" fill="#0b1030" opacity=".6" />
    <rect x="8" y="36" width="22" height="16" rx="3" fill={YEL} /><rect x="38" y="42" width="40" height="5" rx="2.5" fill="#fff" opacity=".7" />
  </svg>
);

// ---------------------------------------------------------------- 1. ad card
export const Ad73: React.FC = () => {
  const f = useCurrentFrame(); const {fps} = useVideoConfig(); const t = f / fps;
  const enter = spring({frame: f, fps, config: {damping: 14, stiffness: 120}});
  const rows = [
    {at: 0.12, txt: "ЦЕНА СМЕШНАЯ", flag: 0.45},
    {at: 0.72, txt: "ОСТАЛОСЬ 5 ШТУК", flag: 1.05},
    {at: 1.62, txt: "+ ПОДАРОК", flag: 1.95, gift: true},
  ];
  const stamp = spring({frame: f - 2.0 * fps, fps, config: {damping: 9, stiffness: 160}});
  return (
    <Wrap>
      <div style={{position: "absolute", left: 150, top: 590, width: 780, height: 760, borderRadius: 44, background: "#fff", boxShadow: "0 30px 80px rgba(0,0,0,.6)",
        transform: `translateY(${(1 - enter) * 300}px) rotate(${(1 - enter) * -6}deg) scale(${0.85 + 0.15 * enter})`, overflow: "hidden"}}>
        <div style={{height: 290, background: "linear-gradient(135deg,#ffd9a8,#ff9a8b 55%,#c471ed)", display: "flex", alignItems: "center", justifyContent: "center", position: "relative"}}>
          <svg width="150" height="150" viewBox="0 0 64 64"><path d="M32 6 L56 18 V46 L32 58 L8 46 V18 Z" fill="rgba(255,255,255,.85)" /><path d="M8 18 L32 30 L56 18 M32 30 V58" stroke="#c471ed" strokeWidth="3" fill="none" /></svg>
          <div style={{position: "absolute", left: 22, top: 18, background: "rgba(0,0,0,.55)", color: "#fff", fontWeight: 800, fontSize: 28, padding: "6px 16px", borderRadius: 10}}>РЕКЛАМА</div>
        </div>
        <div style={{padding: "26px 40px", display: "flex", flexDirection: "column", gap: 20}}>
          {rows.map((r, i) => {
            const p = ease(Math.min(1, Math.max(0, (t - r.at) / 0.35)));
            const fp = spring({frame: f - r.flag * fps, fps, config: {damping: 8, stiffness: 200}});
            return (
              <div key={i} style={{display: "flex", alignItems: "center", gap: 18, height: 100, opacity: p, transform: `translateX(${(1 - p) * -120}px)`, background: "#f4f5f8", borderRadius: 22, padding: "0 24px"}}>
                {r.gift ? <Gift s={64} /> : <div style={{width: 64}} />}
                <div style={{flex: 1, fontSize: 49, fontWeight: 800, color: "#14161c", letterSpacing: -0.5, whiteSpace: "nowrap"}}>{r.txt}</div>
                <div style={{width: 70, height: 70}}><Flag s={70} pop={Math.max(0, fp)} /></div>
              </div>
            );
          })}
        </div>
      </div>
      <div style={{position: "absolute", left: 300, top: 1285, transform: `rotate(-9deg) scale(${Math.max(0, stamp)})`, border: `10px solid ${RED}`, color: RED, fontWeight: 900, fontSize: 80, padding: "4px 30px", borderRadius: 18, background: "rgba(255,255,255,.9)", letterSpacing: 2}}>ЛОВУШКА</div>
    </Wrap>
  );
};

// ---------------------------------------------------------------- 2. chat: prepayment, card flies into the hole
export const Chat73: React.FC = () => {
  const f = useCurrentFrame(); const {fps} = useVideoConfig(); const t = f / fps;
  const txt = "Переведите предоплату";
  const typeP = Math.min(1, Math.max(0, (t - 0.3) / 1.0));
  const shown = txt.slice(0, Math.round(typeP * txt.length));
  const dots = t < 0.3;
  const b1 = ease(Math.min(1, Math.max(0, (t - 0.0) / 0.25)));
  const r1 = ease(Math.min(1, Math.max(0, (t - 1.5) / 0.3)));
  // card: appears at 1.95 in bottom right, flies to the hole at 2.35..2.95
  const cp = Math.min(1, Math.max(0, (t - 2.2) / 0.6)); const ce = Easing.in(Easing.cubic)(cp);
  const cardIn = ease(Math.min(1, Math.max(0, (t - 1.4) / 0.35)));
  const hx = 850, hy = 1250;
  const cx0 = 300, cy0 = 1230;
  const cx = cx0 + (hx - cx0) * ce, cy = cy0 + (hy - cy0) * ce - Math.sin(cp * Math.PI) * 120;
  const sc = (1 - 0.85 * ce) * (0.6 + 0.4 * cardIn);
  const holeS = sm(1.9, 2.2, t) * (1 - sm(2.75, 2.95, t));
  return (
    <Wrap bg="linear-gradient(180deg,#101a28,#0a0f18)">
      <div style={{position: "absolute", left: 90, top: 560, width: 900, height: 110, borderRadius: 30, background: "#1b2738", display: "flex", alignItems: "center", gap: 24, padding: "0 30px"}}>
        <div style={{width: 70, height: 70, borderRadius: 35, background: "linear-gradient(135deg,#8a94a6,#566074)"}} />
        <div><div style={{color: "#fff", fontWeight: 800, fontSize: 38}}>Магазин</div><div style={{color: "#7ee08a", fontSize: 26, fontWeight: 600}}>в сети</div></div>
      </div>
      <div style={{position: "absolute", left: 90, top: 720, opacity: b1, transform: `translateY(${(1 - b1) * 30}px)`, background: "#2a384e", color: "#fff", borderRadius: "34px 34px 34px 8px", padding: "26px 40px", fontSize: 52, fontWeight: 700, maxWidth: 760, minHeight: 60, minWidth: dots ? 150 : 0}}>
        {dots ? [0, 1, 2].map((i) => <span key={i} style={{display: "inline-block", width: 22, height: 22, borderRadius: 11, background: "#aab4c6", margin: "18px 8px", transform: `translateY(${Math.sin(t * 12 + i) * 8}px)`}} />) : shown}
        {!dots && typeP < 1 && <span style={{opacity: 0.6}}>|</span>}
      </div>
      <div style={{position: "absolute", right: 90, top: 975, opacity: r1, transform: `translateY(${(1 - r1) * 30}px)`, background: "#2b6cff", color: "#fff", borderRadius: "34px 34px 8px 34px", padding: "22px 40px", fontSize: 52, fontWeight: 700}}>Перевёл</div>
      {/* hole */}
      <div style={{position: "absolute", left: hx - 130, top: hy - 130, width: 260, height: 260, borderRadius: 130, transform: `scale(${holeS})`,
        background: "radial-gradient(circle,#000 0%,#000 45%,#2b1055 70%,rgba(0,0,0,0) 100%)", boxShadow: "0 0 80px 20px rgba(150,80,255,.55)"}}>
        <div style={{position: "absolute", inset: 18, borderRadius: "50%", border: "8px dashed rgba(190,140,255,.6)", transform: `rotate(${t * 420}deg)`}} />
      </div>
      <div style={{position: "absolute", left: cx - 150, top: cy - 96, opacity: cardIn, transform: `scale(${sc}) rotate(${ce * 220}deg)`}}><CardIcon w={300} /></div>
    </Wrap>
  );
};

// ---------------------------------------------------------------- 4. checklist (two red flags)
const Row: React.FC<{n: number; title: string; sub: string; p: number; tick: number}> = ({n, title, sub, p, tick}) => (
  <div style={{height: 290, borderRadius: 34, background: "#1a2130", border: `4px solid ${p > 0 ? RED : "#2a3347"}`, opacity: Math.max(0.0, p), transform: `translateX(${(1 - p) * 160}px)`,
    display: "flex", alignItems: "center", padding: "0 34px", gap: 26, boxShadow: p > 0.9 ? "0 0 40px rgba(229,57,53,.25)" : "none"}}>
    <div style={{width: 84, height: 84, borderRadius: 42, background: RED, color: "#fff", fontWeight: 900, fontSize: 52, display: "flex", alignItems: "center", justifyContent: "center", flex: "none"}}>{n}</div>
    <div style={{flex: 1}}>
      <div style={{color: "#fff", fontWeight: 900, fontSize: 52, lineHeight: 1.1}}>{title}</div>
      <div style={{color: YEL, fontWeight: 700, fontSize: 36, marginTop: 12, lineHeight: 1.2}}>{sub}</div>
    </div>
    <div style={{width: 100, height: 100, borderRadius: 24, border: "5px solid #3a4560", display: "flex", alignItems: "center", justifyContent: "center", flex: "none", background: "#10151f"}}>
      <Tick p={tick} s={80} />
    </div>
    <Flag s={78} pop={Math.min(1, tick * 1.4)} />
  </div>
);
const Check: React.FC<{item: 1 | 2}> = ({item}) => {
  const f = useCurrentFrame(); const {fps} = useVideoConfig(); const t = f / fps;
  const e = (a: number, d = 0.35) => ease(Math.min(1, Math.max(0, (t - a) / d)));
  const head = e(0.0);
  const r1p = item === 1 ? e(0.25) : 1, r1t = item === 1 ? e(1.0, 0.3) : 1;
  const r2p = item === 2 ? e(0.15) : 0.0, r2t = item === 2 ? e(1.35, 0.3) : 0;
  return (
    <Wrap>
      <div style={{position: "absolute", left: 0, right: 0, top: 560, textAlign: "center", opacity: head, transform: `translateY(${(1 - head) * -30}px)`}}>
        <span style={{display: "inline-block", background: YEL, color: "#111", fontWeight: 900, fontSize: 50, padding: "8px 34px", borderRadius: 18}}>КАК РАСПОЗНАТЬ ДО ОПЛАТЫ</span>
      </div>
      <div style={{position: "absolute", left: 60, right: 60, top: 680, display: "flex", flexDirection: "column", gap: 34}}>
        <Row n={1} title="ПЕРЕВОД НА ЛИЧНУЮ КАРТУ" sub="а не оплата на счёт ИП" p={r1p} tick={r1t} />
        {item === 1 ? <div style={{height: 290, borderRadius: 34, border: "4px dashed #2a3347", opacity: 0.6 * head, display: "flex", alignItems: "center", justifyContent: "center", color: "#3a4560", fontSize: 120, fontWeight: 900}}>2</div>
          : <Row n={2} title="НЕТ АДРЕСА И РЕКВИЗИТОВ" sub="только реклама и номер" p={r2p} tick={r2t} />}
      </div>
    </Wrap>
  );
};
export const Check1: React.FC = () => <Check item={1} />;
export const Check2: React.FC = () => <Check item={2} />;

// ---------------------------------------------------------------- 3. 3D phone: profile -> "Аккаунт не найден" -> "Абонент недоступен"
const SW = 540, SH = 1170;
const rr = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {g.beginPath(); g.roundRect(x, y, w, h, r);};
const drawState = (g: CanvasRenderingContext2D, st: "profile" | "nf" | "call", t: number, day: number) => {
  g.clearRect(0, 0, SW, SH);
  if (st === "profile") {
    g.fillStyle = "#fff"; g.fillRect(0, 0, SW, SH);
    g.fillStyle = "#111"; g.font = "800 30px Inter"; g.fillText("магазин.выгодно", 36, 96);
    const gr = g.createLinearGradient(40, 140, 200, 300); gr.addColorStop(0, "#ffb347"); gr.addColorStop(1, "#c471ed");
    g.fillStyle = gr; g.beginPath(); g.arc(110, 215, 70, 0, 7); g.fill();
    g.fillStyle = "#fff"; g.font = "900 70px Inter"; g.textAlign = "center"; g.fillText("М", 110, 242);
    g.fillStyle = "#111"; g.font = "800 34px Inter";
    [["48", "постов"], ["12,4 тыс.", "подписч."], ["31", "подписок"]].forEach(([a, b], i) => {g.textAlign = "center"; g.font = "800 32px Inter"; g.fillText(a, 270 + i * 118, 205); g.font = "500 19px Inter"; g.fillStyle = "#666"; g.fillText(b, 270 + i * 118, 236); g.fillStyle = "#111";});
    g.textAlign = "left"; g.font = "800 28px Inter"; g.fillText("Магазин. Лучшие цены", 36, 345);
    g.fillStyle = "#555"; g.font = "500 24px Inter"; g.fillText("Доставка по стране. Пишите в директ", 36, 382);
    g.fillStyle = "#0a66ff"; rr(g, 36, 410, 468, 62, 12); g.fill(); g.fillStyle = "#fff"; g.font = "800 26px Inter"; g.textAlign = "center"; g.fillText("Написать", 270, 451);
    const cols = ["#ffb199", "#9bd1ff", "#ffd479", "#c8a2ff", "#8ee3b8", "#ff9ebb", "#ffc36b", "#a0b4ff", "#ffb199"];
    cols.forEach((c, i) => {g.fillStyle = c; g.fillRect(6 + (i % 3) * 176, 510 + Math.floor(i / 3) * 176, 172, 172);});
    // day counter pill
    g.fillStyle = RED; rr(g, 120, 540 - 6, 300, 90, 45); g.fill(); g.fillStyle = "#fff"; g.font = "900 46px Inter"; g.textAlign = "center"; g.fillText("ДЕНЬ " + day, 270, 602);
    g.textAlign = "left";
  } else if (st === "nf") {
    g.fillStyle = "#0e0f13"; g.fillRect(0, 0, SW, SH);
    g.strokeStyle = RED; g.lineWidth = 14; g.beginPath(); g.arc(270, 430, 120, 0, 7); g.stroke();
    g.fillStyle = RED; g.font = "900 170px Inter"; g.textAlign = "center"; g.fillText("!", 270, 490);
    g.fillStyle = "#fff"; g.font = "900 54px Inter"; g.fillText("Аккаунт", 270, 700); g.fillText("не найден", 270, 770);
    g.fillStyle = "#8a90a0"; g.font = "500 28px Inter"; g.fillText("Страница недоступна", 270, 835);
  } else {
    g.fillStyle = "#16080a"; g.fillRect(0, 0, SW, SH);
    g.fillStyle = "#e53935"; g.beginPath(); g.arc(270, 400, 120, 0, 7); g.fill();
    g.strokeStyle = "#fff"; g.lineWidth = 16; g.lineCap = "round";
    g.beginPath(); g.moveTo(205, 340); g.quadraticCurveTo(190, 400, 235, 450); g.quadraticCurveTo(290, 495, 335, 460); g.stroke();
    g.beginPath(); g.moveTo(190, 330); g.lineTo(350, 480); g.stroke();
    g.fillStyle = "#fff"; g.font = "900 54px Inter"; g.textAlign = "center"; g.fillText("Абонент", 270, 700); g.fillText("недоступен", 270, 770);
    g.fillStyle = "#b7a0a2"; g.font = "500 28px Inter"; g.fillText("Номер не отвечает", 270, 835);
  }
  g.textAlign = "left";
};
const Phone: React.FC<{t: number}> = ({t}) => {
  const body = useMemo(() => new RoundedBoxGeometry(1.5, 3.1, 0.17, 6, 0.17), []);
  const cv = useMemo(() => {const c = document.createElement("canvas"); c.width = SW; c.height = SH; return c;}, []);
  const tmp = useMemo(() => {const c = document.createElement("canvas"); c.width = SW; c.height = SH; return c;}, []);
  const tex = useMemo(() => {const x = new THREE.CanvasTexture(cv); x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 8; return x;}, [cv]);
  // timeline (local seconds)
  const G1 = 1.35, G2 = 2.0, GL = 0.17;
  const day = Math.max(1, Math.min(6, 1 + Math.floor(Math.max(0, t - 0.15) / 0.17)));
  const g = cv.getContext("2d")!; const g2 = tmp.getContext("2d")!;
  const base: "profile" | "nf" | "call" = t < G1 ? "profile" : t < G2 ? "nf" : "call";
  const glitch = (t >= G1 && t < G1 + GL) || (t >= G2 && t < G2 + GL);
  drawState(g, base, t, day);
  if (glitch) {
    const prev = t < G2 ? "profile" : "nf"; drawState(g2, prev, t, 6);
    const fr = Math.floor(t * 30);
    for (let i = 0; i < 12; i++) {
      const y = Math.floor(rnd(fr * 13 + i) * (SH - 80)), h = 30 + Math.floor(rnd(fr * 7 + i) * 90), dx = (rnd(fr * 3 + i) - 0.5) * 220;
      g.drawImage(rnd(fr + i * 5) > 0.5 ? tmp : cv, 0, y, SW, h, dx, y, SW, h);
    }
    g.globalCompositeOperation = "screen"; g.fillStyle = "rgba(255,0,60,.18)"; g.fillRect(8, 0, SW, SH); g.fillStyle = "rgba(0,200,255,.18)"; g.fillRect(-8, 0, SW, SH); g.globalCompositeOperation = "source-over";
  }
  tex.needsUpdate = true;
  const pop = Math.min(1, t / 0.4); const sc = 0.7 + 0.3 * (1 - Math.pow(1 - pop, 3));
  const ry = interpolate(t, [0, 0.9, 1.7, 2.5], [-0.85, 0.35, -0.25, 0.1], cl) ;
  const rx = interpolate(t, [0, 1.2, 2.5], [0.12, -0.06, 0.04], cl);
  return (
    <group scale={sc} rotation={[rx, ry, 0.03 * Math.sin(t * 3)]}>
      <mesh geometry={body}><meshStandardMaterial color="#20232b" metalness={0.8} roughness={0.28} /></mesh>
      <mesh position={[0, 0, 0.0865]}><planeGeometry args={[1.38, 2.98]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
      <mesh position={[0, 1.38, 0.088]}><circleGeometry args={[0.045, 24]} /><meshBasicMaterial color="#05060a" /></mesh>
    </group>
  );
};
export const Phone3D: React.FC = () => {
  const f = useCurrentFrame(); const {fps} = useVideoConfig(); const t = f / fps;
  const glow = t >= 1.35 ? (t < 2.0 ? "rgba(229,57,53,.35)" : "rgba(229,57,53,.5)") : "rgba(80,120,255,.3)";
  return (
    <Wrap bg={`radial-gradient(ellipse at 50% 50%, ${glow} 0%, rgba(11,14,20,0) 62%), #0b0e14`}>
      <ThreeCanvas width={1080} height={1920} camera={{fov: 35, position: [0, 0, 10], near: 0.1, far: 50}} style={{position: "absolute", inset: 0}}>
        <ambientLight intensity={0.8} />
        <directionalLight position={[4, 5, 6]} intensity={2.2} />
        <directionalLight position={[-5, -2, 3]} intensity={0.8} color="#7aa2ff" />
        <Phone t={t} />
      </ThreeCanvas>
    </Wrap>
  );
};
