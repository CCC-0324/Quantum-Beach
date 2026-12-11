// ═══════════════════════════════════════════════════════════════════════════
// geometry/shell.js — 貝殼三種造型 + 碎片刀（v1.1 § 07）
// ───────────────────────────────────────────────────────────────────────────
// variant（沿用 v1.1 buildShellObjects 註解）：0 = 螺旋、1 = 扇貝、2 = 蛤蜊
// ‧ 尺寸：長邊約 1（實際大小由 instance 縮放），底面貼齊 y=0。
// ‧ 頂點色是淡色底（奶白 / 淡粉 / 淡桃），珠光由材質的 TSL 節點疊加（見 ../materials.js）。
// ‧ 碎片刀：一片彎曲的尖銳三角碎殼，isSharp（磨利過）更細長。
// ═══════════════════════════════════════════════════════════════════════════
import { Vector3 } from 'three/webgpu';
import { mulberry32, noise3, smoothstep } from '../lib/rng.js';
import { MeshBuilder, addTriFacing, rgb, mixRgb, sitOnGround } from '../lib/geo.js';

export const SHELL_VARIANTS = 3;

// ── 0：螺旋（法螺 / 蛾螺）──────────────────────────────────────────────────
// Raup 式捲管模型：生成截面（橢圓）沿對數螺旋繞螺軸成長，每圈放大 W 倍並沿軸下移。
// 肩部有一圈瘤突、表面有螺肋與生長紋；開口內側是淡桃粉色，略凹。
// 最後把螺軸放倒成水平（v1.1：螺塔朝左上、開口朝右的橫臥姿勢），底面貼齊 y=0。
function spiralShell() {
  const mb = new MeshBuilder();
  const TURNS = 5.4;
  const W = 1.62;                          // 每圈放大倍率
  const k = Math.log(W) / (Math.PI * 2);
  const thetaMax = TURNS * Math.PI * 2;
  const U = 160, V = 18;
  const D = 0.5;                           // 截面中心到螺軸的距離（相對）
  const T = 1.72;                          // 每單位成長沿螺軸下移
  const AR = 0.47, AA = 0.6;               // 截面半徑：徑向 / 軸向（略長的橢圓）
  const base = rgb(0xf1e0c0), band = rgb(0xc8915e), flame = rgb(0xd9ab7c), apexC = rgb(0xa86f4a);
  const lipC = rgb(0xf6e7d2), inner = rgb(0xf0b7a0), innerDeep = rgb(0xd98d7a);
  const grid = [], nrm = [];
  const s0 = Math.exp(-k * thetaMax);
  for (let i = 0; i <= U; i++) {
    const th = (i / U) * thetaMax;
    const s = Math.exp(k * (th - thetaMax));          // 末端 = 1
    const ct = Math.cos(th), st = Math.sin(th);
    const cx = D * s * ct, cy = -T * s, cz = D * s * st;
    const tEnd = th / thetaMax;
    const flare = 1 + 0.16 * smoothstep(0.965, 1, tEnd);  // 開口外唇微張
    const row = [], nr = [];
    for (let j = 0; j <= V; j++) {
      const ph = (j / V) * Math.PI * 2;                  // 0 = 朝外、π/2 = 朝螺塔（+Y）
      const cp = Math.cos(ph), sp = Math.sin(ph);
      // 肩部（朝外偏上）一圈瘤突 + 螺肋 + 生長紋
      const shoulder = Math.exp(-Math.pow((ph - 0.75) / 0.32, 2));
      const knob = Math.pow(Math.max(0, Math.sin(th * 4.5)), 3) * shoulder * 0.2;
      const cord = Math.pow(Math.abs(Math.sin(ph * 7)), 4) * 0.035;
      const growth = Math.sin(th * 22) * 0.012;
      const m = (1 + knob + cord + growth) * flare;
      const ox = cp * AR * m, oy = sp * AA * m;
      const vx = cx + s * ox * ct, vy = cy + s * oy, vz = cz + s * ox * st;
      // 顏色：底色 + 螺帶（固定 φ）+ 火焰狀縱紋 + 螺塔尖較深
      const bandK = Math.pow(Math.max(0, Math.sin(ph * 3 + 0.6)), 10) * 0.75;
      const flameK = smoothstep(0.55, 0.95, Math.sin(th * 3.2 + ph * 1.3 + noise3(ct, st, ph, 5) * 1.5)) * 0.5;
      let c = mixRgb(base, flame, flameK);
      c = mixRgb(c, band, bandK);
      c = mixRgb(c, base, knob * 2.5);                       // 瘤突頂端被磨白
      c = mixRgb(c, apexC, 1 - smoothstep(0.0, 0.35, tEnd));
      c = mixRgb(c, lipC, smoothstep(0.975, 1, tEnd));
      row.push(mb.vertex(vx, vy, vz, c));
      nr.push(new Vector3(cp * AA * ct, sp * AR, cp * AA * st).normalize());
    }
    grid.push(row); nrm.push(nr);
  }
  const _n = new Vector3();
  for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
    const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
    _n.copy(nrm[i][j]).add(nrm[i + 1][j + 1]);
    addTriFacing(mb, a, b, c, _n); addTriFacing(mb, a, c, d, _n);
  }
  // 開口：微凹的淡桃色內壁（朝成長方向）
  {
    const th = thetaMax, ct = Math.cos(th), st = Math.sin(th);
    const tang = new Vector3(-st * D + k * D * ct, -T * k, ct * D + k * D * st).normalize();
    const ring = grid[U];
    const P = mb.pos;
    const cen = new Vector3();
    for (let j = 0; j < V; j++) cen.add(new Vector3(P[ring[j] * 3], P[ring[j] * 3 + 1], P[ring[j] * 3 + 2]));
    cen.multiplyScalar(1 / V);
    const inRing = [];
    for (let j = 0; j <= V; j++) {
      const p = new Vector3(P[ring[j] * 3], P[ring[j] * 3 + 1], P[ring[j] * 3 + 2]);
      const q = p.lerp(cen, 0.12).addScaledVector(tang, -0.03);
      inRing.push(mb.vertex(q.x, q.y, q.z, inner));
    }
    const deep = cen.clone().addScaledVector(tang, -0.32);
    const dc = mb.vertex(deep.x, deep.y, deep.z, innerDeep);
    for (let j = 0; j < V; j++) {
      addTriFacing(mb, ring[j], ring[j + 1], inRing[j + 1], tang); addTriFacing(mb, ring[j], inRing[j + 1], inRing[j], tang);
      addTriFacing(mb, inRing[j], inRing[j + 1], dc, tang);
    }
  }
  // 螺塔尖：封口
  {
    const ring = grid[0], P = mb.pos;
    const tip = new Vector3(0, -T * s0 + 0.04 * s0, 0);
    const tc = mb.vertex(tip.x, tip.y + 0.06 * s0, tip.z, apexC);
    const up = new Vector3(0, 1, 0);
    for (let j = 0; j < V; j++) addTriFacing(mb, ring[j], ring[j + 1], tc, up);
    void P;
  }
  const geom = mb.build({ computeNormals: true });
  // 放倒：螺軸（+Y = 螺塔）轉到 −X 略上揚，開口朝 +Z 側上方
  geom.rotateY(-0.35);
  geom.rotateZ(Math.PI / 2 - 0.22);
  geom.rotateX(-0.25);
  normalizeSize(geom, 1.0);
  return sitOnGround(geom);
}

// ── 1：扇貝（放射肋 + 鉸合部兩耳）──────────────────────────────────────────
function scallopShell() {
  const mb = new MeshBuilder();
  const RIBS = 15;
  const NA = 90, NR = 14;
  const SPAN = Math.PI * 0.82;          // 扇形張角
  const top = rgb(0xf6c7b4), rim = rgb(0xe89a86), light = rgb(0xfbe6da), under = rgb(0xf4dccd);
  const outline = (phi) => 1 - 0.06 * Math.pow(Math.abs(phi) / (SPAN / 2), 3);
  const ribH = (phi) => {
    const x = (phi / SPAN + 0.5) * RIBS;
    return Math.pow(Math.abs(Math.sin(x * Math.PI)), 0.7);
  };
  const topIds = [], botIds = [];
  for (let i = 0; i <= NA; i++) {
    const phi = -SPAN / 2 + (i / NA) * SPAN;
    const rowT = [], rowB = [];
    for (let j = 0; j <= NR; j++) {
      const r = (j / NR) * outline(phi);
      // 鉸合點在原點，殼體往 +Z 張開
      const px = Math.sin(phi) * r;
      const pz = Math.cos(phi) * r - 0.5;
      const dome = 0.2 * Math.sin(Math.min(1, r) * Math.PI * 0.85) * (1 - 0.2 * Math.abs(phi));
      const rib = ribH(phi) * 0.045 * smoothstep(0.1, 0.5, r);
      const scallop = j === NR ? 0.02 * ribH(phi) : 0; // 邊緣波浪
      const py = dome + rib + 0.012 + scallop;
      const growth = Math.pow(Math.abs(Math.sin(r * 22)), 10);
      let c = mixRgb(light, top, smoothstep(0.1, 0.9, r));
      c = mixRgb(c, rim, ribH(phi) * 0.35 * smoothstep(0.3, 1, r));
      c = mixRgb(c, light, growth * 0.5);
      rowT.push(mb.vertex(px, py, pz, c));
      rowB.push(mb.vertex(px, 0.005 + dome * 0.18, pz, under));
    }
    topIds.push(rowT); botIds.push(rowB);
  }
  for (let i = 0; i < NA; i++) for (let j = 0; j < NR; j++) {
    addTriFacing(mb, topIds[i][j], topIds[i + 1][j], topIds[i + 1][j + 1], UP);
    addTriFacing(mb, topIds[i][j], topIds[i + 1][j + 1], topIds[i][j + 1], UP);
    addTriFacing(mb, botIds[i][j], botIds[i + 1][j + 1], botIds[i + 1][j], DOWN);
    addTriFacing(mb, botIds[i][j], botIds[i][j + 1], botIds[i + 1][j + 1], DOWN);
  }
  // 外緣側壁
  for (let i = 0; i < NA; i++) {
    const a = topIds[i][NR], b = topIds[i + 1][NR], c = botIds[i + 1][NR], d = botIds[i][NR];
    const phi = -SPAN / 2 + ((i + 0.5) / NA) * SPAN;
    const out = new Vector3(Math.sin(phi), 0, Math.cos(phi));
    addTriFacing(mb, a, b, c, out); addTriFacing(mb, a, c, d, out);
  }
  // 兩耳（鉸合部的小三角翼）
  for (const sgn of [-1, 1]) {
    const e0 = new Vector3(0, 0.03, -0.5);
    const e1 = new Vector3(sgn * 0.26, 0.025, -0.52);
    const e2 = new Vector3(sgn * 0.22, 0.03, -0.36);
    const ids = [e0, e1, e2].map((p) => mb.vertex(p.x, p.y, p.z, rim));
    addTriFacing(mb, ids[0], ids[1], ids[2], UP);
    const idsB = [e0, e1, e2].map((p) => mb.vertex(p.x, 0.004, p.z, under));
    addTriFacing(mb, idsB[0], idsB[1], idsB[2], DOWN);
  }
  const geom = mb.build();
  normalizeSize(geom, 1.0);
  return sitOnGround(geom);
}

// ── 2：蛤蜊（圓三角殼 + 同心生長紋）────────────────────────────────────────
function clamShell() {
  const mb = new MeshBuilder();
  const NA = 64, NR = 16;
  const base = rgb(0xf3e7ef), ring = rgb(0xc4a9cc), ray = rgb(0xd9c3dc), umboC = rgb(0xa98bb4), under = rgb(0xf6eef4);
  const lip = rgb(0xfbf5f8);
  // 圓三角輪廓（以殼中心為極座標原點；−Z 為鉸合端、略尖）
  const outline = (a) => {
    const c = Math.cos(a), s = Math.sin(a);
    const r = 0.5 * (1 + 0.08 * c - 0.16 * Math.pow(Math.max(0, -c), 2.2)) * (1 + 0.03 * s);
    return [s * r * 1.12, c * r];
  };
  const U = [0.0, -0.29];                   // 殼頂（umbo）靠近鉸合端（須在輪廓內）
  const H = 0.27;                           // 殼頂高度
  const topIds = [], botIds = [];
  for (let i = 0; i <= NA; i++) {
    const a = (i / NA) * Math.PI * 2;
    const O = outline(a);
    const rowT = [], rowB = [];
    for (let j = 0; j <= NR; j++) {
      const r = j / NR;
      const px = U[0] + (O[0] - U[0]) * r;
      const pz = U[1] + (O[1] - U[1]) * r;
      // 圓頂：殼頂最高，往外緣降到 0；鉸合端那側較陡
      const dome = H * Math.pow(Math.max(0, 1 - r * r), 0.75) + 0.008;
      // 同心生長紋（以殼頂為圓心），帶一點不規則
      const gr = r * 7 + noise3(Math.cos(a) * 1.5, Math.sin(a) * 1.5, r * 3, 41) * 0.5;
      const growth = Math.pow(Math.abs(Math.sin(gr * Math.PI)), 6);
      const rays = Math.pow(Math.abs(Math.sin(a * 9)), 8) * smoothstep(0.2, 0.7, r);
      const py = dome + growth * 0.007 * r;
      let c = mixRgb(base, ray, rays * 0.5);
      c = mixRgb(c, ring, growth * 0.6 * smoothstep(0.05, 0.3, r));
      c = mixRgb(c, umboC, 1 - smoothstep(0, 0.22, r));
      c = mixRgb(c, lip, smoothstep(0.93, 1, r));
      rowT.push(mb.vertex(px, py, pz, c));
      rowB.push(mb.vertex(px, 0.004, pz, under));
    }
    topIds.push(rowT); botIds.push(rowB);
  }
  for (let i = 0; i < NA; i++) for (let j = 0; j < NR; j++) {
    addTriFacing(mb, topIds[i][j], topIds[i + 1][j], topIds[i + 1][j + 1], UP);
    addTriFacing(mb, topIds[i][j], topIds[i + 1][j + 1], topIds[i][j + 1], UP);
    addTriFacing(mb, botIds[i][j], botIds[i + 1][j + 1], botIds[i + 1][j], DOWN);
    addTriFacing(mb, botIds[i][j], botIds[i][j + 1], botIds[i + 1][j + 1], DOWN);
  }
  for (let i = 0; i < NA; i++) {
    const a = ((i + 0.5) / NA) * Math.PI * 2;
    const out = new Vector3(Math.sin(a), 0, Math.cos(a));
    const A = topIds[i][NR], B = topIds[i + 1][NR], C = botIds[i + 1][NR], D = botIds[i][NR];
    addTriFacing(mb, A, B, C, out); addTriFacing(mb, A, C, D, out);
  }
  const geom = mb.build();
  normalizeSize(geom, 0.9);
  return sitOnGround(geom);
}

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);

/** 把幾何的水平最長邊縮放到 size，並把中心移到原點（XZ） */
function normalizeSize(geom, size) {
  geom.computeBoundingBox();
  const b = geom.boundingBox;
  const w = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
  const s = size / w;
  geom.translate(-(b.min.x + b.max.x) / 2, 0, -(b.min.z + b.max.z) / 2);
  geom.scale(s, s, s);
  return geom;
}

/** @param {number} variant 0 螺旋、1 扇貝、2 蛤蜊 */
export function createShellGeometry(variant) {
  const v = ((variant % SHELL_VARIANTS) + SHELL_VARIANTS) % SHELL_VARIANTS;
  if (v === 0) return spiralShell();
  if (v === 1) return scallopShell();
  return clamShell();
}

// ── 碎片刀 ───────────────────────────────────────────────────────────────
/**
 * 一片彎曲的尖銳三角碎殼（有厚度），尖端朝 +X。
 * @param {boolean} sharp v1.1 isSharp：磨利後更細長
 */
export function createShardGeometry(sharp = false) {
  const rand = mulberry32(sharp ? 9091 : 3037);
  const mb = new MeshBuilder();
  // 三角形三個角（XZ 平面）：A 尖端、B/C 斷裂端（v1.1：鈍片近直角三角、磨利的是細長刀片）
  const A = sharp ? [0.64, 0.0] : [0.46, 0.04];
  const B = sharp ? [-0.36, 0.12] : [-0.3, 0.36];
  const C = sharp ? [-0.3, -0.1] : [-0.26, -0.3];
  const N = 14; // 細分
  const outer = rgb(0xe2d5ae), growthC = rgb(0xb59a68), ribC = rgb(0xcdb98a), nacre = rgb(0xf7f0ea);
  const nacreTint = rgb(0xe9dcef), edge = rgb(0x8a7040);
  const cup = sharp ? 0.9 : 0.75;   // 橫向凹弧（殼的弧度）
  const thick = 0.022;
  // 生長紋的圓心：在斷裂邊外側（原本殼頂的方向）
  const G = [(B[0] + C[0]) / 2 - 0.55, (B[1] + C[1]) / 2 + 0.1];
  const key = (i, j) => i * (N + 1) + j;
  const P = [];
  // 側向軸（垂直於 A 與 BC 中點連線），供凹弧使用
  const mid = [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2];
  const ax = [A[0] - mid[0], A[1] - mid[1]];
  const al = Math.hypot(ax[0], ax[1]);
  const side = [-ax[1] / al, ax[0] / al];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) {
    const u = i / N, v = j / N, w = 1 - u - v;
    let x = A[0] * u + B[0] * v + C[0] * w;
    let z = A[1] * u + B[1] * v + C[1] * w;
    // 斷裂邊（u=0）明顯鋸齒、另兩邊輕微不規則
    if (u < 1e-6) { x += (rand() - 0.5) * 0.07; z += (rand() - 0.5) * 0.03; }
    else if (v < 1e-6 || w < 1e-6) { const d = (rand() - 0.5) * 0.012; x += side[0] * d; z += side[1] * d; }
    const sd = (x - mid[0]) * side[0] + (z - mid[1]) * side[1];
    const y = cup * (0.03 - sd * sd) * 0.9 + 0.025 + u * 0.015;
    P[key(i, j)] = [x, y, z];
  }
  const top = [], bot = [];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) {
    const [x, y, z] = P[key(i, j)];
    const gd = Math.hypot(x - G[0], z - G[1]);
    const growth = Math.pow(Math.abs(Math.sin(gd * 38 + noise3(x * 6, z * 6, 0, 7) * 0.6)), 10);
    const ang = Math.atan2(z - G[1], x - G[0]);
    const rib = Math.pow(Math.abs(Math.sin(ang * 26)), 6);
    let c = mixRgb(outer, ribC, rib * 0.45);
    c = mixRgb(c, growthC, growth * 0.55);
    top[key(i, j)] = mb.vertex(x, y + thick, z, c);
    bot[key(i, j)] = mb.vertex(x, y, z, mixRgb(nacre, nacreTint, 0.5 + 0.5 * Math.sin(x * 9 + z * 5)));
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < N - i; j++) {
    const a = key(i, j), b = key(i + 1, j), c = key(i, j + 1);
    addTriFacing(mb, top[a], top[b], top[c], UP);
    addTriFacing(mb, bot[a], bot[c], bot[b], DOWN);
    if (j < N - i - 1) {
      const d = key(i + 1, j + 1);
      addTriFacing(mb, top[b], top[d], top[c], UP);
      addTriFacing(mb, bot[b], bot[c], bot[d], DOWN);
    }
  }
  // 三條邊的側壁（v1.1 描邊色）
  const edges = [];
  for (let k = 0; k < N; k++) edges.push([key(k, 0), key(k + 1, 0)]);            // v=0：A-C 邊
  for (let k = 0; k < N; k++) edges.push([key(N - k, k), key(N - k - 1, k + 1)]); // w=0：A-B 邊
  for (let k = 0; k < N; k++) edges.push([key(0, N - k), key(0, N - k - 1)]);     // u=0：B-C 斷裂邊
  const cen = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
  for (const [p, q] of edges) {
    const pp = P[p], qq = P[q];
    const m2 = [(pp[0] + qq[0]) / 2, (pp[2] + qq[2]) / 2];
    const out = new Vector3(m2[0] - cen[0], 0, m2[1] - cen[1]).normalize();
    const a = mb.vertex(pp[0], pp[1] + thick, pp[2], edge);
    const b = mb.vertex(qq[0], qq[1] + thick, qq[2], edge);
    const c = mb.vertex(qq[0], qq[1], qq[2], edge);
    const d = mb.vertex(pp[0], pp[1], pp[2], edge);
    addTriFacing(mb, a, b, c, out); addTriFacing(mb, a, c, d, out);
  }
  const geom = mb.build();
  return sitOnGround(geom);
}
