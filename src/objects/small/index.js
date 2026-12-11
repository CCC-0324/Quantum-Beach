// ═══════════════════════════════════════════════════════════════════════════
// src/objects/small/index.js — M6a 地面小物件 View
// ───────────────────────────────────────────────────────────────────────────
//   const small = createSmallObjectsView(ctx);
//   scene.add(small.object3d);
//   small.sync(state, dtMs, nowMs);              // 每幀；state 欄位見 docs/modules/m6a-small-objects.md
//   const rock = small.makeHeldMesh('pebble', { shade: 173 });   // 掛到角色 socket_hand
//   const club = small.makeHeldMesh('wood', { frameIdx: 2 });
//   small.dispose();
//
// 涵蓋 v1.1：§05 鵝卵石、§05b 木頭與浮木、§06 投擲中的石頭/木頭、§07 貝殼與碎片刀、
//            §08 籃子、§08b 漁網（地上 / 拋擲中 / 撒在淺海）與小水灘、§12 椰子纖維、§15 肉。
// 全部程序生成；重複物件一律 InstancedMesh（每種幾何變體一個池）。
// sync() 只讀 state，不修改；時間一律用 nowMs（遊戲時鐘，與 state 內 born 等欄位同一個時鐘）。
// ═══════════════════════════════════════════════════════════════════════════
import {
  Group, Mesh, InstancedMesh, PlaneGeometry, InstancedBufferAttribute, DynamicDrawUsage,
  Matrix4, Quaternion, Vector3, Color, Euler,
} from 'three/webgpu';
import { instancedDynamicBufferAttribute } from 'three/tsl';
import { WATER_Y, HALF_COLS, HALF_ROWS, gridToWorld } from '../../core/units.js';

import { createSmallMaterials } from './materials.js';
import { InstancePool } from './lib/pool.js';
import { hash2 } from './lib/rng.js';
import { v1OffsetToGrid, groundY, resolveThrow, throwPoint, THROW_K } from './lib/coords.js';
import { createPebbleGeometry, PEBBLE_VARIANTS, pebbleVariantFromShade, pebbleTintFromShade } from './geometry/pebble.js';
import { createWoodGeometry, WOOD_VARIANTS } from './geometry/wood.js';
import { createShellGeometry, createShardGeometry, SHELL_VARIANTS } from './geometry/shell.js';
import { createFiberGeometry, FIBER_VARIANTS } from './geometry/fiber.js';
import { createBasketGeometry } from './geometry/basket.js';
import { createNetGeometry } from './geometry/net.js';
import { createMeatGeometry } from './geometry/meat.js';
import { createPuddleGeometry } from './geometry/puddle.js';

/** 尺寸表（world unit；1 格 = 1）。由 v1.1 像素尺寸換算後依 3D 比例微調，暫定、可調。 */
export const SMALL_SIZES = Object.freeze({
  pebble: 0.1,          // 鵝卵石縮放（幾何長約 2.6 → 長 0.26u、高 0.08u；ART_DIRECTION 0.15–0.3u）
  wood: 0.68,           // 漂流木縮放（幾何長約 1.23 → 0.84u；ART_DIRECTION 0.7–0.9u）
  woodFloat: 0.58,      // 浮木（→ 0.71u；v1.1 浮木圖比地上小：× 0.11 vs × 0.13）
  shell: [0.2, 0.18, 0.18], // 螺旋 / 扇貝 / 蛤蜊 → 長 0.2 / 0.18 / 0.16u（ART_DIRECTION 0.12–0.2u）
  shard: 0.2, shardSharp: 0.22, // 碎片刀 → 長約 0.16 / 0.22u
  fiber: 0.5,           // 椰子纖維團（含毛邊直徑約 0.5u、團身約 0.3u）
  basket: 0.74,         // 籃子幾何寬 0.61 → 0.45u（ART_DIRECTION），含提把高 0.55u
  meat: 0.3,            // 帶骨肉（幾何長 1.2 → 0.36u）
  netGround: 0.43,      // v1.1 rx 17px
  netThrow: 0.43,
  netDeployed: 0.38,    // v1.1 rx 15px
  puddle: 0.33,         // v1.1 RX 13px
});

/** v1.1 浮木時序（§05b） */
export const FLOAT_SINK_DELAY = 500;
export const FLOAT_RISE_DURATION = 700;
export const FLOAT_BOB_PERIOD = 1800;

const PUDDLE_CAPACITY = 96;
const SHADOW_CAPACITY = 48;
const EMPTY = Object.freeze({});
const TAU = Math.PI * 2;
const arr = (a) => (Array.isArray(a) ? a : (a instanceof Set ? [...a] : []));

// 暫存（避免每幀配置）
const _m = new Matrix4(), _m2 = new Matrix4();
const _q = new Quaternion(), _q2 = new Quaternion(), _q3 = new Quaternion();
const _p = new Vector3(), _s = new Vector3(), _c = new Color();
const _e = new Euler();
const _w = { x: 0, y: 0, z: 0 };
const _off = { dgx: 0, dgy: 0 };
const _tp = { x: 0, y: 0, z: 0 };
const AX_Y = new Vector3(0, 1, 0), AX_Z = new Vector3(0, 0, 1), AX_X = new Vector3(1, 0, 0);

/**
 * @param {import('../../core/view.js').ViewContext} ctx
 */
export function createSmallObjectsView(ctx) {
  const { world, materials } = ctx;
  const M = createSmallMaterials(materials);
  const root = new Group();
  root.name = 'M6a_SmallObjects';

  // ── 幾何（本部件擁有，dispose 時釋放）──────────────────────────────────
  const geoms = [];
  const own = (g) => { geoms.push(g); return g; };
  const pebbleGeo = Array.from({ length: PEBBLE_VARIANTS }, (_, i) => own(createPebbleGeometry(i)));
  const pebbleCY = pebbleGeo.map((g) => (g.boundingBox.min.y + g.boundingBox.max.y) / 2);
  const woodGeo = Array.from({ length: WOOD_VARIANTS }, (_, i) => own(createWoodGeometry(i)));
  const woodMinY = woodGeo.map((g) => g.boundingBox.min.y);
  const shellGeo = Array.from({ length: SHELL_VARIANTS }, (_, i) => own(createShellGeometry(i)));
  const shardGeo = [own(createShardGeometry(false)), own(createShardGeometry(true))];
  const fiberGeo = Array.from({ length: FIBER_VARIANTS }, (_, i) => own(createFiberGeometry(i)));
  const basketGeo = own(createBasketGeometry(1));
  const meatGeo = own(createMeatGeometry());
  const meatMinY = meatGeo.boundingBox.min.y;
  const netGeo = own(createNetGeometry());
  const pud = createPuddleGeometry(0);
  own(pud.water); own(pud.rim);
  const shadowGeo = own(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2));

  // ── 逐 instance 屬性（水灘淡入、圓影透明度）───────────────────────────
  const puddleFade = new InstancedBufferAttribute(new Float32Array(PUDDLE_CAPACITY), 1);
  puddleFade.setUsage(DynamicDrawUsage);
  const shadowAlpha = new InstancedBufferAttribute(new Float32Array(SHADOW_CAPACITY), 1);
  shadowAlpha.setUsage(DynamicDrawUsage);
  const puddleWaterMat = M.makePuddleWater(instancedDynamicBufferAttribute(puddleFade, 'float'));
  const puddleRimMat = M.makePuddleRim(instancedDynamicBufferAttribute(puddleFade, 'float'));
  const shadowMat = M.makeShadowBlob(instancedDynamicBufferAttribute(shadowAlpha, 'float'));

  // ── InstancedMesh 池 ───────────────────────────────────────────────────
  const pools = [];
  const pool = (geo, mat, name, opt = {}) => { const p = new InstancePool(root, geo, mat, { name, ...opt }); pools.push(p); return p; };
  const P = {
    pebble: pebbleGeo.map((g, i) => pool(g, M.pebble, `m6a_pebble_${i}`, { colors: true, capacity: 16 })),
    wood: woodGeo.map((g, i) => pool(g, M.wood, `m6a_wood_${i}`, { capacity: 4 })),
    woodFloat: woodGeo.map((g, i) => pool(g, M.woodFloat, `m6a_woodFloat_${i}`, { capacity: 2, castShadow: false })),
    shell: shellGeo.map((g, i) => pool(g, M.pearl, `m6a_shell_${i}`, { capacity: 4 })),
    shard: shardGeo.map((g, i) => pool(g, M.shardPearl, `m6a_shard_${i ? 'sharp' : 'dull'}`, { capacity: 4 })),
    fiber: fiberGeo.map((g, i) => pool(g, M.fiber, `m6a_fiber_${i}`, { capacity: 8 })),
    basket: pool(basketGeo, M.basket, 'm6a_basket', { capacity: 4 }),
    meat: pool(meatGeo, M.meat, 'm6a_meat', { capacity: 4 }),
    meatFloat: pool(meatGeo, M.meatFloat, 'm6a_meatFloat', { capacity: 2, castShadow: false }),
    puddleRim: pool(pud.rim, puddleRimMat, 'm6a_puddleRim', { capacity: PUDDLE_CAPACITY, fixedCapacity: true, castShadow: false, renderOrder: 1 }),
    puddle: pool(pud.water, puddleWaterMat, 'm6a_puddle', { capacity: PUDDLE_CAPACITY, fixedCapacity: true, castShadow: false, renderOrder: 2 }),
    shadow: pool(shadowGeo, shadowMat, 'm6a_flyShadow', { capacity: SHADOW_CAPACITY, fixedCapacity: true, castShadow: false, receiveShadow: false, renderOrder: 1 }),
  };

  // ── 漁網（同時最多各一張：地上、拋擲中、撒在淺海）──────────────────────
  const makeNetMesh = (name) => {
    const n = M.makeNet(`m6a_${name}`);
    const mesh = new Mesh(netGeo, n.material);
    mesh.name = `m6a_${name}`;
    mesh.frustumCulled = false;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.visible = false;
    root.add(mesh);
    return { mesh, u: n.u };
  };
  const nets = {
    ground: makeNetMesh('netGround'),
    throw: makeNetMesh('netThrow'),
    deployed: makeNetMesh('netDeployed'),
  };

  // 投擲解析快取（以狀態物件本身為 key；狀態每幀重建也沒關係，只是少了快取）
  const throwCache = new WeakMap();
  const resolveCached = (a, k) => {
    let r = throwCache.get(a);
    if (!r || r._born !== a.born || r._tgx !== a.tgx || r._tgy !== a.tgy) {
      r = resolveThrow(a, world, k, {});
      r._born = a.born; r._tgx = a.tgx; r._tgy = a.tgy;
      throwCache.set(a, r);
    }
    return r;
  };

  // ── 共用：物件在格子上的基準位置（含 v1.1 像素偏移）──────────────────
  function cellPos(o, out, useOffset = true) {
    if (useOffset) v1OffsetToGrid(o.ox ?? 0, o.oy ?? 0, _off); else { _off.dgx = 0; _off.dgy = 0; }
    gridToWorld(o.gx + _off.dgx, o.gy + _off.dgy, undefined, _w);
    out.set(_w.x, groundY(world, o.gx, o.gy), _w.z);
    return out;
  }
  const yawQ = (yaw, q = _q) => q.setFromAxisAngle(AX_Y, yaw);
  /**
   * 地上 / 浮在水面的木頭朝向：v1.1 有 4 個 frameIdx（不同擺向的圖），這裡對應 4 個偏角。
   * 等角鏡頭下長軸若接近螢幕垂直方向會看起來像「立著」，所以限制在螢幕水平方向
   * （world (1,0,−1)，yaw = π/4）±50° 內，粗端朝左或朝右由 hash 決定。
   */
  const WOOD_YAW_OFF = [-0.7, -0.25, 0.25, 0.7];
  const woodYaw = (frameIdx, h) => {
    const fi = ((frameIdx % 4) + 4) % 4;
    const flip = h > 0.5 ? Math.PI : 0;
    return Math.PI / 4 + WOOD_YAW_OFF[fi] + (((h * 2) % 1) - 0.5) * 0.3 + flip;
  };

  // ── 各種物件的擺放 ───────────────────────────────────────────────────
  function pushPebble(shade, pos, quat, sRx = 4, sRy = 3, pivotCenter = false, jitterKey = 0) {
    const v = pebbleVariantFromShade(shade);
    const R = SMALL_SIZES.pebble;
    const kx = (sRx || 4) / 4, ky = (sRy || 3) / 3;
    _s.set(R * kx, R * ky, R * kx * 0.88);
    _m.compose(pos, quat, _s);
    if (pivotCenter) _m.multiply(_m2.makeTranslation(0, -pebbleCY[v], 0));
    const t = pebbleTintFromShade(shade);
    const j = 1 + (hash2(jitterKey, shade, 21) - 0.5) * 0.1;
    _c.setRGB(t[0] * j, t[1] * j, t[2] * j);
    P.pebble[v].push(_m, _c);
  }

  function pushWood(frameIdx, pos, quat, scale, poolSet = P.wood) {
    const v = (((frameIdx ?? 0) % WOOD_VARIANTS) + WOOD_VARIANTS) % WOOD_VARIANTS;
    _s.set(scale, scale, scale);
    _m.compose(pos, quat, _s);
    poolSet[v].push(_m);
    return v;
  }

  const SPIN_MAIN_WOOD = Math.PI * 4;   // v1.1：主投擲木頭轉兩圈
  const SPIN_SEC_WOOD = Math.PI * 3;    // v1.1：二次彈飛 1.5 圈
  const SPIN_PEBBLE = Math.PI * 3;      // 3D 新增：石頭翻滾

  /** 一個飛行中物件（石頭或木頭）＋ 地面圓影 */
  function pushFlying(a, k, nowMs, isMain) {
    const dur = a.duration || 500;
    const t = Math.min(1, Math.max(0, (nowMs - (a.born ?? nowMs)) / dur));
    const r = resolveCached(a, k);
    throwPoint(r, t, _tp);
    _p.set(_tp.x, _tp.y, _tp.z);
    // 長軸對齊水平前進方向，繞側向軸翻滾
    const yaw = Math.atan2(-r.dirZ, r.dirX);
    _q2.setFromAxisAngle(AX_Y, yaw);
    let size;
    if (a.isWood) {
      const spin = t * (isMain ? SPIN_MAIN_WOOD : SPIN_SEC_WOOD);
      _q3.setFromAxisAngle(AX_Z, -spin);
      _q.copy(_q2).multiply(_q3);
      pushWood(a.woodFrameIdx ?? 0, _p, _q, SMALL_SIZES.wood);
      size = 0.5;
    } else {
      const spin = t * SPIN_PEBBLE * (isMain ? 1 : 0.8);
      _q3.setFromAxisAngle(AX_Z, -spin);
      _q.copy(_q2).multiply(_q3);
      _q3.setFromAxisAngle(AX_X, Math.sin(t * Math.PI * 2) * 0.4);
      _q.multiply(_q3);
      pushPebble(a.shade ?? 173, _p, _q, 4, 3, true, a.born ?? 0);
      size = 0.24;
    }
    // 地面圓影：高度越高越淡、越小（v1.1 陰影 alpha 0.25 × (1 - 0.3t)）
    const gx = _p.x + HALF_COLS, gy = _p.z + HALF_ROWS;
    const gyY = groundY(world, gx, gy);
    const h = Math.max(0, _p.y - gyY);
    const k2 = 1 / (1 + h * 0.9);
    _s.set(size * (0.6 + 0.4 * k2), 1, size * (0.6 + 0.4 * k2) * (a.isWood ? 0.55 : 0.8));
    _q.setFromAxisAngle(AX_Y, a.isWood ? yaw : 0);
    _m.compose(_p.set(_p.x, gyY + 0.012, _p.z), _q, _s);
    const i = P.shadow.push(_m);
    if (i >= 0) shadowAlpha.array[i] = (isMain ? 0.3 : 0.24) * (1 - t * 0.3) * (0.45 + 0.55 * k2);
  }

  function syncNets(state, nowMs) {
    // 地上待拾取：攤平、邊緣極輕微起伏
    const gn = state.groundNet;
    const G = nets.ground;
    if (gn && Number.isFinite(gn.gx)) {
      cellPos(gn, _p, false);
      G.mesh.position.set(_p.x, _p.y + 0.012, _p.z);
      G.mesh.scale.setScalar(SMALL_SIZES.netGround);
      G.u.uOpen.value = 1;
      G.u.uSpin.value = hash2(gn.gx, gn.gy, 31) * TAU;
      G.u.uBowl.value = -0.02;           // 中央略微隆起（皺摺感）
      G.u.uWave.value = 0.018;
      G.u.uSeed.value = gn.gx * 1.7 + gn.gy;
      G.u.uTiltX.value = 0; G.u.uTiltZ.value = 0;
      G.mesh.visible = true;
    } else G.mesh.visible = false;

    // 拋擲中：沿拋物線飛、邊飛邊展開（v1.1 openness = min(1, 1.5t)）、緩慢旋轉
    const na = state.netThrowAnim;
    const N = nets.throw;
    if (na && !na.done) {
      const t = Math.min(1, Math.max(0, (nowMs - (na.born ?? nowMs)) / (na.duration || 580)));
      const r = resolveCached(na, THROW_K.net);
      throwPoint(r, t, _tp);
      const open = Math.min(1, t * 1.5);
      N.mesh.position.set(_tp.x, _tp.y + 0.02, _tp.z);
      N.mesh.scale.setScalar(SMALL_SIZES.netThrow);
      N.u.uOpen.value = open;
      N.u.uSpin.value = t * Math.PI * 0.8 + hash2(na.tgx, na.tgy, 7) * TAU;
      N.u.uBowl.value = 0.12 * open;     // 張開時像傘一樣中央略低
      N.u.uWave.value = 0.12 * open * (1 - open) * 4 + 0.01;
      N.u.uSeed.value = (na.born ?? 0) * 0.001;
      N.u.uTiltX.value = (r.dirX) * 0.18 * (1 - open);
      N.u.uTiltZ.value = (r.dirZ) * 0.18 * (1 - open);
      N.mesh.visible = true;
    } else N.mesh.visible = false;

    // 撒在淺海：碗狀下沉、傾斜方向緩慢繞圈 → 約 1/4 露出水面、載浮載沉
    const dn = state.deployedNet;
    const D = nets.deployed;
    if (dn && Number.isFinite(dn.gx)) {
      gridToWorld(dn.gx, dn.gy, undefined, _w);
      // 參數由面積估算：傾斜 0.30±0.04、碗深 0.25、浮沉 ±0.015 → 露出水面約 20~30%
      const bob = Math.sin(nowMs * 0.003 + dn.gx * 0.8) * 0.015;
      D.mesh.position.set(_w.x, WATER_Y + bob, _w.z);
      D.mesh.scale.setScalar(SMALL_SIZES.netDeployed);
      const a = nowMs * 0.0006 + dn.gx * 1.3 + dn.gy;
      const tilt = 0.3 + Math.sin(nowMs * 0.0013 + dn.gy) * 0.04;
      D.u.uOpen.value = 1;
      D.u.uSpin.value = hash2(dn.gx, dn.gy, 13) * TAU;
      D.u.uBowl.value = 0.25;
      D.u.uWave.value = 0.025;
      D.u.uSeed.value = dn.gx + dn.gy * 3.1;
      D.u.uTiltX.value = Math.cos(a) * tilt;
      D.u.uTiltZ.value = Math.sin(a) * tilt;
      D.mesh.visible = true;
    } else D.mesh.visible = false;
  }

  // ═════════════════════════════════════════════════════════════════════
  function sync(state, dtMs, nowMs) {
    const s = state || EMPTY;
    const now = Number.isFinite(nowMs) ? nowMs : (ctx.time?.nowMs ?? 0);
    for (const p of pools) p.begin();

    // §05 鵝卵石
    for (const pb of arr(s.pebbleObjects)) {
      cellPos(pb, _p);
      const yaw = hash2(pb.gx, pb.gy, 3) * TAU + (pb.angle || 0);
      pushPebble(pb.shade ?? 173, _p, yawQ(yaw), pb.sRx, pb.sRy, false, pb.gx * 31 + pb.gy);
    }

    // §05b 木頭（地面）
    for (const wd of arr(s.woodObjects)) {
      cellPos(wd, _p);
      const fi = wd.frameIdx ?? 0;
      const yaw = woodYaw(fi, hash2(wd.gx, wd.gy, 9));
      const sc = SMALL_SIZES.wood;
      const v = (((fi % WOOD_VARIANTS) + WOOD_VARIANTS) % WOOD_VARIANTS);
      _p.y += -woodMinY[v] * sc - 0.004;
      pushWood(fi, _p, yawQ(yaw), sc);
    }

    // §05b 浮木（sinking 隱藏 → rising 由水下升起 → floating 上下浮動並微傾）
    for (const fw of arr(s.floatingWoods)) {
      if (fw.phase === 'sinking') continue;
      gridToWorld(fw.gx, fw.gy, undefined, _w);
      const seed = hash2(fw.gx, fw.gy, 17);
      let y = WATER_Y - 0.018;
      let roll = 0, pitch = 0;
      if (fw.phase === 'rising') {
        const rs = fw.riseStart ?? ((fw.born ?? now) + FLOAT_SINK_DELAY);
        const t = Math.min(1, Math.max(0, (now - rs) / FLOAT_RISE_DURATION));
        const ease = 1 - (1 - t) * (1 - t);
        y -= (1 - ease) * 0.18;
        pitch = (1 - ease) * 0.5;
      } else {
        const fs = fw.floatStart ?? ((fw.born ?? now) + FLOAT_SINK_DELAY + FLOAT_RISE_DURATION);
        const ph = ((now - fs) / FLOAT_BOB_PERIOD) * TAU;
        y += Math.sin(ph) * 0.03;
        roll = Math.sin(ph * 0.8 + seed * 6) * 0.14;
        pitch = Math.cos(ph * 0.6 + seed * 4) * 0.07;
      }
      const yaw = woodYaw(fw.frameIdx ?? 0, seed);
      _e.set(roll, yaw, pitch, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(_w.x, y, _w.z);
      pushWood(fw.frameIdx ?? 0, _p, _q, SMALL_SIZES.woodFloat, P.woodFloat);
    }

    // §06 投擲中（主投擲 + 二次彈飛）
    const ta = s.throwAnim;
    if (ta && !ta.done && ta.phase !== 'landed') pushFlying(ta, THROW_K.main, now, true);
    for (const sa of arr(s.secondaryThrows)) if (sa && !sa.done) pushFlying(sa, THROW_K.secondary, now, false);

    // §07 貝殼
    for (const sh of arr(s.shellObjects)) {
      const v = (((sh.variant ?? 0) % SHELL_VARIANTS) + SHELL_VARIANTS) % SHELL_VARIANTS;
      cellPos(sh, _p);
      const sc = SMALL_SIZES.shell[v];
      _s.set(sc, sc, sc);
      _m.compose(_p, yawQ(hash2(sh.gx, sh.gy, 5) * TAU), _s);
      P.shell[v].push(_m);
    }
    // §07 碎片刀（isSharp = 磨利過，較細長）
    for (const sh of arr(s.shellShards)) {
      cellPos(sh, _p);
      const sc = sh.isSharp ? SMALL_SIZES.shardSharp : SMALL_SIZES.shard;
      _s.set(sc, sc, sc);
      const yaw = Number.isFinite(sh.angle) ? sh.angle : hash2(sh.gx, sh.gy, 19) * TAU;
      _m.compose(_p, yawQ(yaw), _s);
      P.shard[sh.isSharp ? 1 : 0].push(_m);
    }

    // §12 椰子纖維
    for (const y of arr(s.cottonYarnObjects)) {
      cellPos(y, _p);
      const v = Math.floor(hash2(y.gx, y.gy, 23) * FIBER_VARIANTS) % FIBER_VARIANTS;
      const sc = SMALL_SIZES.fiber * (0.9 + hash2(y.gx, y.gy, 29) * 0.2);
      _s.set(sc, sc, sc);
      _m.compose(_p, yawQ(hash2(y.gx, y.gy, 27) * TAU), _s);
      P.fiber[v].push(_m);
    }

    // §08 籃子（v1.1 有輕微上下浮動，提示可拾取）
    for (const bk of arr(s.basketObjects)) {
      cellPos(bk, _p, false);
      _p.y += 0.006 + (Math.sin(now * 0.002 + bk.gx * 0.5) * 0.5 + 0.5) * 0.03;
      const sc = SMALL_SIZES.basket;
      _s.set(sc, sc, sc);
      _m.compose(_p, yawQ(hash2(bk.gx, bk.gy, 37) * 0.8 - 0.4 + Math.PI * 0.25), _s);
      P.basket.push(_m);
    }

    // §15 肉（地面 / 漂浮在海面上）
    for (const m of arr(s.meatObjects)) {
      const sc = SMALL_SIZES.meat;
      _s.set(sc, sc, sc);
      if (m.inWater) {
        gridToWorld(m.gx, m.gy, undefined, _w);
        const bob = Math.sin(now * 0.003 + m.gx * 0.7) * 0.04;
        _p.set(_w.x, WATER_Y - 0.012 + bob, _w.z);
        const rock = Math.sin(now * 0.0021 + m.gy) * 0.12;
        _e.set(rock, hash2(m.gx, m.gy, 41) * TAU, 0.22 + Math.cos(now * 0.0017 + m.gx) * 0.08, 'YXZ');
        _q.setFromEuler(_e);
        _m.compose(_p, _q, _s);
        P.meatFloat.push(_m);
      } else {
        cellPos(m, _p);
        _p.y += -meatMinY * sc - 0.003;
        _m.compose(_p, yawQ(hash2(m.gx, m.gy, 43) * TAU), _s);
        P.meat.push(_m);
      }
    }

    // 💧 小水灘（淡入：fadeDur > 0 時 0 → 1）
    for (const pd of arr(s.puddles)) {
      cellPos(pd, _p, false);
      _p.y += 0.003;
      const fade = pd.fadeDur > 0 ? Math.min(1, Math.max(0, (now - (pd.born ?? now)) / pd.fadeDur)) : 1;
      const r = SMALL_SIZES.puddle;
      _s.set(r * (0.92 + hash2(pd.gx, pd.gy, 47) * 0.16), 1, r * (0.88 + hash2(pd.gx, pd.gy, 49) * 0.12));
      _m.compose(_p, yawQ(hash2(pd.gx, pd.gy, 51) * TAU), _s);
      P.puddleRim.push(_m);
      const i = P.puddle.push(_m);
      if (i >= 0) puddleFade.array[i] = fade;
    }

    // §08b 漁網
    syncNets(s, now);

    for (const p of pools) p.end();
    if (P.puddle.count) puddleFade.needsUpdate = true;
    if (P.shadow.count) shadowAlpha.needsUpdate = true;
  }

  // ═════════════════════════════════════════════════════════════════════
  // 手持模型（給角色 socket_hand）
  // ═════════════════════════════════════════════════════════════════════
  const held = new Set();
  /**
   * @param {'pebble'|'wood'} kind
   * @param {{ shade?: number, frameIdx?: number }} [opts]
   *   pebble：原點在石頭中心；wood：原點在握把（細端附近），長軸 +Y、粗端朝上（同 v1.1 wtsavage 的拿法）。
   * @returns {import('three').Group} 直接 add 到 socket；用完 removeFromParent() 並呼叫 userData.dispose()
   */
  function makeHeldMesh(kind, opts = {}) {
    const g = new Group();
    g.name = `m6a_held_${kind}`;
    let im;
    if (kind === 'pebble') {
      const shade = opts.shade ?? 173;
      const v = pebbleVariantFromShade(shade);
      im = new InstancedMesh(pebbleGeo[v], M.pebble, 1);
      const R = SMALL_SIZES.pebble;
      _m.compose(_p.set(0, 0, 0), _q.identity(), _s.set(R, R, R * 0.88));
      _m.multiply(_m2.makeTranslation(0, -pebbleCY[v], 0));
      im.setMatrixAt(0, _m);
      const t = pebbleTintFromShade(shade);
      im.setColorAt(0, _c.setRGB(t[0], t[1], t[2]));
    } else if (kind === 'wood') {
      const v = ((((opts.frameIdx ?? 0) % WOOD_VARIANTS) + WOOD_VARIANTS) % WOOD_VARIANTS);
      im = new InstancedMesh(woodGeo[v], M.wood, 1);
      const L = SMALL_SIZES.wood;
      // 幾何長軸 +X、細端在 +X。轉 -90° 讓粗端朝 +Y，再把握點（x = +0.36）移到原點
      _q.setFromAxisAngle(AX_Z, -Math.PI / 2);
      _m.compose(_p.set(0, 0.36 * L, 0), _q, _s.set(L, L, L));
      im.setMatrixAt(0, _m);
    } else {
      throw new Error(`[m6a] makeHeldMesh: 不支援的 kind「${kind}」（只支援 'pebble' | 'wood'）`);
    }
    im.name = `m6a_held_${kind}_mesh`;
    im.castShadow = true; im.receiveShadow = true;
    im.frustumCulled = false;
    g.add(im);
    g.userData.kind = kind;
    g.userData.dispose = () => { im.dispose(); g.removeFromParent(); held.delete(g); };
    held.add(g);
    return g;
  }

  function dispose() {
    for (const p of pools) p.dispose();
    for (const n of Object.values(nets)) n.mesh.removeFromParent();
    for (const g of [...held]) g.userData.dispose();
    for (const g of geoms) g.dispose();
    geoms.length = 0;
    root.removeFromParent();
  }

  return {
    object3d: root,
    sync,
    dispose,
    makeHeldMesh,
    /** 除錯 / 測試台用：各池的目前數量 */
    get stats() {
      const out = {};
      for (const p of pools) out[p.opt.name] = p.count;
      for (const [k, n] of Object.entries(nets)) out[`net_${k}`] = n.mesh.visible ? 1 : 0;
      return out;
    },
  };
}

export { pebbleVariantFromShade, pebbleTintFromShade } from './geometry/pebble.js';
export { resolveThrow, throwPoint, THROW_K, v1OffsetToGrid } from './lib/coords.js';
