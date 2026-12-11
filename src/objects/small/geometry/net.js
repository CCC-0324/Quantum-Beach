// ═══════════════════════════════════════════════════════════════════════════
// geometry/net.js — 拋網（v1.1 § 08b drawNetMesh）
// ───────────────────────────────────────────────────────────────────────────
// ‧ 單位圓盤：半徑 1、躺在 XZ 平面（y ≈ 0）。中心為收束結，外緣是較粗的鉛繩 + 配重。
// ‧ 放射網線 × 同心網圈組成網眼（v1.1 是 8 條放射線 + 3 圈；3D 加密成 24 × 7）。
// ‧ 另外輸出 aNet 屬性（vec3）：x = 靜止半徑 r（0..1）、y = 角度 θ、z = 種類
//   （0 = 網線、1 = 鉛繩、2 = 配重、3 = 中心結），讓 TSL 頂點動畫可以
//   「收束 → 展開」「攤平」「沉入水中」而不用重建幾何（見 ../materials.js netPositionNode）。
// ═══════════════════════════════════════════════════════════════════════════
import { Float32BufferAttribute, CatmullRomCurve3, Vector3, IcosahedronGeometry, CylinderGeometry, Matrix4, Quaternion } from 'three/webgpu';
import { mulberry32 } from '../lib/rng.js';
import { MeshBuilder, addTube, rgb, mixRgb } from '../lib/geo.js';

const FIBER = rgb(0xc89e5c);
const FIBER_DARK = rgb(0x7a5428);
const ROPE = rgb(0x6b4520);
const WEIGHT = rgb(0x6d6660);
const WEIGHT_DARK = rgb(0x4d4743);
const KNOT = rgb(0x96693a);

export const NET_RADIALS = 24;
export const NET_RINGS = 7;

/**
 * @param {{ radials?: number, rings?: number, lineRadius?: number }} [opt]
 */
export function createNetGeometry(opt = {}) {
  const RADIALS = opt.radials ?? NET_RADIALS;
  const RINGS = opt.rings ?? NET_RINGS;
  const lr = opt.lineRadius ?? 0.011;
  const rand = mulberry32(5501);
  const mb = new MeshBuilder();
  const kinds = []; // 每個頂點的種類（對應 mb 頂點順序）
  const pushKind = (k, fromCount) => { while (kinds.length < mb.vertexCount) kinds.push(k); };

  const jitter = [];
  for (let i = 0; i < RADIALS; i++) jitter.push((rand() - 0.5) * 0.04);
  const ringR = [];
  for (let k = 1; k <= RINGS; k++) ringR.push(0.1 + 0.9 * Math.pow(k / RINGS, 0.92));

  // 放射網線（中心 → 外緣）
  for (let i = 0; i < RADIALS; i++) {
    const th = (i / RADIALS) * Math.PI * 2 + jitter[i];
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const r = 0.06 + (k / 6) * 0.94;
      pts.push(new Vector3(Math.cos(th) * r, 0, Math.sin(th) * r));
    }
    const shade = 0.85 + rand() * 0.25;
    addTube(mb, new CatmullRomCurve3(pts), {
      segments: 14, radial: 3, radius: () => lr,
      color: (t) => mixRgb(FIBER_DARK, FIBER, 0.55 + 0.45 * t).map((c) => c * shade),
    });
    pushKind(0);
  }
  // 同心網圈（在放射線之間略微下垂成網眼）
  ringR.forEach((R, k) => {
    const N = RADIALS * 6;
    const pts = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      const between = Math.abs(Math.sin((th * RADIALS) / 2)); // 0 在放射線上、1 在中間
      const r = R - between * 0.025 * R;                        // 往內垂一點 → 菱形網眼
      pts.push(new Vector3(Math.cos(th) * r, 0, Math.sin(th) * r));
    }
    const isRim = k === RINGS - 1;
    addTube(mb, new CatmullRomCurve3(pts, true), {
      segments: N, radial: isRim ? 5 : 3,
      radius: () => (isRim ? lr * 2.1 : lr * 0.9),
      color: (t) => (isRim ? ROPE : FIBER.map((c) => c * (0.9 + 0.12 * Math.sin(t * 50 + k)))),
    });
    pushKind(isRim ? 1 : 0);
  });

  // 外緣配重（每兩條放射線一顆，小圓柱鉛塊）
  const cyl = new CylinderGeometry(1, 1, 1, 8, 1);
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < RADIALS; i++) {
    const th = ((i + 0.5) / RADIALS) * Math.PI * 2;
    const R = ringR[RINGS - 1] * 1.005;
    const p = new Vector3(Math.cos(th) * R, 0, Math.sin(th) * R);
    const tan = new Vector3(-Math.sin(th), 0, Math.cos(th));
    q.setFromUnitVectors(up, tan);
    const m = new Matrix4().compose(p, q, new Vector3(0.028, 0.07, 0.028));
    mb.addGeometry(cyl, { matrix: m, color: (pp, idx) => (idx % 2 ? WEIGHT : WEIGHT_DARK) });
    pushKind(2);
  }
  cyl.dispose();

  // 中心結（收網繩的牛角環）
  const knot = new IcosahedronGeometry(1, 1);
  mb.addGeometry(knot, { matrix: new Matrix4().compose(new Vector3(0, 0.01, 0), new Quaternion(), new Vector3(0.075, 0.04, 0.075)), color: KNOT });
  pushKind(3);
  knot.dispose();

  const g = mb.build();
  // aNet：靜止半徑、角度、種類
  const P = g.getAttribute('position');
  const a = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), z = P.getZ(i);
    a[i * 3] = Math.min(1.05, Math.hypot(x, z));
    a[i * 3 + 1] = Math.atan2(z, x);
    a[i * 3 + 2] = kinds[i] ?? 0;
  }
  g.setAttribute('aNet', new Float32BufferAttribute(a, 3));
  return g;
}
