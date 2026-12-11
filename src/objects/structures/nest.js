// ═══════════════════════════════════════════════════════════════════════════
// src/objects/structures/nest.js — 海鷗巢與築巢纖維堆（v1.1 § 14 drawSeagullNest / drawNestFiberPile）
// ───────────────────────────────────────────────────────────────────────────
// state 欄位：
//   seagullNest  { gx, gy }                         已建成的巢穴
//   nestPlan     { nestGx, nestGy, delivered, builtNest, ... }
//                → !builtNest 且 delivered > 0 時，在築巢格顯示纖維堆（delivered 1–5 逐步變大）
//
// 外觀：
//   巢：椰子纖維與小枝編成的淺碗（外徑約 0.9 格）。碗體用 SDF（沿圓周方向的纖維紋），
//       外圈再纏 28 條彎曲纖維、6 條翹出的毛邊、5 根小枝。
//   纖維堆：25 條纖維（每送達 1 根 = 5 條），一次建好，用 drawRange 顯示前 n×5 條；
//           底下一片隨 delivered 變大的深色地面斑（v1.1 的陰影橢圓）。
//   外觀依格子決定（同 v1.1 seed = gx·53 + gy·29），換格才重建。
// ═══════════════════════════════════════════════════════════════════════════
import {
  Group, Mesh, CatmullRomCurve3, TubeGeometry, Vector3, Float32BufferAttribute,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { meshSDF, sdEllipsoid, vnoise, fbm, hash3, lin, mixRGB, clamp01, smoothstep } from './sdf.js';
import { cellPos, makeRadialTexture, makeGroundPlane } from './common.js';

export const NEST_FIBER_COUNT = 5;   // v1.1 NEST_FIBER_COUNT
const STRANDS_PER_FIBER = 5;         // v1.1 strands = n × 5

// v1.1 的纖維色（rgba(90,55,20) … rgba(176,128,72)）
const FIBER = ['#5a3714', '#784e20', '#966632', '#b08048', '#694018'].map(lin);
const TWIG = ['#7d6a55', '#8f7b62', '#6b5a48'].map(lin);
const BOWL_DARK = lin('#46280f');
const BOWL_MID = lin('#7a5026');
const BOWL_LIGHT = lin('#9b6c3a');

/** v1.1 sr()：以格子為種子的決定性亂數 */
function seededRand(seed) {
  return (n) => { const x = Math.sin(seed + n * 91.7) * 43758.5453; return x - Math.floor(x); };
}

function colorize(geo, rgb) {
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = rgb[0]; a[i * 3 + 1] = rgb[1]; a[i * 3 + 2] = rgb[2]; }
  geo.setAttribute('color', new Float32BufferAttribute(a, 3));
  geo.deleteAttribute('uv');
  return geo;
}

function tube(points, radius, rgb, segs = 14) {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(p[0], p[1], p[2])));
  return colorize(new TubeGeometry(curve, segs, radius, 4, false), rgb);
}

/** 碗體（SDF）：外橢球減去內凹，表面纖維紋沿圓周方向 */
function buildBowl(seed) {
  const sdf = (x, y, z) => {
    let d = sdEllipsoid(x, y, z, 0, 0.05, 0, 0.4, 0.15, 0.4);
    d = Math.max(d, -sdEllipsoid(x, y, z, 0, 0.17, 0, 0.25, 0.14, 0.25));
    if (Math.abs(d) < 0.05) {
      const a = Math.atan2(z, x);
      const r = Math.hypot(x, z);
      d += vnoise(a * 9, r * 30, y * 30, seed) * 0.012 + fbm(x * 30, y * 30, z * 30, 2, seed + 3) * 0.006;
    }
    return Math.max(d, -0.02 - y);
  };
  const color = (x, y, z, nx, ny, nz, out) => {
    const a = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    // 內凹處較暗（v1.1 碗心 rgba(52,32,13)）
    const inner = clamp01(1 - (r - 0.12) / 0.16) * smoothstep(0.3, 0.9, ny);
    mixRGB(BOWL_MID, BOWL_LIGHT, clamp01(r * 2.2 - 0.4), out);
    mixRGB(out, BOWL_DARK, inner * 0.85, out);
    // 纖維條紋
    const s = Math.cos(a * 46 + vnoise(r * 20, y * 20, 0, seed + 5) * 4);
    const c = FIBER[Math.floor(hash3(Math.floor(a * 14), Math.floor(y * 40), 0, seed) * FIBER.length)];
    if (s > 0.3) mixRGB(out, c, (s - 0.3) * 0.9, out);
    return out;
  };
  return meshSDF(sdf, { min: [-0.45, -0.04, -0.45], max: [0.45, 0.24, 0.45], res: 90, color });
}

function buildNestGeometry(gx, gy) {
  const seed = gx * 53 + gy * 29;
  const sr = seededRand(seed);
  const parts = [buildBowl(seed % 997)];
  // 外圈纏繞的纖維（v1.1：28 條，半徑 13–22px → 0.33–0.55u，這裡縮到碗緣）
  for (let i = 0; i < 28; i++) {
    const a = sr(i) * Math.PI * 2;
    const rr = 0.3 + sr(i + 40) * 0.1;
    const a2 = a + 0.5 + sr(i + 80) * 0.8;
    const y0 = 0.1 + sr(i + 160) * 0.08;
    const pts = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const aa = a + (a2 - a) * t;
      const lift = Math.sin(t * Math.PI) * (0.025 + sr(i + 120) * 0.03);
      const r = rr + Math.sin(t * Math.PI) * (sr(i + 200) - 0.5) * 0.04;
      pts.push([Math.cos(aa) * r, y0 + lift, Math.sin(aa) * r]);
    }
    parts.push(tube(pts, 0.009 + sr(i + 240) * 0.006, FIBER[i % FIBER.length]));
  }
  // 翹出的毛邊
  for (let i = 0; i < 6; i++) {
    const a = sr(i + 300) * Math.PI * 2;
    const rr = 0.36 + sr(i + 330) * 0.05;
    const x0 = Math.cos(a) * rr, z0 = Math.sin(a) * rr;
    parts.push(tube([[x0, 0.14, z0], [x0 + Math.cos(a) * 0.06, 0.18, z0 + Math.sin(a) * 0.06],
      [x0 + Math.cos(a + 0.3) * 0.13, 0.2 + sr(i + 360) * 0.04, z0 + Math.sin(a + 0.3) * 0.13]],
    0.007, FIBER[(i + 2) % FIBER.length], 8));
  }
  // 小枝：橫跨碗緣、略帶分岔
  for (let i = 0; i < 5; i++) {
    const a = sr(i + 400) * Math.PI * 2;
    const len = 0.34 + sr(i + 410) * 0.18;
    const cx = Math.cos(a) * 0.3, cz = Math.sin(a) * 0.3;
    const tx = -Math.sin(a), tz = Math.cos(a);
    const y = 0.13 + sr(i + 420) * 0.05;
    const p0 = [cx - tx * len / 2, y - 0.02, cz - tz * len / 2];
    const p1 = [cx + (sr(i + 430) - 0.5) * 0.04, y + 0.02, cz + (sr(i + 440) - 0.5) * 0.04];
    const p2 = [cx + tx * len / 2, y - 0.01, cz + tz * len / 2];
    parts.push(tube([p0, p1, p2], 0.013, TWIG[i % TWIG.length], 10));
    // 分岔
    parts.push(tube([p1, [p1[0] + Math.cos(a) * 0.07 + tx * 0.04, p1[1] + 0.03, p1[2] + Math.sin(a) * 0.07 + tz * 0.04]],
      0.008, TWIG[(i + 1) % TWIG.length], 4));
  }
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return g;
}

/** 纖維堆：25 條（依序排列），回傳 { geometry, offsets }，offsets[k] = 前 k 條的 index 數 */
function buildPileGeometry(gx, gy) {
  const seed = gx * 53 + gy * 29;
  const sr = seededRand(seed);
  const total = NEST_FIBER_COUNT * STRANDS_PER_FIBER;
  const parts = [];
  for (let i = 0; i < total; i++) {
    const n = Math.floor(i / STRANDS_PER_FIBER) + 1; // 這條屬於第幾根送達的纖維
    const a = sr(i) * Math.PI * 2;
    const rr = 0.03 + sr(i + 50) * (0.04 + n * 0.03);
    const x0 = Math.cos(a) * rr, z0 = Math.sin(a) * rr;
    const len = 0.15 + sr(i + 90) * 0.17;
    const a2 = sr(i + 130) * Math.PI * 2;
    const y0 = 0.014 + (n - 1) * 0.014 + sr(i + 150) * 0.012;
    const pts = [
      [x0, y0, z0],
      [x0 + Math.cos(a2) * len * 0.4, y0 + 0.02 + sr(i + 170) * 0.02, z0 + Math.sin(a2) * len * 0.4],
      [x0 + Math.cos(a2 + 0.4) * len, y0 + 0.005, z0 + Math.sin(a2 + 0.4) * len],
    ];
    parts.push(tube(pts, 0.013 + sr(i + 190) * 0.006, FIBER[i % FIBER.length], 8));
  }
  const offsets = [0];
  let acc = 0;
  for (const p of parts) { acc += p.index.count; offsets.push(acc); }
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return { geometry: g, offsets };
}

export function createNestView(ctx) {
  const { world, materials } = ctx;
  const object3d = new Group();
  object3d.name = 'SeagullNest';
  const mat = materials.toon({ color: '#ffffff', vertexColors: true, outlineColor: '#2e1a0a', name: 'nestFiber' });

  const nest = new Mesh(undefined, mat);
  nest.name = 'SeagullNest.nest';
  nest.castShadow = nest.receiveShadow = true;
  nest.visible = false;
  const pile = new Mesh(undefined, mat);
  pile.name = 'SeagullNest.pile';
  pile.castShadow = pile.receiveShadow = true;
  pile.visible = false;
  // 纖維堆底下的深色地面斑（v1.1：rgba(0,0,0,0.18) 橢圓，半徑隨 delivered 變大）
  const patchTex = makeRadialTexture('patch');
  const patchGeo = makeGroundPlane(1, 1);
  const patch = new Mesh(patchGeo, materials.unlit({
    map: patchTex, color: '#1a1008', opacity: 0.6, transparent: true, depthWrite: false, name: 'nestPilePatch',
  }));
  patch.name = 'SeagullNest.pilePatch';
  patch.position.y = 0.006;
  patch.renderOrder = 1;
  pile.add(patch);
  object3d.add(nest, pile);

  let nestKey = '', pileKey = '';
  let pileOffsets = null;
  const built = []; // 自己建立的 geometry

  function setGeo(mesh, geo) {
    if (mesh.geometry && built.includes(mesh.geometry)) {
      mesh.geometry.dispose();
      built.splice(built.indexOf(mesh.geometry), 1);
    }
    mesh.geometry = geo;
    built.push(geo);
  }

  return {
    object3d,
    sync(state) {
      const sn = state.seagullNest || null;
      if (sn) {
        const k = `${sn.gx},${sn.gy}`;
        if (k !== nestKey) { setGeo(nest, buildNestGeometry(sn.gx, sn.gy)); nestKey = k; }
        cellPos(world, sn.gx, sn.gy, nest.position);
        nest.visible = true;
      } else nest.visible = false;

      const np = state.nestPlan || null;
      const delivered = np ? Math.max(0, Math.min(NEST_FIBER_COUNT, np.delivered | 0)) : 0;
      if (np && !np.builtNest && delivered > 0) {
        const k = `${np.nestGx},${np.nestGy}`;
        if (k !== pileKey) {
          const r = buildPileGeometry(np.nestGx, np.nestGy);
          setGeo(pile, r.geometry);
          pileOffsets = r.offsets;
          pileKey = k;
        }
        pile.geometry.setDrawRange(0, pileOffsets[delivered * STRANDS_PER_FIBER]);
        patch.scale.setScalar(0.36 + delivered * 0.1);
        cellPos(world, np.nestGx, np.nestGy, pile.position);
        pile.visible = true;
      } else pile.visible = false;
    },
    dispose() {
      for (const g of built) g.dispose();
      built.length = 0;
      patchGeo.dispose();
      patchTex.dispose();
      object3d.removeFromParent();
    },
  };
}
