// ═══════════════════════════════════════════════════════════════════════════
// src/objects/structures/sandGeometry.js — 濕沙形體（沙堡各部件、沙城牆、崩塌沙塊）
// ───────────────────────────────────────────────────────────────────────────
// 全部用 SDF 描述再網格化（見 sdf.js），頂點色烘入濕沙的明暗：
//   ‧ 顆粒：每頂點亮度抖動＋稀疏深色/淺色沙粒
//   ‧ 壓模痕：塔身每隔一段的水平桶模溝紋（幾何凹陷＋顏色加深）
//   ‧ 邊緣微崩：碎形雜訊位移＋局部缺角（缺角處顏色偏乾、偏亮）
//   ‧ 濕度：越靠近地面越濕（偏深、偏暖），頂部偏乾
// 光照方向由場景燈光決定（M1 lighting.js：太陽從螢幕右上方），這裡不烘光影，
// 只烘「材質本身的顏色變化」，toon 光照與夜晚遮罩由 materials.js 處理。
//
// 所有 geometry 依 key 快取、共用；呼叫端不要 dispose 這些共用 geometry，
// 由 disposeSandGeometryCache() 統一釋放（View dispose 時呼叫）。
// 座標：原點 = 格子中心的地面（地形頂面），+Y 朝上，1u = 1 格。
// ═══════════════════════════════════════════════════════════════════════════
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  meshSDF, sdRoundBox, sdTaperCyl, sdEllipsoid, smin, ssub, fbm, vnoise, hash3,
  lin, mixRGB, clamp01, smoothstep,
} from './sdf.js';

// ── 尺寸（v1.1 drawCastleBody 的像素換算後，再依 3D 比例微調）────────────
// v1.1：主樓半寬 12px → 0.21 格、塔半寬 5.5px → 0.1 格、塔高 30px → 0.87u、
//       主樓高 22px → 0.64u、四角塔位於 (±0.30, ±0.30) 格。
export const CASTLE = Object.freeze({
  keepHalf: 0.22,     // 主樓半邊長
  keepTop: 0.64,      // 主樓頂（含城垛底）
  turretPos: 0.22,    // 四角塔中心 (±, ±)
  turretR0: 0.1,      // 塔底半徑
  turretR1: 0.085,    // 塔頂半徑
  turretTop: 0.84,    // 塔身頂
  donjonR: 0.13,      // 第 2 層圓塔
  donjonTop: 1.02,
  tier3R: 0.085,      // 第 4 級的第 3 層小塔
  tier3Top: 1.27,
  spireTop: 1.62,     // 第 5 級尖塔頂
  curtainHalf: 0.43,  // 第 3 級外圍矮牆（圓角方形）半邊長
  curtainH: 0.2,
});

/** 各等級包含的部件（geometry 依部件快取，可在等級之間共用） */
export const CASTLE_LEVEL_PARTS = Object.freeze({
  1: ['base', 'domes'],
  2: ['base', 'domes', 'donjon'],
  3: ['base', 'domes', 'donjon', 'curtain'],
  4: ['base', 'cones', 'donjon', 'tier3', 'curtain'],
  5: ['base', 'cones', 'donjon', 'tier3', 'spire', 'curtain', 'shells'],
});

/** 雷射模式的部件：第 5 級去掉尖塔（頂端改放量子裝置） */
export const LASER_PARTS = Object.freeze(['base', 'cones', 'donjon', 'tier3', 'pedestal', 'curtain', 'shells']);

/** 各等級的旗子位置（局部座標，旗桿底部）與大小倍率 */
export function castleFlagSpots(level) {
  const C = CASTLE;
  const cone = C.turretTop + 0.24; // 尖頂（滴落式）頂端
  const t = C.turretPos;
  const out = [];
  if (level === 2 || level === 3) out.push({ x: 0, y: C.donjonTop - 0.02, z: 0, s: 1.0 });
  if (level >= 3) out.push({ x: t, y: level >= 4 ? cone - 0.03 : C.turretTop + 0.06, z: t, s: 0.75 });
  if (level >= 4) {
    out.push({ x: 0, y: level >= 5 ? C.spireTop - 0.03 : C.tier3Top - 0.02, z: 0, s: level >= 5 ? 1.35 : 1.0 });
    out.push({ x: t, y: cone - 0.03, z: -t, s: 0.75 });
  }
  if (level >= 5) {
    out.push({ x: -t, y: cone - 0.03, z: t, s: 0.75 });
    out.push({ x: -t, y: cone - 0.03, z: -t, s: 0.75 });
  }
  return out;
}

/** 沙堡各等級的總高（給光芒、雷射起點等定位用） */
export function castleHeight(level) {
  if (level >= 5) return CASTLE.spireTop;
  if (level >= 4) return CASTLE.tier3Top;
  if (level >= 2) return CASTLE.donjonTop;
  return CASTLE.turretTop + 0.08;
}

// ── 濕沙配色（以 v1.1 沙地 #f5dfa0 / #d4aa6a 為基礎，偏濕、偏暖）──────────
const SAND = {
  wet: lin('#cfb07a'),
  damp: lin('#e2c890'),
  dry: lin('#f1dba4'),
  groove: lin('#b99a66'),
  grainDark: lin('#a98a58'),
  grainLight: lin('#fbefcc'),
  chip: lin('#f6e6b8'),
  shellA: lin('#f4d9d2'),
  shellB: lin('#e8b8a8'),
  pebble: lin('#9c9387'),
};

/**
 * 濕沙頂點色。groove(x,y,z) 回傳 0..1 的壓模溝深度；chip 為缺角強度。
 * @returns {(x,y,z,nx,ny,nz,out)=>number[]}
 */
function sandColorFn({ groove = null, chip = null, wetTop = 0.35, seed = 0 } = {}) {
  const tmp = [0, 0, 0];
  return (x, y, z, nx, ny, nz, out) => {
    // 濕度：地面附近最濕，加上大片的濕斑雜訊
    const patch = vnoise(x * 5.3, y * 5.3, z * 5.3, seed + 7) * 0.18;
    const dry = clamp01(smoothstep(0.0, wetTop, y) + patch + (ny > 0.75 ? 0.12 : 0));
    mixRGB(SAND.wet, SAND.damp, clamp01(dry * 1.6), tmp);
    mixRGB(tmp, SAND.dry, clamp01((dry - 0.55) * 2.2), out);
    // 壓模溝
    if (groove) {
      const g = groove(x, y, z);
      if (g > 0) mixRGB(out, SAND.groove, g * 0.55, out);
    }
    // 缺角：剛崩落處較乾、較亮
    if (chip) {
      const c = chip(x, y, z);
      if (c > 0) mixRGB(out, SAND.chip, clamp01(c * 2.5), out);
    }
    // 顆粒：亮度抖動 + 稀疏深/淺沙粒
    const ix = Math.floor(x * 140), iy = Math.floor(y * 140), iz = Math.floor(z * 140);
    const j = hash3(ix, iy, iz, seed + 3);
    const k = 0.94 + j * 0.1;
    out[0] *= k; out[1] *= k; out[2] *= k;
    const sp = hash3(ix, iy, iz, seed + 11);
    if (sp > 0.965) mixRGB(out, SAND.grainDark, 0.55, out);
    else if (sp < 0.03) mixRGB(out, SAND.grainLight, 0.6, out);
    return out;
  };
}

// 壓模痕：桶模每 0.085u 一道溝（溝很窄，cos 的高次方）
const MOLD_PERIOD = 0.085;
function moldGroove(y, y0 = 0) {
  const c = Math.cos(((y - y0) / MOLD_PERIOD) * Math.PI * 2);
  const g = c > 0 ? c * c * c * c * c * c * c * c : 0; // ^8
  return g;
}
// 邊緣微崩：小幅碎形位移 + 局部缺角
function crumble(x, y, z, amp = 0.008, seed = 0) {
  return fbm(x * 16, y * 16, z * 16, 2, seed) * amp;
}
function chipAmount(x, y, z, seed = 0) {
  const n = vnoise(x * 21, y * 21, z * 21, seed + 51);
  return n > 0.45 ? (n - 0.45) * 0.06 : 0;
}

// ── 沙堡部件 SDF ──────────────────────────────────────────────────────────
const C = CASTLE;
const TURRETS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/** 只在「可能接近表面」時才算昂貴的雜訊，遠處直接回傳粗略距離 */
function withDetail(base, detail, margin = 0.05) {
  return (x, y, z) => {
    const d = base(x, y, z);
    if (d > margin || d < -margin) return d;
    return d + detail(x, y, z);
  };
}

function baseShapeRaw(x, y, z) {
  // 底座沙丘：壓扁的橢球，切掉地下
  let d = sdEllipsoid(x, y, z, 0, -0.04, 0, 0.47, 0.17, 0.47);
  // 主樓
  const keep = sdRoundBox(x, y, z, 0, C.keepTop / 2, 0, C.keepHalf, C.keepTop / 2, C.keepHalf, 0.03);
  d = smin(d, keep, 0.05);
  // 城垛：主樓頂上一圈女兒牆（往上加高 0.07，中間挖空）
  const parapet = sdRoundBox(x, y, z, 0, C.keepTop + 0.035, 0, C.keepHalf, 0.035, C.keepHalf, 0.015);
  d = smin(d, parapet, 0.012);
  d = ssub(d, sdRoundBox(x, y, z, 0, C.keepTop + 0.08, 0, C.keepHalf - 0.045, 0.09, C.keepHalf - 0.045, 0.01), 0.01);
  // 以下細節只在各自的高度範圍內計算（省時間）
  if (y > C.keepTop + 0.01) {
  // 城垛缺口（每面 2 個）
  for (const s of [-0.085, 0.085]) {
    for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const cx = ax ? ax * C.keepHalf : s, cz = az ? az * C.keepHalf : s;
      const n = sdRoundBox(x, y, z, cx, C.keepTop + 0.075, cz, ax ? 0.06 : 0.024, 0.035, az ? 0.06 : 0.024, 0.006);
      d = ssub(d, n, 0.006);
    }
  }
  }
  // 四角塔（上窄下寬，桶模堆成）
  for (const [sx, sz] of TURRETS) {
    const t = sdTaperCyl(x, y, z, sx * C.turretPos, -0.02, sz * C.turretPos, C.turretTop + 0.02, C.turretR0, C.turretR1, 0.02);
    d = smin(d, t, 0.03);
  }
  // 拱門（主樓 +X 受光面，同 v1.1 位置）
  if (y < 0.3 && x > 0.1) {
  const doorBox = Math.max(Math.abs(x - C.keepHalf) - 0.07, Math.abs(y - 0.08) - 0.13, Math.abs(z) - 0.048);
  const doorArch = Math.max(Math.hypot(y - 0.21, z) - 0.048, Math.abs(x - C.keepHalf) - 0.07);
  d = ssub(d, Math.min(doorBox, doorArch), 0.012);
  }
  // 窗（+Z 面）
  if (y > 0.33 && y < 0.53 && z > 0.1) {
  const win = Math.max(Math.abs(z - C.keepHalf) - 0.05, Math.abs(y - 0.42) - 0.05, Math.abs(x) - 0.028);
  const winArch = Math.max(Math.hypot(y - 0.47, x) - 0.028, Math.abs(z - C.keepHalf) - 0.05);
  d = ssub(d, Math.min(win, winArch), 0.008);
  }
  // 箭孔：每座塔朝 +X、+Z 各一道
  if (y > 0.49 && y < 0.63) for (const [sx, sz] of TURRETS) {
    const tx = sx * C.turretPos, tz = sz * C.turretPos;
    const r = (C.turretR0 + C.turretR1) / 2;
    const s1 = Math.max(Math.abs(x - (tx + r)) - 0.03, Math.abs(y - 0.56) - 0.05, Math.abs(z - tz) - 0.011);
    const s2 = Math.max(Math.abs(z - (tz + r)) - 0.03, Math.abs(y - 0.56) - 0.05, Math.abs(x - tx) - 0.011);
    d = ssub(d, Math.min(s1, s2), 0.004);
  }
  return Math.max(d, -0.02 - y); // 切掉地下
}
function baseGroove(x, y, z) {
  // 只有塔身與主樓垂直面有桶模溝
  if (y < 0.06 || y > C.turretTop - 0.02) return 0;
  return moldGroove(y, 0.02);
}

function domesRaw(x, y, z) {
  let d = Infinity;
  for (const [sx, sz] of TURRETS) {
    const cx = sx * C.turretPos, cz = sz * C.turretPos;
    // 手堆的桶狀頂：壓扁的半球＋一圈帽緣
    const dome = sdEllipsoid(x, y, z, cx, C.turretTop - 0.005, cz, C.turretR1 + 0.018, 0.075, C.turretR1 + 0.018);
    const rim = sdTaperCyl(x, y, z, cx, C.turretTop - 0.03, cz, 0.035, C.turretR1 + 0.022, C.turretR1 + 0.018, 0.01);
    d = Math.min(d, smin(dome, rim, 0.015));
  }
  return Math.max(d, C.turretTop - 0.04 - y);
}

/** 滴落式尖頂（drip castle）：疊幾顆越來越小的沙球再收成尖 */
function dripSpire(x, y, z, cx, y0, cz, r, h) {
  let d = sdTaperCyl(x, y, z, cx, y0, cz, h, r, r * 0.12, 0.004);
  const blobs = [[0.18, 1.0], [0.42, 0.78], [0.64, 0.56], [0.82, 0.36]];
  for (const [f, rf] of blobs) {
    d = smin(d, sdEllipsoid(x, y, z, cx, y0 + h * f, cz, r * rf * 1.05, r * rf * 0.7, r * rf * 1.05), r * 0.35);
  }
  return d;
}
function conesRaw(x, y, z) {
  let d = Infinity;
  for (const [sx, sz] of TURRETS) {
    const cx = sx * C.turretPos, cz = sz * C.turretPos;
    d = Math.min(d, dripSpire(x, y, z, cx, C.turretTop - 0.03, cz, C.turretR1 + 0.012, 0.27));
  }
  return Math.max(d, C.turretTop - 0.04 - y);
}

/** 圓塔＋頂端一圈城垛（n 個缺口） */
function crenTower(x, y, z, y0, top, r, notches, notchW) {
  let d = sdTaperCyl(x, y, z, 0, y0, 0, top - y0, r * 1.06, r, 0.018);
  // 頂部挖空成女兒牆
  d = ssub(d, sdTaperCyl(x, y, z, 0, top - 0.04, 0, 0.1, r - 0.032, r - 0.032, 0.004), 0.008);
  // 缺口
  const a = Math.atan2(z, x);
  const step = (Math.PI * 2) / notches;
  const an = Math.round(a / step) * step + step / 2;
  const ca = Math.cos(-an), sa = Math.sin(-an);
  const lx = x * ca - z * sa, lz = x * sa + z * ca;
  const notch = sdRoundBox(lx, y, lz, r, top, 0, 0.06, 0.03, notchW, 0.005);
  d = ssub(d, notch, 0.006);
  return d;
}
function donjonRaw(x, y, z) {
  return Math.max(crenTower(x, y, z, C.keepTop - 0.06, C.donjonTop, C.donjonR, 8, 0.022), C.keepTop - 0.08 - y);
}
function donjonGroove(x, y, z) {
  if (y < C.keepTop + 0.02 || y > C.donjonTop - 0.06) return 0;
  return moldGroove(y, C.keepTop);
}
function tier3Raw(x, y, z) {
  return Math.max(crenTower(x, y, z, C.donjonTop - 0.06, C.tier3Top, C.tier3R, 6, 0.017), C.donjonTop - 0.08 - y);
}
function tier3Groove(x, y, z) {
  if (y < C.donjonTop + 0.01 || y > C.tier3Top - 0.05) return 0;
  return moldGroove(y, C.donjonTop);
}
function spireRaw(x, y, z) {
  return Math.max(dripSpire(x, y, z, 0, C.tier3Top - 0.06, 0, 0.07, C.spireTop - C.tier3Top + 0.06), C.tier3Top - 0.08 - y);
}
function pedestalRaw(x, y, z) {
  // 雷射模式：第 3 層塔頂放一個低矮的圓台承接量子裝置
  const d = sdTaperCyl(x, y, z, 0, C.tier3Top - 0.06, 0, 0.1, 0.07, 0.055, 0.015);
  return Math.max(d, C.tier3Top - 0.08 - y);
}
function curtainRaw(x, y, z) {
  const H = C.curtainH, R = 0.13, half = C.curtainHalf;
  // 圓角方形的 2D 距離
  const qx = Math.abs(x) - half + R, qz = Math.abs(z) - half + R;
  const ring = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - R;
  let d = Math.max(Math.abs(ring) - 0.032, Math.abs(y - H / 2 + 0.02) - H / 2 - 0.02);
  // 上緣圓滑
  d = Math.max(d, y - H - 0.005 - (0.032 - Math.min(0.032, Math.abs(ring))) * 0.4);
  // 城垛缺口（沿各邊的週期）
  const s = Math.abs(x) > Math.abs(z) ? z : x;
  const notch = Math.max((0.35 - Math.cos((s / 0.125) * Math.PI * 2)) * 0.025, H - 0.05 - y);
  d = ssub(d, notch, 0.006);
  // 城門（+X）
  const gate = Math.max(Math.abs(x - half) - 0.08, Math.abs(z) - 0.07, y - 0.15);
  const gateArch = Math.max(Math.hypot(y - 0.15, z) - 0.07, Math.abs(x - half) - 0.08);
  d = ssub(d, Math.min(gate, gateArch), 0.01);
  return Math.max(d, -0.02 - y);
}
function shellsRaw(x, y, z) {
  // 第 5 級裝飾：主樓兩個可見面上貼的小貝殼與卵石
  let d = Infinity;
  const spots = [
    [C.keepHalf + 0.006, 0.36, -0.12, 'x'], [C.keepHalf + 0.006, 0.36, 0.12, 'x'],
    [0.12, 0.27, C.keepHalf + 0.006, 'z'], [-0.12, 0.27, C.keepHalf + 0.006, 'z'],
    [0.0, 0.55, C.keepHalf + 0.006, 'z'],
  ];
  for (const [sx, sy, sz, ax] of spots) {
    d = Math.min(d, ax === 'x'
      ? sdEllipsoid(x, y, z, sx, sy, sz, 0.018, 0.034, 0.032)
      : sdEllipsoid(x, y, z, sx, sy, sz, 0.032, 0.034, 0.018));
  }
  // 底座卵石
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + 0.3, r = 0.38 + (i % 3) * 0.02;
    d = Math.min(d, sdEllipsoid(x, y, z, Math.cos(a) * r, 0.03, Math.sin(a) * r, 0.03, 0.022, 0.026));
  }
  return d;
}
function shellsColor(x, y, z, nx, ny, nz, out) {
  if (y < 0.08) {
    const k = 0.85 + hash3(Math.floor(x * 40), 0, Math.floor(z * 40), 9) * 0.3;
    out[0] = SAND.pebble[0] * k; out[1] = SAND.pebble[1] * k; out[2] = SAND.pebble[2] * k;
    return out;
  }
  // 扇貝的放射紋
  const rib = Math.cos(Math.atan2(y, x + z) * 18) > 0.2 ? 1 : 0;
  return mixRGB(SAND.shellA, SAND.shellB, rib * 0.6, out);
}

const PART_DEFS = {
  base: {
    raw: baseShapeRaw, groove: baseGroove, chip: true,
    min: [-0.5, -0.06, -0.5], max: [0.5, C.keepTop + 0.14, 0.5], res: 64,
  },
  domes: {
    raw: domesRaw, chip: false,
    min: [-0.36, C.turretTop - 0.06, -0.36], max: [0.36, C.turretTop + 0.1, 0.36], res: 80,
  },
  cones: {
    raw: conesRaw, chip: false,
    min: [-0.36, C.turretTop - 0.06, -0.36], max: [0.36, C.turretTop + 0.3, 0.36], res: 72,
  },
  donjon: {
    raw: donjonRaw, groove: donjonGroove, chip: true,
    min: [-0.18, C.keepTop - 0.1, -0.18], max: [0.18, C.donjonTop + 0.04, 0.18], res: 84,
  },
  tier3: {
    raw: tier3Raw, groove: tier3Groove, chip: true,
    min: [-0.13, C.donjonTop - 0.1, -0.13], max: [0.13, C.tier3Top + 0.04, 0.13], res: 96,
  },
  spire: {
    raw: spireRaw, chip: false,
    min: [-0.11, C.tier3Top - 0.1, -0.11], max: [0.11, C.spireTop + 0.03, 0.11], res: 110,
  },
  pedestal: {
    raw: pedestalRaw, chip: false,
    min: [-0.1, C.tier3Top - 0.1, -0.1], max: [0.1, C.tier3Top + 0.08, 0.1], res: 110,
  },
  curtain: {
    raw: curtainRaw, chip: true,
    min: [-0.5, -0.05, -0.5], max: [0.5, C.curtainH + 0.04, 0.5], res: 64,
  },
  shells: {
    raw: shellsRaw, color: shellsColor, plain: true,
    min: [-0.46, -0.01, -0.46], max: [0.46, 0.62, 0.46], res: 100, smooth: 0,
  },
};

// ── 快取 ──────────────────────────────────────────────────────────────────
const cache = new Map();

function buildPart(name) {
  const def = PART_DEFS[name];
  if (!def) throw new Error(`[structures] unknown castle part "${name}"`);
  const seed = Object.keys(PART_DEFS).indexOf(name) * 13 + 1;
  let sdf;
  if (def.plain) {
    sdf = def.raw;
  } else {
    const groove = def.groove;
    sdf = withDetail(def.raw, (x, y, z) => {
      let dd = crumble(x, y, z, 0.007, seed);
      if (groove) dd += groove(x, y, z) * 0.006;
      if (def.chip) dd += chipAmount(x, y, z, seed);
      return dd;
    });
  }
  const color = def.color || sandColorFn({
    groove: def.groove || null,
    chip: def.chip ? (x, y, z) => chipAmount(x, y, z, seed) : null,
    wetTop: 0.45,
    seed,
  });
  return meshSDF(sdf, { min: def.min, max: def.max, res: def.res, color, smoothIters: def.smooth ?? 1 });
}

/** 取得（並快取）單一沙堡部件 geometry */
export function getCastlePart(name) {
  const key = 'part:' + name;
  let g = cache.get(key);
  if (!g) { g = buildPart(name); cache.set(key, g); }
  return g;
}

/**
 * 取得某等級（1–5）或雷射模式（'laser'）的完整沙堡 geometry（各部件合併）。
 * 第一次呼叫某等級會建立網格（數十到數百毫秒），之後走快取。
 */
export function getCastleGeometry(level) {
  const key = 'castle:' + level;
  let g = cache.get(key);
  if (g) return g;
  const parts = level === 'laser' ? LASER_PARTS : CASTLE_LEVEL_PARTS[Math.max(1, Math.min(5, level | 0))];
  g = mergeGeometries(parts.map(getCastlePart), false);
  g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}

// ── 沙城牆 ────────────────────────────────────────────────────────────────
// v1.1 drawSandWall：薄牆（厚 ≈ 0.2 格），從格心往相連方向延伸到共用邊中點；
// 高度高（12px ≈ 0.35u）低（6px ≈ 0.175u）交替。
export const WALL = Object.freeze({
  halfT: 0.1,          // 牆厚的一半
  heights: Object.freeze([0.19, 0.34]), // [低, 高]
});

function wallPostRaw(H) {
  return (x, y, z) => {
    const d = sdRoundBox(x, y, z, 0, H / 2 - 0.02, 0, WALL.halfT, H / 2 + 0.02, WALL.halfT, 0.035);
    return Math.max(d, -0.03 - y);
  };
}
function wallArmRaw(H) {
  // 沿 +X 從格心延伸到 0.5（多 0.02 與鄰格重疊，避免接縫露縫）
  return (x, y, z) => {
    const d = sdRoundBox(x, y, z, 0.26, H / 2 - 0.02, 0, 0.26, H / 2 + 0.02, WALL.halfT * 0.96, 0.035);
    return Math.max(d, -0.03 - y);
  };
}
function wallGroove(x, y) {
  // 手拍痕：側面幾道不規則的斜向淺紋
  const c = Math.cos((x * 1.3 + y) * 38);
  return c > 0.75 ? (c - 0.75) * 2.0 : 0;
}

/**
 * 沙城牆部件 geometry。
 * @param {'post'|'arm'} kind  post = 格心短柱；arm = 往 +X 延伸到邊中點的臂
 * @param {number} hIndex      0 = 低、1 = 高
 */
export function getWallGeometry(kind, hIndex) {
  const key = `wall:${kind}:${hIndex}`;
  let g = cache.get(key);
  if (g) return g;
  const H = WALL.heights[hIndex];
  const raw = kind === 'post' ? wallPostRaw(H) : wallArmRaw(H);
  const seed = 70 + hIndex * 5 + (kind === 'post' ? 0 : 2);
  const sdf = withDetail(raw, (x, y, z) => crumble(x, y, z, 0.006, seed) + chipAmount(x, y, z, seed) * 0.6 + wallGroove(x, y) * 0.003);
  const min = kind === 'post' ? [-0.15, -0.05, -0.15] : [-0.04, -0.05, -0.15];
  const max = kind === 'post' ? [0.15, H + 0.05, 0.15] : [0.56, H + 0.05, 0.15];
  g = meshSDF(sdf, {
    min, max, res: 80,
    color: sandColorFn({
      groove: (x, y) => wallGroove(x, y) * 0.5,
      chip: (x, y, z) => chipAmount(x, y, z, seed),
      wetTop: 0.3, seed,
    }),
  });
  cache.set(key, g);
  return g;
}

/** 崩塌時散落的沙塊（不規則小土塊，約 0.1u；instancing 用） */
export function getLumpGeometry() {
  const key = 'lump';
  let g = cache.get(key);
  if (g) return g;
  const sdf = (x, y, z) => sdRoundBox(x, y, z, 0, 0, 0, 0.05, 0.04, 0.045, 0.022) + fbm(x * 30, y * 30, z * 30, 2, 5) * 0.012;
  g = meshSDF(sdf, {
    min: [-0.08, -0.07, -0.08], max: [0.08, 0.07, 0.08], res: 120,
    color: sandColorFn({ wetTop: 0.0, seed: 91 }),
  });
  cache.set(key, g);
  return g;
}

/** 插物件處的小沙堆（量子錨點插進沙地時用）：中央凹陷、外圈隆起 */
export function getMoundGeometry() {
  const key = 'mound';
  let g = cache.get(key);
  if (g) return g;
  const sdf = withDetail((x, y, z) => {
    const r = Math.hypot(x, z);
    // 環形小丘：半徑 0.13 處最高（0.045），往外緩降到 0.3
    const h = 0.045 * Math.exp(-((r - 0.12) * (r - 0.12)) / 0.004) + 0.012 * Math.max(0, 1 - r / 0.3) - 0.004;
    return Math.max(y - h, r - 0.3, -0.03 - y) * 0.8;
  }, (x, y, z) => crumble(x, y, z, 0.004, 33));
  g = meshSDF(sdf, {
    min: [-0.32, -0.04, -0.32], max: [0.32, 0.07, 0.32], res: 110,
    color: sandColorFn({ wetTop: 0.05, seed: 33 }),
  });
  cache.set(key, g);
  return g;
}

/** 釋放所有快取的沙 geometry（最後一個使用者 dispose 時呼叫） */
export function disposeSandGeometryCache() {
  for (const g of cache.values()) g.dispose();
  cache.clear();
}

/** 預先建立常用 geometry（可在 requestIdleCallback 中分批呼叫，避免升級時卡頓） */
export const PREBUILD_STEPS = Object.freeze([
  () => getCastlePart('base'), () => getCastlePart('domes'),
  () => getWallGeometry('post', 0), () => getWallGeometry('post', 1),
  () => getWallGeometry('arm', 0), () => getWallGeometry('arm', 1), () => getLumpGeometry(),
  () => getCastlePart('donjon'), () => getCastlePart('curtain'),
  () => getCastlePart('cones'), () => getCastlePart('tier3'),
  () => getCastlePart('spire'), () => getCastlePart('shells'), () => getCastlePart('pedestal'),
]);
