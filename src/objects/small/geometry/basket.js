// ═══════════════════════════════════════════════════════════════════════════
// geometry/basket.js — 手工藤編網袋（v1.1 § 08 drawBasketObject）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 直立經條（stakes）＋ 一上一下穿過經條的緯條（weavers），列與列之間留空隙，
//   看得出網袋的鏤空與編織交錯。
// ‧ 粗糙、不對稱：經條歪斜、緯條高低不一、提把左長右短並打結（同 v1.1）。
// ‧ 袋裡塞了幾根柴枝與一團纖維（v1.1「凌亂柴火 / 求生物資」）。
// ‧ 高約 0.8（含提把），底面貼齊 y=0。
// ═══════════════════════════════════════════════════════════════════════════
import { CatmullRomCurve3, Vector3, IcosahedronGeometry, Matrix4, Quaternion, Euler } from 'three/webgpu';
import { mulberry32, noise3 } from '../lib/rng.js';
import { MeshBuilder, addTube, addFlatCap, rgb, sitOnGround } from '../lib/geo.js';

const DARK = rgb(0x5a3714);
const MID = rgb(0x8c5f2d);
const LIGHT = rgb(0xa5783c);
const PALE = rgb(0xbe9655);
const STICK = rgb(0x6b4524);
const STICK_END = rgb(0xd8bb87);

export function createBasketGeometry(seed = 1) {
  const rand = mulberry32(3301 + seed * 977);
  const mb = new MeshBuilder();
  const STAKES = 11;
  const H = 0.36;
  // 袋身輪廓：底窄、中間鼓、口略收，並帶不規則
  const profile = (h) => 0.13 + 0.12 * Math.sin(Math.min(1, h / H * 1.05) * Math.PI * 0.62) + 0.02 * h / H;
  const wobble = (th, h) => 1 + 0.07 * noise3(Math.cos(th) * 1.5, h * 4, Math.sin(th) * 1.5, 31);
  const surf = (th, h, inout = 0) => {
    const r = profile(h) * wobble(th, h) + inout;
    return new Vector3(Math.cos(th) * r, h, Math.sin(th) * r);
  };

  // 1. 經條：從袋底中心放射出去再往上，每根略歪
  const stakeTh = [];
  for (let s = 0; s < STAKES; s++) {
    const th = (s / STAKES) * Math.PI * 2 + (rand() - 0.5) * 0.18;
    stakeTh.push(th);
    const lean = (rand() - 0.5) * 0.12;
    const pts = [new Vector3(0, 0.012, 0)];
    for (let k = 1; k <= 6; k++) {
      const h = (k / 6) * (H + 0.025 + rand() * 0.02);
      const p = surf(th + lean * (h / H), h);
      if (k === 1) p.multiplyScalar(0.7).setY(0.02);
      pts.push(p);
    }
    const curve = new CatmullRomCurve3(pts);
    addTube(mb, curve, {
      segments: 14, radial: 4,
      radius: () => 0.011,
      color: (t) => (s % 3 === 0 ? DARK : MID).map((c) => c * (0.9 + t * 0.15)),
      capEnd: (ring, center, out) => addFlatCap(mb, ring, center, out, PALE),
    });
  }

  // 2. 緯條：每列一圈，相對經條一上一下（奇偶列相位相反），列間留空隙
  const ROWS = [0.05, 0.11, 0.18, 0.25, 0.32];
  ROWS.forEach((h0, row) => {
    const N = STAKES * 8;
    const pts = [];
    const hJit = (rand() - 0.5) * 0.02;
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      // 找最近的經條，決定在外或在內（一上一下）
      const fs = (th / (Math.PI * 2)) * STAKES;
      const phase = Math.cos(fs * Math.PI + row * Math.PI);
      const inout = phase * 0.013;
      const h = h0 + hJit + Math.sin(th * 2 + row) * 0.008;
      pts.push(surf(th, h, inout));
    }
    const curve = new CatmullRomCurve3(pts, true);
    const col = row % 2 ? LIGHT : PALE;
    addTube(mb, curve, {
      segments: N * 2, radial: 4,
      radius: (t) => 0.0095 * (1 + 0.25 * Math.sin(t * 37)),
      color: (t) => col.map((c) => c * (0.88 + 0.18 * Math.abs(Math.sin(t * 23)))),
    });
  });

  // 3. 袋口：兩股扭在一起的粗緣
  for (let strand = 0; strand < 2; strand++) {
    const N = 64;
    const pts = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      const tw = th * 9 + strand * Math.PI;
      const p = surf(th, H + 0.02 + Math.sin(tw) * 0.009, Math.cos(tw) * 0.009);
      pts.push(p);
    }
    addTube(mb, new CatmullRomCurve3(pts, true), {
      segments: 128, radial: 5, radius: () => 0.012,
      color: () => (strand ? DARK : MID),
    });
  }

  // 4. 提把：左長右短、歪歪扭扭（v1.1 的折線提把）
  const thL = Math.PI * 0.92, thR = -0.05;
  const pL = surf(thL, H + 0.01), pR = surf(thR, H + 0.01);
  const handlePts = [
    pL,
    new Vector3(pL.x * 1.15, H + 0.16, pL.z * 0.9 + 0.03),
    new Vector3(pL.x * 0.6, H + 0.33, 0.05),
    new Vector3(0.04, H + 0.36, -0.02),
    new Vector3(pR.x * 0.75, H + 0.2, pR.z - 0.02),
    pR,
  ];
  addTube(mb, new CatmullRomCurve3(handlePts), {
    segments: 40, radial: 6,
    radius: (t) => 0.016 * (1 + 0.2 * Math.sin(t * 31)),
    color: (t) => DARK.map((c) => c * (0.9 + 0.25 * Math.abs(Math.sin(t * 40)))),
  });
  // 提把纏繞的細繩
  {
    const curve = new CatmullRomCurve3(handlePts);
    const pts = [];
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const p = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      const side = new Vector3().crossVectors(tan, new Vector3(0, 0, 1)).normalize();
      const up = new Vector3().crossVectors(side, tan).normalize();
      const a = t * Math.PI * 2 * 9;
      pts.push(p.addScaledVector(side, Math.cos(a) * 0.017).addScaledVector(up, Math.sin(a) * 0.017));
    }
    addTube(mb, new CatmullRomCurve3(pts), { segments: 120, radial: 3, radius: () => 0.005, color: () => PALE });
  }
  // 結頭（提把與袋口交界）
  const knot = new IcosahedronGeometry(1, 1);
  for (const [p, s] of [[pL, 0.034], [pR, 0.028]]) {
    const m = new Matrix4().compose(p, randomQuat(rand), new Vector3(s, s * 0.8, s));
    mb.addGeometry(knot, { matrix: m, color: (q, i) => (i % 3 ? DARK : MID) });
  }
  knot.dispose();

  // 5. 內容物：幾根柴枝（斜插、露出袋口）
  const sticks = [
    [new Vector3(-0.1, 0.06, 0.02), new Vector3(0.16, H + 0.12, -0.05)],
    [new Vector3(0.06, 0.05, -0.08), new Vector3(-0.15, H + 0.08, 0.1)],
    [new Vector3(0.02, 0.05, 0.08), new Vector3(0.05, H + 0.15, 0.13)],
  ];
  for (const [a, b] of sticks) {
    const mid = a.clone().lerp(b, 0.5).add(new Vector3((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.03));
    addTube(mb, new CatmullRomCurve3([a, mid, b]), {
      segments: 6, radial: 5, radius: () => 0.016 + rand() * 0.002,
      color: (t, th) => STICK.map((c) => c * (0.85 + 0.25 * Math.abs(Math.sin(th * 3)))),
      capEnd: (ring, center, out) => addFlatCap(mb, ring, center, out, STICK_END),
    });
  }
  // 塞在袋口的一團纖維
  const tuft = new IcosahedronGeometry(1, 2);
  const tm = new Matrix4().compose(new Vector3(-0.02, H - 0.02, 0.0), randomQuat(rand), new Vector3(0.15, 0.06, 0.13));
  mb.addGeometry(tuft, { matrix: tm, color: (q, i) => [MID, LIGHT, PALE][i % 3] });
  tuft.dispose();

  return sitOnGround(mb.build());
}

function randomQuat(rand) {
  return new Quaternion().setFromEuler(new Euler(rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2));
}
