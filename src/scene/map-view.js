// ████████████████████████████████████████████████████████████
// src/scene/map-view.js — 一張地圖的畫面（原型 § 04）：階梯方塊地形 + 深海斜坡海床 + 底座 + 草叢小石子 + 海面
//   group 內部用「地圖區域座標」（左上角 = 0，與原型相同），group 本身放在 (-COLS/2 + 位移, 0, -ROWS/2 + 位移)，
//   所以 world 座標＝core/units.gridToWorld 的置中座標。椰子樹不在這裡（src/trees）。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { COLS, ROWS, TILE_TOP, BASE_Y, WATER_Y, SLOPE_W } from '../core/units.js';
import { makePRNG, tileNoiseFor, smoothstep01 } from '../core/rng.js';
import { getTerrainMaterials } from './terrain-materials.js';
import { makeDepthTexture, acquireWater, releaseWater, makeWaterSides } from './water.js';

// 藍本頂面配色；水格為海床配色（水色交給海面 shader）
export const TERRAIN_COLOR = Object.freeze({ '-1': '#4a6b7d', '0': '#d9c38c', '1': '#f2d99c', '2': '#6cba68', '3': '#c0c4c9' });
const COLOR = TERRAIN_COLOR;
const _c = new THREE.Color();
// sRGB hex + 亮度偏移（0~255 尺度，同藍本 _offsetHex）→ 線性 RGB
function srgbOffset(hex, off, out = new THREE.Color()) {
  _c.set(hex); _c.convertLinearToSRGB();
  return out.setRGB(
    Math.min(1, Math.max(0, _c.r + off / 255)),
    Math.min(1, Math.max(0, _c.g + off / 255)),
    Math.min(1, Math.max(0, _c.b + off / 255)), THREE.SRGBColorSpace);
}
const ss01 = smoothstep01;

export function buildMapView(gen) {
  const { map } = gen;
  const tileNoise = tileNoiseFor(gen.seed);
  const M = getTerrainMaterials();
  const group = new THREE.Group();
  const tAt = (gx, gy) => map[Math.min(ROWS - 1, Math.max(0, gy))][Math.min(COLS - 1, Math.max(0, gx))];

  // ── 高度取樣 ──
  const hStep = (x, z) => TILE_TOP[tAt(Math.floor(x), Math.floor(z))];
  // ── 每格顏色：藍本的雜訊色偏 + 沙地靠草偏淺、靠海偏深 ──
  const tileColor = (gx, gy, out) => {
    const t = map[gy][gx];
    let off = tileNoise(gx * 0.45, gy * 0.45) * 14;
    if (t === 1) {
      let dG = 99, dW = 99;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (!dx && !dy) continue;
        const nx = gx + dx, ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        const nt = map[ny][nx], d = Math.max(Math.abs(dx), Math.abs(dy));
        if (nt === 2) dG = Math.min(dG, d);
        if (nt <= 0) dW = Math.min(dW, d);
      }
      off += dG <= 1 ? 10 : dG === 2 ? 5 : 0;
      off -= dW <= 1 ? 10 : dW === 2 ? 5 : 0;
    }
    return srgbOffset(COLOR[t], off, out);
  };

  // ── A. 階梯方塊：每種地形一個 InstancedMesh，方塊高度固定（不縮放，圓角不變形）──
  const stepped = new THREE.Group();
  for (const key of ['-1', '0', '1', '2', '3']) {
    const t = +key, tiles = [];
    for (let gy = 0; gy < ROWS; gy++) for (let gx = 0; gx < COLS; gx++) if (map[gy][gx] === t) tiles.push([gx, gy]);
    if (!tiles.length) continue;
    const h = TILE_TOP[key] - BASE_Y - (key === '-1' ? 0.03 : 0);   // 深海方塊略低，上面蓋一層有斜坡的海床
    const geo = new RoundedBoxGeometry(1, h, 1, 3, 0.06);
    const cols = new Float32Array(tiles.length * 3), nbr = new Float32Array(tiles.length * 4);
    const mesh = new THREE.InstancedMesh(geo, M.tiles[key], tiles.length);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    tiles.forEach(([gx, gy], i) => {
      m4.makeTranslation(gx + 0.5, BASE_Y + h / 2, gy + 0.5);
      mesh.setMatrixAt(i, m4);
      tileColor(gx, gy, col); cols[i * 3] = col.r; cols[i * 3 + 1] = col.g; cols[i * 3 + 2] = col.b;
      [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([dx, dy], k) => {
        const nx = gx + dx, ny = gy + dy;
        nbr[i * 4 + k] = (nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS && TILE_TOP[map[ny][nx]] < TILE_TOP[key] - 0.01) ? 1 : 0;
      });
    });
    geo.setAttribute('tileColor', new THREE.InstancedBufferAttribute(cols, 3));
    geo.setAttribute('tileNbr', new THREE.InstancedBufferAttribute(nbr, 4));
    mesh.castShadow = mesh.receiveShadow = true;
    stepped.add(mesh);
  }

  // ── 深海海床：靠淺海的一側做成斜坡（只在深海格內），高度從淺海海床慢慢降到深海 ──
  const isDeep = (gx, gy) => gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS || map[gy][gx] === -1;   // 地圖外視為延續深海
  const seaH = (x, z) => {            // 深海格內任一點的海床高度
    const cx = Math.floor(x), cz = Math.floor(z);
    let d = SLOPE_W;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx, nz = cz + dy;
      if (isDeep(nx, nz)) continue;
      const ex = Math.max(nx - x, 0, x - (nx + 1)), ez = Math.max(nz - z, 0, z - (nz + 1));
      d = Math.min(d, Math.hypot(ex, ez));
    }
    const t = ss01(d / SLOPE_W);
    return TILE_TOP['0'] + (TILE_TOP['-1'] - TILE_TOP['0']) * t;
  };
  const hSea = (x, z) => {            // 給海面深度貼圖與玻璃剖面用：深海格用斜坡高度
    const gx = Math.floor(x), gz = Math.floor(z);
    return (gx >= 0 && gz >= 0 && gx < COLS && gz < ROWS && map[gz][gx] === -1) ? seaH(Math.min(x, COLS - 1e-4), Math.min(z, ROWS - 1e-4)) : hStep(x, z);
  };
  {
    const R = 6, VW = COLS * R + 1, VH = ROWS * R + 1;
    const pos = new Float32Array(VW * VH * 3), cols = new Float32Array(VW * VH * 3), idx = [];
    const col = new THREE.Color();
    // 頂點高度：取「碰到這個頂點的深海格」裡算出來的值（交界處都是 0，相鄰深海格共用頂點，表面連續）
    for (let j = 0; j < VH; j++) for (let i = 0; i < VW; i++) {
      const x = i / R, z = j / R, k = j * VW + i;
      const gx = Math.min(COLS - 1, Math.floor(x - 1e-6 + (i === 0 ? 1e-5 : 0))), gz = Math.min(ROWS - 1, Math.floor(z - 1e-6 + (j === 0 ? 1e-5 : 0)));
      pos[k * 3] = x; pos[k * 3 + 1] = seaH(Math.min(x, COLS - 1e-4) - (x === Math.floor(x) && x > 0 ? 1e-5 : 0), Math.min(z, ROWS - 1e-4) - (z === Math.floor(z) && z > 0 ? 1e-5 : 0)); pos[k * 3 + 2] = z;
      srgbOffset(COLOR['-1'], tileNoise(x * 0.45, z * 0.45) * 14, col);
      cols[k * 3] = col.r; cols[k * 3 + 1] = col.g; cols[k * 3 + 2] = col.b;
    }
    for (let gy = 0; gy < ROWS; gy++) for (let gx = 0; gx < COLS; gx++) {
      if (map[gy][gx] !== -1) continue;
      for (let b = 0; b < R; b++) for (let a = 0; a < R; a++) {
        const i0 = (gy * R + b) * VW + gx * R + a, i1 = i0 + 1, i2 = i0 + VW, i3 = i2 + 1;
        idx.push(i0, i2, i1, i1, i2, i3);
      }
    }
    if (idx.length) {
      // 地圖外緣：斜坡剖面往下補到深海方塊頂面，從玻璃側邊看不會有縫
      const sp = [], sc = [], skirtY = TILE_TOP['-1'] - 0.035;
      const addSkirt = (ax, az, bx, bz) => {
        const ha = hSea(ax - (ax >= COLS ? 1e-4 : 0), az - (az >= ROWS ? 1e-4 : 0)), hb = hSea(bx - (bx >= COLS ? 1e-4 : 0), bz - (bz >= ROWS ? 1e-4 : 0));
        sp.push(ax, ha, az, ax, skirtY, az, bx, hb, bz, bx, hb, bz, ax, skirtY, az, bx, skirtY, bz);
      };
      for (let gx = 0; gx < COLS; gx++) for (let a = 0; a < R; a++) {
        const x0 = gx + a / R, x1 = gx + (a + 1) / R;
        if (map[ROWS - 1][gx] === -1) addSkirt(x0, ROWS, x1, ROWS);
        if (map[0][gx] === -1) addSkirt(x1, 0, x0, 0);
      }
      for (let gy = 0; gy < ROWS; gy++) for (let a = 0; a < R; a++) {
        const z0 = gy + a / R, z1 = gy + (a + 1) / R;
        if (map[gy][COLS - 1] === -1) addSkirt(COLS, z1, COLS, z0);
        if (map[gy][0] === -1) addSkirt(0, z0, 0, z1);
      }
      const base = VW * VH;
      const P = new Float32Array(pos.length + sp.length); P.set(pos); P.set(sp, pos.length);
      const C = new Float32Array(cols.length + sp.length);  C.set(cols);
      for (let k = 0; k < sp.length / 3; k++) { C[cols.length + k * 3] = cols[0]; C[cols.length + k * 3 + 1] = cols[1]; C[cols.length + k * 3 + 2] = cols[2]; idx.push(base + k); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('tileColor', new THREE.BufferAttribute(C, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const bed = new THREE.Mesh(g, M.seabed);
      bed.receiveShadow = true;
      stepped.add(bed);
    }
  }

  // ── 底座木板 ──
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(COLS, 0.24, ROWS), M.plinth);
  plinth.position.set(COLS / 2, BASE_Y - 0.12, ROWS / 2);
  plinth.receiveShadow = true;
  group.add(plinth);

  // ── 裝飾：草叢（草地）、小石子（石地）──
  const decoRng = makePRNG(gen.seed ^ 0x5EED);
  const blades = [], pebbles = [];
  for (let gy = 0; gy < ROWS; gy++) for (let gx = 0; gx < COLS; gx++) {
    const t = map[gy][gx];
    if (t === 2 && decoRng() < 0.55) {
      const cx = gx + 0.25 + decoRng() * 0.5, cz = gy + 0.25 + decoRng() * 0.5, cnt = 3 + (decoRng() * 3 | 0);
      for (let k = 0; k < cnt; k++) blades.push([cx + (decoRng() - .5) * .14, cz + (decoRng() - .5) * .14, 0.7 + decoRng() * 0.6, (decoRng() - .5) * 0.6, (decoRng() - .5) * 0.6]);
    } else if (t === 3 && decoRng() < 0.3) {
      for (let k = 0; k < 2; k++) pebbles.push([gx + 0.2 + decoRng() * 0.6, gy + 0.2 + decoRng() * 0.6, 0.6 + decoRng() * 0.7, decoRng() * 6]);
    }
  }
  const bladeGeo = new THREE.ConeGeometry(0.035, 0.2, 4); bladeGeo.translate(0, 0.1, 0);
  const pebbleGeo = new THREE.IcosahedronGeometry(0.06, 0);
  const cDeco = new THREE.Color(), cDeco2 = new THREE.Color();
  const makeDecor = (hFn) => {
    const g = new THREE.Group(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    if (blades.length) {
      const im = new THREE.InstancedMesh(bladeGeo, M.grass, blades.length);
      blades.forEach(([x, z, sc, rx, rz], i) => {
        q.setFromEuler(e.set(rx, 0, rz)); s.set(1, sc, 1); p.set(x, hFn(x, z) - 0.01, z);
        im.setMatrixAt(i, m4.compose(p, q, s));
        im.setColorAt(i, cDeco.set('#2f8f48').lerp(cDeco2.set('#79c25a'), (Math.sin(x * 12.9 + z * 78.2) * 43758.5453 % 1 + 1) % 1));
      });
      im.castShadow = true; g.add(im);
    }
    if (pebbles.length) {
      const im = new THREE.InstancedMesh(pebbleGeo, M.pebble, pebbles.length);
      pebbles.forEach(([x, z, sc, r], i) => {
        q.setFromEuler(e.set(r, r * 2, 0)); s.set(sc, sc * 0.6, sc); p.set(x, hFn(x, z) + 0.01, z);
        im.setMatrixAt(i, m4.compose(p, q, s));
        im.setColorAt(i, cDeco.set('#8d939b').lerp(cDeco2.set('#b4a894'), (r * 7.31) % 1));
      });
      im.castShadow = true; g.add(im);
    }
    return g;
  };
  stepped.add(makeDecor(hStep));

  const texStep = makeDepthTexture(hSea);
  const water = acquireWater(texStep);
  const wGeo = new THREE.PlaneGeometry(COLS, ROWS, COLS * 4, ROWS * 4);
  wGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(wGeo, water.material);
  waterMesh.position.set(COLS / 2, WATER_Y, ROWS / 2);
  waterMesh.renderOrder = 1;
  group.add(waterMesh);

  // ── 微縮模型「玻璃側邊」：地圖外緣看得到的海水剖面 ──
  stepped.add(makeWaterSides(hSea, M.waterSide));

  group.add(stepped);
  group.position.set(-COLS / 2, 0, -ROWS / 2);

  const view = {
    gen, map, group, stepped, hStep, hSea, water,
    /** 地圖在 world 的位移（目前地圖為 0,0；平移轉場時新地圖接在旁邊） */
    setOffset(x, z) { group.position.set(x - COLS / 2, 0, z - ROWS / 2); water.offset.value.set(x, z); },
    /** 地面高度；x,z 為地圖區域座標（左上角 = 0） */
    ground(x, z) { return hStep(x, z); },
    dispose() {
      group.traverse(o => { if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose(); });
      texStep.dispose(); releaseWater(water);
    },
  };
  return view;
}
