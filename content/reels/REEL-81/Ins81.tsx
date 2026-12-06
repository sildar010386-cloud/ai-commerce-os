// REEL-81 inserts (2026-12-06). Only text + neutral icons, no third-party logos. Safe zone y 540..1380.
import React, {useMemo} from "react";
import {AbsoluteFill, spring, useCurrentFrame, useVideoConfig, Easing} from "remotion";
import {ThreeCanvas} from "@remotion/three";
import * as THREE from "three";

const RED = "#E53935", YEL = "#F2E27D", FONT = "Inter, 'Inter Display', sans-serif";
const ease = Easing.bezier(0.16, 1, 0.3, 1);
const sm = (a: number, b: number, x: number) => {const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t);};
const rnd = (n: number) => {const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s);};
const E = (t: number, a: number, d = 0.35) => ease(Math.min(1, Math.max(0, (t - a) / d)));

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

// ---------------------------------------------------------------- 1. TikTok-style comment card
export const Comment81: React.FC = () => {
  const f = useCurrentFrame(); const {fps} = useVideoConfig(); const t = f / fps;
  const enter = spring({frame: f, fps, config: {damping: 14, stiffness: 120}});
  const txt = "от вас предпринимателей нет никакой пользы для народа";
  const p = Math.min(1, Math.max(0, (t - 0.35) / 1.3));
  const shown = txt.slice(0, Math.round(p * txt.length));
  const heart = spring({frame: f - 1.9 * fps, fps, config: {damping: 7, stiffness: 190}});
  return (
    <Wrap>
      <div style={{position: "absolute", left: 80, top: 640, width: 920, borderRadius: 44, background: "#fff", boxShadow: "0 30px 80px rgba(0,0,0,.6)", padding: "44px 48px 40px",
        transform: `translateY(${(1 - enter) * 300}px) rotate(${(1 - enter) * -5}deg) scale(${0.85 + 0.15 * enter})`}}>
        <div style={{display: "flex", alignItems: "center", gap: 26}}>
          <div style={{width: 110, height: 110, borderRadius: 55, background: "linear-gradient(135deg,#7b8cff,#c471ed)", color: "#fff", fontWeight: 900, fontSize: 64, display: "flex", alignItems: "center", justifyContent: "center", flex: "none"}}>Б</div>
          <div style={{flex: 1}}>
            <div style={{color: "#6b7280", fontWeight: 800, fontSize: 40}}>Баха</div>
            <div style={{color: "#9aa0ab", fontWeight: 600, fontSize: 28, marginTop: 4}}>комментарий</div>
          </div>
        </div>
        <div style={{marginTop: 30, color: "#14161c", fontWeight: 800, fontSize: 60, lineHeight: 1.2, minHeight: 260}}>
          {shown}{p < 1 && <span style={{opacity: 0.5}}>|</span>}
        </div>
        <div style={{marginTop: 18, display: "flex", alignItems: "center", gap: 18, justifyContent: "flex-end"}}>
          <svg width="96" height="96" viewBox="0 0 64 64" style={{transform: `scale(${Math.max(0, heart) * 1.0 + (1 - Math.min(1, Math.max(0, heart))) * 0.7})`}}>
            <path d="M32 56 C8 38 6 22 16 14 C24 8 30 14 32 19 C34 14 40 8 48 14 C58 22 56 38 32 56 Z" fill={heart > 0.05 ? RED : "none"} stroke={heart > 0.05 ? RED : "#9aa0ab"} strokeWidth="4" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
    </Wrap>
  );
};

// ---------------------------------------------------------------- 3. ring: 0 -> 40,9 %
export const Pie81: React.FC = () => {
  const f = useCurrentFrame(); const {fps} = useVideoConfig(); const t = f / fps;
  const head = E(t, 0.0);
  const c = Math.min(1, Math.max(0, (t - 0.25) / 1.5)); const ce = 1 - Math.pow(1 - c, 3);
  const val = 40.9 * ce;
  const R = 220, C = 2 * Math.PI * R;
  const lab = E(t, 1.6);
  const pop = c >= 1 ? 1 + 0.05 * Math.sin(Math.min(1, (t - 1.75) / 0.3) * Math.PI) : 1;
  return (
    <Wrap>
      <div style={{position: "absolute", left: 0, right: 0, top: 575, textAlign: "center", opacity: head, transform: `translateY(${(1 - head) * -30}px)`}}>
        <span style={{display: "inline-block", background: YEL, color: "#111", fontWeight: 900, fontSize: 50, padding: "8px 34px", borderRadius: 18}}>ПОЧТИ ПОЛОВИНА ЭКОНОМИКИ</span>
      </div>
      <svg width="760" height="760" viewBox="-380 -380 760 760" style={{position: "absolute", left: 160, top: 650, transform: `scale(${pop})`}}>
        <circle r={R} fill="none" stroke="#252d3d" strokeWidth="64" />
        <circle r={R} fill="none" stroke={YEL} strokeWidth="64" strokeLinecap="butt" strokeDasharray={`${C * val / 100} ${C}`} transform="rotate(-90)" />
        <text x="0" y="40" textAnchor="middle" fill="#fff" fontWeight={900} fontSize="100" fontFamily="Inter">{val.toFixed(1).replace(".", ",")}%</text>
      </svg>
      <div style={{position: "absolute", left: 0, right: 0, top: 1318, textAlign: "center", color: "#fff", fontWeight: 800, fontSize: 48, opacity: lab, transform: `translateY(${(1 - lab) * 24}px)`}}>ВВП Казахстана, 2025</div>
    </Wrap>
  );
};

// ---------------------------------------------------------------- 4. 10 people, 5 light up
const Person: React.FC<{on: number; s: number}> = ({on, s}) => {
  const col = on > 0.5 ? YEL : "#3a4560";
  return (
    <svg width={s} height={s * 1.7} viewBox="0 0 60 102" style={{transform: `scale(${1 + 0.18 * Math.sin(Math.min(1, on) * Math.PI)})`, filter: on > 0.5 ? "drop-shadow(0 0 16px rgba(242,226,125,.6))" : "none"}}>
      <circle cx="30" cy="16" r="14" fill={col} />
      <path d="M8 98 V52 C8 40 16 34 30 34 C44 34 52 40 52 52 V98 Z" fill={col} />
    </svg>
  );
};
export const People81: React.FC = () => {
  const f = useCurrentFrame(); const {fps} = useVideoConfig(); const t = f / fps;
  const head = E(t, 0.0);
  const cap = E(t, 1.5);
  return (
    <Wrap>
      <div style={{position: "absolute", left: 0, right: 0, top: 575, textAlign: "center", opacity: head, transform: `translateY(${(1 - head) * -30}px)`}}>
        <span style={{display: "inline-block", background: YEL, color: "#111", fontWeight: 900, fontSize: 50, padding: "8px 34px", borderRadius: 18}}>КАЖДЫЙ ВТОРОЙ РАБОТАЮЩИЙ</span>
      </div>
      <div style={{position: "absolute", left: 90, right: 90, top: 700, display: "grid", gridTemplateColumns: "repeat(5, 1fr)", rowGap: 40, justifyItems: "center"}}>
        {Array.from({length: 10}).map((_, i) => {
          const pre = E(t, 0.1 + i * 0.04, 0.3);
          const on = i < 5 ? Math.min(1, Math.max(0, (t - (0.5 + i * 0.22)) / 0.2)) : 0;
          return <div key={i} style={{opacity: pre, transform: `translateY(${(1 - pre) * 40}px)`}}><Person on={on} s={120} /></div>;
        })}
      </div>
      <div style={{position: "absolute", left: 0, right: 0, top: 1195, textAlign: "center", opacity: cap, transform: `translateY(${(1 - cap) * 24}px)`}}>
        <div style={{color: YEL, fontWeight: 900, fontSize: 56}}>4,4 млн из 9,3 млн</div>
        <div style={{color: "#fff", fontWeight: 800, fontSize: 46, marginTop: 6}}>работающих</div>
      </div>
    </Wrap>
  );
};

// ---------------------------------------------------------------- 2. 3D street: signs glow, then go out
const SIGNS = [
  {txt: "МАГАЗИН", col: "#ff9f1c", x: -1.05, y: 2.2, z: 0, on: 0.30, off: 2.45},
  {txt: "КАФЕ", col: "#2ec4b6", x: 1.05, y: 2.9, z: -1.7, on: 0.50, off: 2.65},
  {txt: "РЕСТОРАН", col: "#ff4d6d", x: -1.05, y: 3.6, z: -3.4, on: 0.70, off: 2.85},
  {txt: "ТЦ", col: "#7b8cff", x: 1.05, y: 4.3, z: -5.1, on: 0.90, off: 3.05},
  {txt: "АПТЕКА", col: "#5fd35f", x: -1.05, y: 5.0, z: -6.8, on: 1.10, off: 3.20},
];
const level = (t: number, on: number, off: number) => {
  let b = sm(on, on + 0.18, t) * (0.85 + 0.15 * Math.sin(t * 40 + on * 9));
  if (t > on && t < on + 0.18) b *= 0.5 + 0.5 * rnd(Math.floor(t * 30) + on * 7);
  const o = 1 - sm(off, off + 0.22, t);
  if (t > off && t < off + 0.22) b *= 0.4 + 0.6 * rnd(Math.floor(t * 30) + off * 5);
  return Math.max(0, b * o);
};
const SW = 640, SH = 200;
const halo = (() => {const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d")!; const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);})();
const Sign: React.FC<{s: typeof SIGNS[0]; b: number}> = ({s, b}) => {
  const cv = useMemo(() => {const c = document.createElement("canvas"); c.width = SW; c.height = SH; return c;}, []);
  const tex = useMemo(() => {const x = new THREE.CanvasTexture(cv); x.colorSpace = THREE.SRGBColorSpace; return x;}, [cv]);
  const g = cv.getContext("2d")!;
  const mix = (a: number, bb: number) => Math.round(a + (bb - a) * b);
  const col = new THREE.Color(s.col);
  g.fillStyle = `rgb(${mix(18, Math.round(col.r * 255 * 0.28))},${mix(20, Math.round(col.g * 255 * 0.28))},${mix(26, Math.round(col.b * 255 * 0.28))})`; g.fillRect(0, 0, SW, SH);
  g.strokeStyle = b > 0.05 ? s.col : "#2a2d36"; g.globalAlpha = 0.35 + 0.65 * b; g.lineWidth = 10; g.strokeRect(8, 8, SW - 16, SH - 16); g.globalAlpha = 1;
  g.font = "900 120px Inter"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = b > 0.05 ? `rgba(255,255,255,${0.35 + 0.65 * b})` : "#2d313b";
  if (b > 0.05) {g.shadowColor = s.col; g.shadowBlur = 40 * b;}
  let fs = 120; g.font = `900 ${fs}px Inter`; while (g.measureText(s.txt).width > SW - 70) {fs -= 6; g.font = `900 ${fs}px Inter`;}
  g.fillText(s.txt, SW / 2, SH / 2 + 6); g.shadowBlur = 0;
  tex.needsUpdate = true;
  return (
    <group position={[s.x, s.y, s.z]}>
      <mesh><planeGeometry args={[1.6, 0.5]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
      <mesh position={[0, 0, -0.05]}><planeGeometry args={[4.2, 2.6]} /><meshBasicMaterial map={halo} color={s.col} transparent opacity={0.55 * b} depthWrite={false} blending={THREE.AdditiveBlending} /></mesh>
      <mesh position={[0, -0.78, -0.03]}><boxGeometry args={[1.9, 1.1, 0.06]} /><meshStandardMaterial color="#1a1f2b" /></mesh>
      {[-0.6, 0, 0.6].map((wx, i) => (
        <mesh key={i} position={[wx, -0.78, 0.01]}><planeGeometry args={[0.42, 0.7]} /><meshBasicMaterial color={s.col} transparent opacity={0.08 + 0.8 * b * (0.8 + 0.2 * rnd(i + s.x * 3))} /></mesh>
      ))}
    </group>
  );
};
export const Street3D: React.FC = () => {
  const f = useCurrentFrame(); const {fps} = useVideoConfig(); const t = f / fps;
  const camZ = 9.4 - 1.4 * (t / 3.5);
  const lit = SIGNS.reduce((a, s) => a + level(t, s.on, s.off), 0) / SIGNS.length;
  return (
    <Wrap bg={`radial-gradient(ellipse at 50% 50%, rgba(60,70,120,${0.15 + 0.4 * lit}) 0%, rgba(8,10,16,0) 65%), #07090e`}>
      <ThreeCanvas width={1080} height={1920} camera={{fov: 50, position: [0, 3.2, camZ], near: 0.1, far: 60}} onCreated={({camera}) => camera.lookAt(0, 3.4, -8)} style={{position: "absolute", inset: 0}}>
        <ambientLight intensity={0.6} />
        <directionalLight position={[3, 5, 6]} intensity={0.8} />
        <fog attach="fog" args={["#07090e", 8, 24]} />
        {SIGNS.map((s, i) => <Sign key={i} s={s} b={level(t, s.on, s.off)} />)}
      </ThreeCanvas>
    </Wrap>
  );
};
