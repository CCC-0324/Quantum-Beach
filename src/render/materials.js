// ████████████████████████████████████████████████████████████
// src/render/materials.js — 全專案唯一的材質來源（所有部件共用）
//
//   為什麼集中：夜晚黑暗遮罩是「玩法規則」（看不見的東西不能被看見），而微縮風的光影
//   也必須一致，所以任何部件都不得自行 new 原生材質，一律從這裡取得。
//
//   API（詳見 docs/ARCHITECTURE.md §7）：
//     U                        共用 uniforms：night、playerXZ、time(ms)、timeSec、wind、quantum、waterY
//     toon(opts)               微縮風卡通光影（MeshToonNodeMaterial + 原型的漸層貼圖）＋夜晚遮罩＋水下色調
//     unlit(opts)              不受光（MeshBasicNodeMaterial），一樣套夜晚遮罩；給特效、水面剖面用
//     waterSurface(opts)       海面（原型的水深／浪花 shader），需給深度貼圖
//     glow(opts)               加法混合發光（亮度 > 1，給 bloom 抓），預設不受夜晚遮罩
//     hologram(opts)           fresnel 半透明（量子類物件），預設不受夜晚遮罩
//     outline(mesh, opts)      inverted hull 輪廓線（細、偏深色），預設不加
//     fromGLTF(root, opts)     依 GLB 材質名稱換成 toon 材質（顏色取 GLB base color 或 TINT 表）
//     nightMask(colorNode, o)  自訂 TSL 顏色節點時套上夜晚遮罩（toon/unlit 已內建）
//     underwater(colorNode)    水面下越深越偏深藍（toon 預設已套）
//     createSky(scene)         背景天色漸層（晝夜由 daynight.apply 驅動）
//
//   夜晚黑暗遮罩（必須與 v1.1 § 00b 一致）：
//     c = 片段（或物件錨點）與「玩家所在格中心」的切比雪夫格距（連續值）
//     c ≤ 1 → 暗 30%；c = 2 → 暗 70%；c ≥ 3 → 全黑；再乘上 nightFactor（U.night）
//     1↔2 的過渡帶以 1.5 為中心、寬 0.35；2↔3 的過渡帶落在 2.15–2.5（整段在第 2 圈內），
//     保證第 3 圈以外是「真正的黑」（v1.1 看不見的椰子樹會瞬移，不能被看見）。
//     U.playerXZ 必須給「玩家所在格的中心」（同 v1.1 用 Math.round(player.gx)）。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, texture, vec2, vec3, vec4, float, color, mix, smoothstep, sin, cos, pow, max, abs,
  normalize, dot, clamp, step, floor, positionLocal, positionWorld, normalWorld, normalLocal, normalView,
  positionViewDirection, modelPosition, screenUV, vertexColor, mx_noise_float, materialColor,
} from 'three/tsl';
import { COLS, ROWS, WATER_Y, CAM_DIR } from '../core/units.js';
import { SUN_DIR } from './lighting.js';

// ── 共用 uniforms ──
export const U = {
  night: uniform(0),                          // 0 白天 … 1 夜晚（daynight.apply 寫入）
  playerXZ: uniform(new THREE.Vector2(0, 0)), // 玩家所在格中心（world xz）
  time: uniform(0),                           // 遊戲時間（毫秒）
  wind: uniform(new THREE.Vector2(0.36, 0.48)), // 風向 × 強度（world xz）
  quantum: uniform(0),                        // 量子地圖配色開關（0/1，給 M2）
  waterY: uniform(WATER_Y),
};
U.timeSec = U.time.mul(0.001);                // shader 內用秒比較好調參

/** 每幀呼叫：更新共用 uniforms（nowMs 毫秒；playerTileCenter 為 world xz） */
export function updateUniforms({ nowMs, playerTileCenter } = {}) {
  if (nowMs !== undefined) U.time.value = nowMs;
  if (playerTileCenter) U.playerXZ.value.set(playerTileCenter.x, playerTileCenter.z);
}

// ── Toon 漸層（原型定案）：前半段（背光面）為 0、只吃天光，受光面三階柔和過渡 ──
export const toonGradient = (() => {
  const t = new THREE.DataTexture(new Uint8Array([
    0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255,
    150, 150, 150, 255, 205, 205, 205, 255, 245, 245, 245, 255, 255, 255, 255, 255,
  ]), 8, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false; t.needsUpdate = true;
  return t;
})();

// ── 夜晚黑暗遮罩 ──
const RING_W = 0.35;
/** 回傳暗度節點（0 原色 … 1 全黑）。sampleXZ：vec2 world xz */
export function darknessAt(sampleXZ) {
  const d = max(abs(sampleXZ.x.sub(U.playerXZ.x)), abs(sampleXZ.y.sub(U.playerXZ.y)));
  const a = smoothstep(1.5 - RING_W / 2, 1.5 + RING_W / 2, d);
  const b = smoothstep(2.5 - RING_W, 2.5, d);
  return float(0.3).add(a.mul(0.4)).add(b.mul(0.3)).mul(U.night);
}
/**
 * 把夜晚遮罩套到顏色節點。
 * @param {Node} col 顏色節點
 * @param {{ ignoreDarkness?: boolean, darkAt?: 'fragment'|'object', lit?: boolean }} o
 *   darkAt 'object'：整個物件用同一個暗度（取物件原點 modelPosition），v1.1 是以物件所在格判斷，
 *   高大的物件（椰子樹）一定要用 'object'，否則伸到亮區的樹冠會被看見。InstancedMesh 不支援 'object'。
 */
export function nightMask(col, { ignoreDarkness = false, darkAt = 'fragment', lit = true } = {}) {
  if (ignoreDarkness) return col;
  let xz;
  if (darkAt === 'object') xz = modelPosition.xz;
  else if (lit) xz = positionWorld.xz.sub(normalWorld.xz.mul(0.02));   // 側面往格內收一點，落在自己那一格
  else xz = positionWorld.xz;
  return col.mul(float(1).sub(darknessAt(xz)));
}

// ── 水下色調（原型）：海面以下越深越偏深藍；地圖外側的剖面不套用 ──
const UNDERWATER_COL = color('#0d4470');
export function underwater(col) {
  const wp = positionWorld;
  const sx = wp.x.add(COLS / 2), sz = wp.z.add(ROWS / 2);               // 地圖左上角為 0（跨地圖也連續）
  const lx = sx.sub(floor(sx.div(COLS)).mul(COLS)), lz = sz.sub(floor(sz.div(ROWS)).mul(ROWS));
  const inside = smoothstep(0.0, 0.03, lx).mul(smoothstep(0.0, 0.03, float(COLS).sub(lx)))
    .mul(smoothstep(0.0, 0.03, lz)).mul(smoothstep(0.0, 0.03, float(ROWS).sub(lz)));
  const d = smoothstep(0.0, 0.75, U.waterY.sub(wp.y));
  return mix(col, UNDERWATER_COL, d.mul(0.8).mul(inside));
}

const asColorNode = c => (c === undefined || c === null ? null : (c.isNode ? c : color(c)));

/**
 * 微縮風卡通材質。
 * @param {Object} o
 * @param {string|number|THREE.Color} [o.color]   底色（hex）
 * @param {Node}    [o.colorNode]                 自訂 TSL 顏色節點（給地形等程序化質感；優先於 color）
 * @param {string|number|Node} [o.emissive]       自發光顏色（hex 或節點）
 * @param {number}  [o.emissiveIntensity=1]
 * @param {boolean} [o.ignoreDarkness=false]      true：不受夜晚遮罩（夜間發光物）
 * @param {'fragment'|'object'} [o.darkAt]        見 nightMask
 * @param {boolean} [o.underwater=true]           水面下偏藍（原型的地形、角色、椰子樹都有）
 * @param {boolean} [o.vertexColors=false]        底色再乘上頂點色（GLB 手刷 AO）
 * @param {Object|boolean} [o.wind]               頂點隨風擺：{ amp=0.04, freq=1.6, height=1 }（越高擺越多）
 * @param {boolean} [o.transparent] [o.opacity] [o.side] [o.name]
 */
export function toon(o = {}) {
  const m = new THREE.MeshToonNodeMaterial({ gradientMap: toonGradient, side: o.side ?? THREE.FrontSide, transparent: !!o.transparent });
  if (o.opacity !== undefined) m.opacity = o.opacity;
  if (o.name) m.name = o.name;
  let col = o.colorNode ?? asColorNode(o.color ?? 0xffffff);
  if (o.vertexColors) col = col.mul(vertexColor().xyz);
  if (o.underwater !== false) col = underwater(col);
  m.colorNode = nightMask(col, o);
  if (o.emissive !== undefined) m.emissiveNode = nightMask(asColorNode(o.emissive).mul(o.emissiveIntensity ?? 1), o);
  if (o.wind) {
    const w = o.wind === true ? {} : o.wind;
    const amp = w.amp ?? 0.04, freq = w.freq ?? 1.6, hs = w.height ?? 1;
    const h = max(positionLocal.y.mul(hs), 0);
    const ph = modelPosition.x.mul(0.7).add(modelPosition.z.mul(1.3));
    const s = sin(U.timeSec.mul(freq).add(ph)).mul(amp).mul(h.mul(h));
    m.positionNode = positionLocal.add(vec3(U.wind.x.mul(s), 0, U.wind.y.mul(s)));
  }
  m.userData.qb = { kind: 'toon', ignoreDarkness: !!o.ignoreDarkness };
  return m;
}

/**
 * 不受光材質（特效、剖面、UI 箭頭）。
 * opts：color / colorNode / opacity / opacityNode / transparent / vertexColors（乘上頂點色或 instanceColor）/
 *       ignoreDarkness / darkAt / underwater / side / depthWrite / depthTest / blending / name
 * 沒給 colorNode 時用 material.color（可在執行期改色，例如特效物件池）。
 */
export function unlit(o = {}) {
  const m = new THREE.MeshBasicNodeMaterial({
    transparent: !!o.transparent, side: o.side ?? THREE.FrontSide, depthWrite: o.depthWrite ?? !o.transparent,
    depthTest: o.depthTest ?? true, vertexColors: !!o.vertexColors, blending: o.blending ?? THREE.NormalBlending,
  });
  if (o.opacity !== undefined) m.opacity = o.opacity;
  if (o.name) m.name = o.name;
  if (!o.colorNode) m.color.set(o.color ?? 0xffffff);
  let col = o.colorNode ?? materialColor;
  if (o.underwater) col = underwater(col);
  if (!o.ignoreDarkness || o.colorNode) m.colorNode = nightMask(col, { ...o, lit: false });
  if (o.opacityNode) m.opacityNode = o.opacityNode;
  m.userData.qb = { kind: 'unlit', ignoreDarkness: !!o.ignoreDarkness };
  return m;
}

/**
 * 加法混合發光（給 bloom）。預設 ignoreDarkness = true。
 * @param {{ color?, intensity?:number, opacity?:number, ignoreDarkness?:boolean }} o
 */
export function glow(o = {}) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const col = asColorNode(o.color ?? 0xfff2b0).mul(o.intensity ?? 2.5);
  m.colorNode = nightMask(col, { ignoreDarkness: o.ignoreDarkness ?? true, lit: false });
  m.opacity = o.opacity ?? 1;
  m.userData.qb = { kind: 'glow', ignoreDarkness: o.ignoreDarkness ?? true };
  return m;
}

/**
 * Fresnel 半透明（量子類物件）。預設 ignoreDarkness = true。
 * @param {{ color?, opacity?:number, power?:number, intensity?:number, ignoreDarkness?:boolean, animate?:boolean }} o
 */
export function hologram(o = {}) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const base = asColorNode(o.color ?? 0x7fe8ff);
  const fres = pow(float(1).sub(abs(dot(normalView, positionViewDirection))), o.power ?? 2.2);
  const scan = o.animate === false ? float(1) : sin(positionWorld.y.mul(40).sub(U.timeSec.mul(3))).mul(0.12).add(0.88);
  const col = base.mul(fres.mul(o.intensity ?? 1.8).add(0.25)).mul(scan);
  m.colorNode = nightMask(col, { ignoreDarkness: o.ignoreDarkness ?? true, lit: false });
  m.opacityNode = clamp(fres.add(o.opacity ?? 0.18), 0, 1);
  m.userData.qb = { kind: 'hologram', ignoreDarkness: o.ignoreDarkness ?? true };
  return m;
}

/**
 * 海面（原型 shader）：依深度貼圖決定淺／深海顏色、岸邊泡沫、水底光紋、浪峰亮帶與高光。
 * 深度貼圖：RGBA8，R = 水深 / 0.8，G = 離岸距離（格）/ 1.5，B = 陸地遮罩。尺寸對應 COLS × ROWS 地圖。
 * 平面 geometry 需為 COLS × ROWS、置於地圖中心（positionLocal.xz ∈ [-COLS/2, COLS/2]）。
 * @returns {{ material, setDepthTexture(tex), offset: Uniform<Vector2> }} offset：該地圖的 world 位移（波紋跨地圖連續）
 */
export function waterSurface({ depthTexture, cols = COLS, rows = ROWS, ignoreDarkness = false } = {}) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const offset = uniform(new THREE.Vector2(0, 0));
  const tileXZ = positionLocal.xz.add(vec2(cols / 2, rows / 2));
  const wxz = tileXZ.add(offset);
  const t = U.timeSec;
  const waveH = sin(wxz.x.mul(1.3).add(t.mul(1.1))).mul(0.5)
    .add(sin(wxz.y.mul(1.7).sub(t.mul(0.9))).mul(0.35))
    .add(sin(wxz.x.add(wxz.y).mul(2.3).add(t.mul(1.7))).mul(0.15));
  m.positionNode = positionLocal.add(vec3(0, waveH.mul(0.022), 0));
  const samp = texture(depthTexture, tileXZ.div(vec2(cols, rows)));
  const nodes = Fn(() => {
    const depth = samp.r.mul(0.8), dist = samp.g.mul(1.5);
    const dX = cos(wxz.x.mul(1.3).add(t.mul(1.1))).mul(0.65).add(cos(wxz.x.add(wxz.y).mul(2.3).add(t.mul(1.7))).mul(0.345));
    const dZ = cos(wxz.y.mul(1.7).sub(t.mul(0.9))).mul(0.595).add(cos(wxz.x.add(wxz.y).mul(2.3).add(t.mul(1.7))).mul(0.345));
    const nd = mx_noise_float(vec3(wxz.mul(3.2), t.mul(0.5)));
    const N = normalize(vec3(dX.mul(-0.14).add(nd.mul(0.06)), 1.0, dZ.mul(-0.14).sub(nd.mul(0.06))));
    const L = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);
    const H = normalize(L.add(vec3(...CAM_DIR)));
    const deepness = smoothstep(0.10, 0.60, depth);
    const col = mix(color('#2cc6ee'), color('#1a6aa3'), deepness).toVar();
    const crest = smoothstep(0.25, 0.8, mx_noise_float(vec3(wxz.x.mul(0.9).add(t.mul(0.22)), wxz.y.mul(1.7), t.mul(0.18))));
    col.assign(mix(col, color('#5fc8ee'), crest.mul(0.22).mul(deepness)));
    const caus = pow(float(1).sub(abs(mx_noise_float(vec3(wxz.mul(2.4), t.mul(0.45))))), 7.0);
    col.assign(col.add(vec3(0.55, 0.8, 0.85).mul(caus).mul(mix(0.22, 0.1, deepness))));
    col.assign(mix(col, color('#4fd2f0'), deepness.mul(float(1).sub(deepness)).mul(4.0).mul(0.22)));
    col.assign(mix(col, color('#a8ecf6'), float(1).sub(smoothstep(0.0, 0.55, dist)).mul(0.25)));
    const NH = max(dot(N, H), 0.0);
    col.assign(col.mul(dot(N, L).mul(0.22).add(0.86)).add(pow(NH, 70.0).mul(0.28)).add(pow(NH, 700.0).mul(1.1)));
    const n = mx_noise_float(vec3(wxz.mul(2.2), t.mul(0.35)));
    const w = float(0.085).add(sin(t.mul(1.25).add(n.mul(4.0))).mul(0.035));
    const foamLine = float(1).sub(smoothstep(w.mul(0.45), w, dist));
    const bands = smoothstep(0.62, 0.95, sin(dist.mul(24.0).sub(t.mul(2.1)).add(n.mul(2.5))))
      .mul(float(1).sub(smoothstep(0.08, 0.40, dist))).mul(0.7);
    const speck = step(0.5, mx_noise_float(vec3(wxz.mul(9.0), t.mul(0.6)))).mul(float(1).sub(smoothstep(0.10, 0.32, dist))).mul(0.55);
    const foam = clamp(foamLine.add(bands).add(speck), 0.0, 1.0);
    col.assign(mix(col, vec3(1.0, 1.0, 1.0), foam.mul(0.92)));
    return vec4(col, max(mix(0.62, 0.72, deepness), foam.mul(0.95)));
  })();
  m.colorNode = nightMask(nodes.rgb, { ignoreDarkness, lit: false });
  m.opacityNode = nodes.a;
  m.userData.qb = { kind: 'water', ignoreDarkness };
  return { material: m, offset, setDepthTexture(tex) { samp.value = tex; }, get depthTexture() { return samp.value; } };
}

/**
 * Inverted hull 輪廓線：複製一份背面朝外、沿法線外擴的網格掛在 mesh 底下。
 * 線條細（預設 0.012 world unit）、顏色偏深而非純黑；一樣套夜晚遮罩。
 * SkinnedMesh 會綁同一副骨架（實驗性）。回傳 hull 網格（dispose 時連同材質一起釋放）。
 */
export function outline(mesh, { color: c = 0x2a2420, width = 0.012, ignoreDarkness = false } = {}) {
  const ws = new THREE.Vector3(); mesh.updateWorldMatrix(true, false); mesh.getWorldScale(ws);
  const w = width / Math.max(1e-4, (ws.x + ws.y + ws.z) / 3);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  m.positionNode = positionLocal.add(normalLocal.mul(w));
  m.colorNode = nightMask(color(c), { ignoreDarkness, lit: false });
  m.userData.qb = { kind: 'outline', ignoreDarkness };
  let hull;
  if (mesh.isSkinnedMesh) { hull = new THREE.SkinnedMesh(mesh.geometry, m); hull.bind(mesh.skeleton, mesh.bindMatrix); }
  else if (mesh.isInstancedMesh) { hull = new THREE.InstancedMesh(mesh.geometry, m, mesh.count); hull.instanceMatrix = mesh.instanceMatrix; }
  else hull = new THREE.Mesh(mesh.geometry, m);
  hull.name = (mesh.name || 'mesh') + ':outline';
  hull.userData.sharedGeo = true; hull.castShadow = false; hull.receiveShadow = false;
  hull.frustumCulled = mesh.frustumCulled;
  mesh.add(hull);
  return hull;
}

// ── GLB 材質命名約定 ──
// GLB 裡的材質名稱決定用哪種 toon 色。TINT 表有的名稱用表中顏色（原型為微縮風微調過的配色），
// 沒有的用 GLB 自己的 base color。頂點色（手刷 AO）會乘上去。
export const TINT = Object.freeze({
  // 小野人（原型定案）
  Skin: '#e2a57a', SkinNose: '#d48d62', Hair: '#4a3324', Beard: '#3d2a1d',
  Leaf: '#6cb85f', LeafDark: '#47944a', Vine: '#3f6b2e', Wood: '#9a6a3c', WoodKnot: '#5e3d22',
  EyeWhite: '#f6efe2', Iris: '#1c130d', Mouth: '#6a2a1c',
  // 通用名稱（之後的角色、動物；未定色者用 GLB base color）
  Eye: '#1c130d', Skirt: '#6cb85f',
});

/**
 * 把 GLB 場景裡每個 Mesh 的材質換成 toon。
 * @param {THREE.Object3D} root
 * @param {{ tint?:Object, colorFor?:(srcMaterial, name)=>Node|null, castShadow?:boolean, receiveShadow?:boolean,
 *           underwater?:boolean, transparent?:boolean, darkAt?:'fragment'|'object', ignoreDarkness?:boolean, outline?:Object|boolean }} o
 * @returns {THREE.Material[]} 新建的材質（dispose 用）
 */
export function fromGLTF(root, o = {}) {
  const tint = o.tint ?? TINT, made = [], cache = new Map();
  root.traverse(obj => {
    if (!obj.isMesh) return;
    const src = obj.material, name = src.name || '';
    const key = name + '|' + (src.vertexColors ? 1 : 0) + '|' + src.side;
    let m = o.transparent ? null : cache.get(key);   // 透明（要個別調 opacity）時不共用
    if (!m) {
      let col = o.colorFor ? o.colorFor(src, name) : null;
      if (!col) {
        const base = tint[name] ? color(tint[name]) : color(src.color ? src.color.getHex() : 0xffffff);
        col = src.vertexColors ? base.mul(vertexColor().xyz) : base;
      }
      m = toon({ colorNode: col, side: src.side, name, underwater: o.underwater, transparent: o.transparent, darkAt: o.darkAt, ignoreDarkness: o.ignoreDarkness });
      made.push(m); if (!o.transparent) cache.set(key, m);
    }
    obj.material = m;
    obj.castShadow = o.castShadow ?? true;
    obj.receiveShadow = o.receiveShadow ?? false;
    if (o.outline) outline(obj, o.outline === true ? {} : o.outline);
  });
  return made;
}

/** 背景天色漸層（原型：mix('#f1f4ea', '#a9cfdc', screenUV.y)）。回傳 { top, bottom } 兩個 color uniform。 */
export function createSky(scene) {
  const top = uniform(new THREE.Color(0xf1f4ea)), bottom = uniform(new THREE.Color(0xa9cfdc));
  scene.backgroundNode = mix(top, bottom, screenUV.y);
  return { top, bottom };
}

/** 方便以 ctx.materials 取用 */
export const materials = { U, updateUniforms, toonGradient, darknessAt, nightMask, underwater, toon, unlit, glow, hologram, waterSurface, outline, fromGLTF, TINT, createSky };
export default materials;
