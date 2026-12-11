// ═══════════════════════════════════════════════════════════════════════════
// src/objects/structures/sandcastle.js — 沙堡（level 1–5）＋ 雷射沙堡
// ───────────────────────────────────────────────────────────────────────────
// state 欄位（v1.1 § 01c / § 01f）：
//   sandcastle   { gx, gy, level }   已蓋好的沙堡（level 1–5）
//   laserActive  boolean             沙堡進入雷射模式（5 層沙堡 + 量子小人合體）
//   laserCastle  { gx, gy }          沙堡雷射地面物件（可拾取／放下）
//   laserBeam    { fromGx, fromGy, toGx, toGy, startTime }（選用）射擊瞬間裝置閃亮、小人舉手
//   sandcastleGlowStart  number（選用）升層光芒起點（遊戲時間 ms）；省略時 View 自行偵測升層
//
// 外觀：
//   1 主樓 + 四角圓塔（桶狀圓頂）+ 拱門（v1.1 drawCastleBody）
//   2 加中央圓塔（第 2 層）＋ 塔頂旗
//   3 加外圍矮城牆（城垛、城門）＋ 前塔旗
//   4 加第 3 層小塔，四角塔改滴落式尖頂，旗子增加
//   5 加尖塔與大旗、牆面貝殼裝飾、底座卵石
//   雷射：第 5 級去尖塔，塔頂放量子裝置（發光晶體核心、環繞光環、塔身環狀能量紋），
//         整座不受夜晚遮罩（同 v1.1 __NO_DARK_SKIP 的 laserCastle）。
//         laserCastle 物件另含堡頂的量子小人剪影（v1.1 drawLaserCastleObject）；
//         sandcastle 雷射模式時，量子小人由量子小人自己的 View 畫在 LASER_PLATFORM_Y。
// 事件：'sandcastle:levelup' { gx, gy, level, x, y, z }、'sandcastle:laser' { gx, gy, x, y, z }
// ═══════════════════════════════════════════════════════════════════════════
import {
  Group, Mesh, InstancedMesh, Object3D, Color, Vector3, BufferGeometry, Float32BufferAttribute,
  CylinderGeometry, OctahedronGeometry, TorusGeometry, CapsuleGeometry, SphereGeometry, PlaneGeometry,
  DynamicDrawUsage,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getCastleGeometry, castleFlagSpots, castleHeight, CASTLE } from './sandGeometry.js';
import { cellPos, clamp01, makeRadialTexture, makeGroundPlane, faceCamera } from './common.js';

/** 雷射模式時，堡頂平台（量子小人站立處）相對地面的高度 */
export const LASER_PLATFORM_Y = CASTLE.tier3Top + 0.035;
/** 升層光芒持續時間（v1.1 SANDCASTLE_GLOW_MS） */
export const SANDCASTLE_GLOW_MS = 1000;

const MAX_FLAGS = 8;
const SAND_OUTLINE = '#5b4429';

export function createSandcastleView(ctx) {
  const { world, materials, events } = ctx;
  const object3d = new Group();
  object3d.name = 'Sandcastle';

  // ── 材質（全部來自 materials.js）──
  const mats = {
    // 沙堡最高 1.6u（L5）→ 依 ARCHITECTURE § 9.3 用 darkAnchor 'object'（整座依底部中心決定暗度）
    sand: materials.toon({ color: '#ffffff', vertexColors: true, outlineColor: SAND_OUTLINE, darkAnchor: 'object', name: 'wetSandCastle' }),
    sandLaser: materials.toon({
      color: '#ffffff', vertexColors: true, ignoreDarkness: true, emissive: '#ffcc66', emissiveIntensity: 0.06,
      outlineColor: SAND_OUTLINE, name: 'wetSandLaser',
    }),
    flag: materials.toon({ color: '#e0553d', side: 'double', outlineColor: '#5a1f14', darkAnchor: 'object', name: 'castleFlag' }),
    flagLaser: materials.toon({ color: '#e0553d', side: 'double', ignoreDarkness: true, outlineColor: '#5a1f14', name: 'castleFlagLaser' }),
    pole: materials.toon({ color: '#8b6a44', darkAnchor: 'object', name: 'driftwoodPole' }),
    poleLaser: materials.toon({ color: '#8b6a44', ignoreDarkness: true, name: 'driftwoodPoleLaser' }),
    crystal: materials.hologram({ color: '#ffd36a', opacity: 0.38, rim: 1.8, intensity: 1.7, ignoreDarkness: true, name: 'laserCrystal' }),
    person: materials.hologram({ color: '#ffd36a', opacity: 0.45, rim: 1.4, intensity: 1.3, ignoreDarkness: true, name: 'qpHologram' }),
  };

  // ── 共用（本 View 自有）geometry ──
  const own = [];
  const g = (geo) => { own.push(geo); return geo; };
  const poleGeo = g(new CylinderGeometry(0.007, 0.009, 0.17, 5).translate(0, 0.085, 0));
  const flagGeo = g(makePennantGeometry());
  const crystalGeo = g(new OctahedronGeometry(0.075, 0).scale(1, 2.0, 1));
  const coreGeo = g(new OctahedronGeometry(0.036, 0).scale(1, 1.7, 1));
  const orbitGeo = g(new TorusGeometry(0.15, 0.0055, 6, 56));
  const glowPlaneGeo = g(new PlaneGeometry(1, 1));
  const groundRingGeo = g(makeGroundPlane(1, 1));
  const discTex = makeRadialTexture('disc');
  const ringTex = makeRadialTexture('ring');
  // 沙堡不可見時的佔位 geometry（真正的 geometry 在第一次需要時才建立並快取）
  const emptyGeo = g(new BufferGeometry());
  emptyGeo.setAttribute('position', new Float32BufferAttribute([], 3));

  // 塔身環狀能量紋：三組（依序往上流動），每組合併成一個 geometry（兩座沙堡共用）
  let bandGroupGeos = null;
  function getBandGroupGeos() {
    if (bandGroupGeos) return bandGroupGeos;
    const C = CASTLE;
    const corners = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    const specs = [ // [x, y, z, r, group]
      ...corners.map(([sx, sz]) => [sx * C.turretPos, 0.3, sz * C.turretPos, turretRadiusAt(0.3) + 0.004, 0]),
      ...corners.map(([sx, sz]) => [sx * C.turretPos, 0.62, sz * C.turretPos, turretRadiusAt(0.62) + 0.004, 1]),
      [0, C.keepTop + 0.1, 0, C.donjonR * 1.045 + 0.004, 1],
      [0, C.donjonTop - 0.13, 0, C.donjonR * 1.005 + 0.004, 2],
      [0, C.tier3Top - 0.12, 0, C.tier3R * 1.01 + 0.004, 2],
    ];
    const lists = [[], [], []];
    for (const [x, y, z, r, gi] of specs) lists[gi].push(new TorusGeometry(r, 0.0065, 5, 48).rotateX(Math.PI / 2).translate(x, y, z));
    bandGroupGeos = lists.map((list) => {
      const merged = g(mergeGeometries(list, false));
      for (const geo of list) geo.dispose();
      return merged;
    });
    return bandGroupGeos;
  }

  // ── 一座沙堡（live 沙堡與 laserCastle 物件各用一組）──
  function makeSlot(name, withPerson) {
    const group = new Group();
    group.name = name;
    group.visible = false;
    const mesh = new Mesh(emptyGeo, mats.sand);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = name + '.body';
    group.add(mesh);

    const poles = new InstancedMesh(poleGeo, mats.pole, MAX_FLAGS);
    const flags = new InstancedMesh(flagGeo, mats.flag, MAX_FLAGS);
    poles.instanceMatrix.setUsage(DynamicDrawUsage);
    flags.instanceMatrix.setUsage(DynamicDrawUsage);
    poles.castShadow = flags.castShadow = true;
    poles.count = flags.count = 0;
    poles.frustumCulled = flags.frustumCulled = false;
    group.add(poles, flags);

    const device = makeDevice(withPerson);
    device.group.visible = false;
    group.add(device.group);

    object3d.add(group);
    return { group, mesh, poles, flags, device, key: null, spots: [], level: 0, laser: false, gx: null, gy: null };
  }

  /** 建立量子裝置（晶體核心、光環、能量紋、地面能量圈、選用的量子小人） */
  function makeDevice(withPerson) {
    const group = new Group();
    group.name = 'QuantumDevice';
    const top = new Group();
    top.position.y = LASER_PLATFORM_Y + (withPerson ? 0.36 : 0.2);
    group.add(top);

    const crystal = new Mesh(crystalGeo, mats.crystal);
    const coreMat = materials.glow({ color: '#fff0b0', intensity: 3.2, unique: true, name: 'laserCore' });
    const core = new Mesh(coreGeo, coreMat);
    const ringMatA = materials.glow({ color: '#ffc23d', intensity: 2.2, unique: true, name: 'laserOrbitA' });
    const ringMatB = materials.glow({ color: '#ffe08a', intensity: 1.8, unique: true, name: 'laserOrbitB' });
    const orbitA = new Mesh(orbitGeo, ringMatA);
    const orbitB = new Mesh(orbitGeo, ringMatB);
    orbitB.scale.setScalar(0.78);
    const halo = new Mesh(glowPlaneGeo, materials.unlit({
      map: discTex, color: new Color(1.6, 1.25, 0.55), blending: 'additive', ignoreDarkness: true,
      depthWrite: false, name: 'laserHalo',
    }));
    halo.scale.setScalar(0.55);
    top.add(crystal, core, orbitA, orbitB, halo);

    // 塔身環狀能量紋（三組，依序往上流動；每組一個 draw call）
    const bandMats = [0, 1, 2].map((i) => materials.glow({ color: '#ffcf55', intensity: 2.0, unique: true, name: 'laserBand' + i }));
    const bands = new Group();
    getBandGroupGeos().forEach((geo, gi) => bands.add(new Mesh(geo, bandMats[gi])));
    group.add(bands);

    // 地面能量圈
    const groundMat = materials.unlit({
      map: ringTex, color: new Color(1.4, 1.05, 0.35), blending: 'additive', ignoreDarkness: true,
      depthWrite: false, name: 'laserGroundRing',
    });
    const groundRing = new Mesh(groundRingGeo, groundMat);
    groundRing.scale.setScalar(1.12);
    groundRing.position.y = 0.012;
    group.add(groundRing);

    let person = null;
    if (withPerson) person = makePerson();
    if (person) { person.group.position.y = LASER_PLATFORM_Y; group.add(person.group); }

    return { group, top, crystal, core, coreMat, orbitA, orbitB, ringMatA, ringMatB, halo, bandMats, groundMat, person };
  }

  /** 堡頂量子小人剪影（金色 hologram；v1.1 drawLaserCastleObject 的小人） */
  function makePerson() {
    const group = new Group();
    group.name = 'LaserCastlePerson';
    // 身體（軀幹＋頭＋雙腿）合併成一個 geometry；手臂分開（射擊時舉手）
    const parts = [
      new CapsuleGeometry(0.034, 0.06, 4, 10).translate(0, 0.075, 0),
      new SphereGeometry(0.03, 12, 8).translate(0, 0.165, 0),
      new CapsuleGeometry(0.013, 0.03, 3, 6).translate(-0.018, 0.02, 0),
      new CapsuleGeometry(0.013, 0.03, 3, 6).translate(0.018, 0.02, 0),
    ];
    const bodyGeo = g(mergeGeometries(parts, false));
    for (const geo of parts) geo.dispose();
    const armGeo = g(new CapsuleGeometry(0.011, 0.05, 3, 6).translate(0, -0.03, 0));
    const body = new Mesh(bodyGeo, mats.person);
    const armL = new Mesh(armGeo, mats.person);
    const armR = new Mesh(armGeo, mats.person);
    armL.position.set(-0.04, 0.115, 0);
    armR.position.set(0.04, 0.115, 0);
    group.add(body, armL, armR);
    group.rotation.y = Math.PI / 4; // 面向鏡頭（+X+Z 之間）
    return { group, armL, armR };
  }

  const live = makeSlot('Sandcastle.live', false);
  const obj = makeSlot('Sandcastle.laserObject', true);

  // ── 升層光芒 ──
  const glowMat = materials.unlit({
    map: discTex, color: new Color(2.2, 2.0, 1.4), blending: 'additive', ignoreDarkness: true,
    depthWrite: false, name: 'castleLevelGlow',
  });
  const glow = new Mesh(glowPlaneGeo, glowMat);
  glow.name = 'Sandcastle.levelGlow';
  glow.visible = false;
  glow.renderOrder = 10;
  object3d.add(glow);
  let glowStart = -Infinity;
  let glowCell = null;
  let lastGlowStartState = null;

  // ── 狀態追蹤 ──
  let prevCastle = null; // { gx, gy, level }
  let prevLaser = false;
  const _v = new Vector3();
  const _o = new Object3D();

  function updateSlot(slot, s, nowMs, firing) {
    if (!s) { slot.group.visible = false; slot.gx = null; return; }
    slot.group.visible = true;
    if (slot.gx !== s.gx || slot.gy !== s.gy) {
      cellPos(world, s.gx, s.gy, slot.group.position);
      slot.gx = s.gx; slot.gy = s.gy;
    }
    const key = s.laser ? 'laser' : String(s.level);
    if (slot.key !== key) {
      slot.mesh.geometry = getCastleGeometry(s.laser ? 'laser' : s.level);
      slot.mesh.material = s.laser ? mats.sandLaser : mats.sand;
      slot.poles.material = s.laser ? mats.poleLaser : mats.pole;
      slot.flags.material = s.laser ? mats.flagLaser : mats.flag;
      // 雷射模式：第 5 級的旗子去掉中央尖塔那一面（頂端換成量子裝置）
      slot.spots = s.laser
        ? castleFlagSpots(5).filter((f) => !(f.x === 0 && f.z === 0))
        : castleFlagSpots(s.level);
      slot.poles.count = slot.flags.count = Math.min(MAX_FLAGS, slot.spots.length);
      slot.key = key;
      slot.device.group.visible = s.laser;
    }
    animateFlags(slot, nowMs);
    if (s.laser) animateDevice(slot.device, nowMs, firing);
  }

  function animateFlags(slot, nowMs) {
    const t = nowMs * 0.001;
    const wind = materials.uniforms?.uWind?.value;
    const baseYaw = wind ? -Math.atan2(wind.y, wind.x) : -0.4;
    for (let i = 0; i < slot.poles.count; i++) {
      const f = slot.spots[i];
      _o.position.set(f.x, f.y, f.z);
      _o.rotation.set(0, 0, 0);
      _o.scale.setScalar(f.s);
      _o.updateMatrix();
      slot.poles.setMatrixAt(i, _o.matrix);
      const flutter = Math.sin(t * 5.3 + i * 1.7) * 0.22 + Math.sin(t * 11.1 + i) * 0.08;
      _o.rotation.set(0, baseYaw + flutter, 0);
      _o.scale.set(f.s * (0.92 + 0.08 * Math.sin(t * 7.7 + i * 2.3)), f.s, f.s);
      _o.updateMatrix();
      slot.flags.setMatrixAt(i, _o.matrix);
    }
    slot.poles.instanceMatrix.needsUpdate = true;
    slot.flags.instanceMatrix.needsUpdate = true;
  }

  function animateDevice(d, nowMs, firing) {
    const t = nowMs * 0.001;
    const fire = firing; // 0..1
    d.top.position.y = (d.person ? LASER_PLATFORM_Y + 0.36 : LASER_PLATFORM_Y + 0.2) + Math.sin(t * 2.1) * 0.015;
    d.crystal.rotation.y = t * 0.9;
    d.core.rotation.y = -t * 2.2;
    d.coreMat.opacity = clamp01(0.75 + 0.25 * Math.sin(t * 4.2) + fire * 0.6);
    d.core.scale.setScalar(1 + fire * 0.5);
    d.orbitA.rotation.set(1.15, t * 1.6, 0.25);
    d.orbitB.rotation.set(-0.9, -t * 2.3, 0.6);
    d.ringMatA.opacity = 0.65 + 0.35 * Math.sin(t * 3.1);
    d.ringMatB.opacity = 0.65 + 0.35 * Math.sin(t * 3.1 + 2.0);
    // 能量紋由下往上流動
    for (let i = 0; i < d.bandMats.length; i++) {
      const ph = ((t * 0.9 - i * 0.28) % 1 + 1) % 1;
      d.bandMats[i].opacity = clamp01(0.25 + 0.75 * Math.pow(Math.sin(ph * Math.PI), 4) + fire * 0.5);
    }
    d.groundMat.opacity = 0.35 + 0.2 * Math.sin(t * 2.4) + fire * 0.4;
    d.halo.scale.setScalar(0.5 + 0.06 * Math.sin(t * 4.2) + fire * 0.35);
    faceCamera(d.halo);
    if (d.person) {
      const up = fire > 0;
      const a = up ? Math.PI * 0.85 : 0.35;
      d.person.armL.rotation.z = -a;
      d.person.armR.rotation.z = a;
    }
  }

  function startGlow(gx, gy, level, nowMs) {
    glowStart = nowMs;
    glowCell = { gx, gy, level };
  }

  function updateGlow(nowMs) {
    const gp = (nowMs - glowStart) / SANDCASTLE_GLOW_MS;
    if (!glowCell || gp < 0 || gp >= 1) { glow.visible = false; return; }
    const a = Math.sin(gp * Math.PI);
    cellPos(world, glowCell.gx, glowCell.gy, glow.position);
    glow.position.y += castleHeight(glowCell.level) * 0.55;
    const s = 1.5 + gp * 1.1;
    glow.scale.set(s, s, s);
    glowMat.opacity = 0.9 * a;
    glow.visible = true;
    faceCamera(glow);
  }

  function firingAmount(beam, gx, gy, nowMs) {
    if (!beam || beam.fromGx !== gx || beam.fromGy !== gy) return 0;
    const e = nowMs - beam.startTime;
    return e >= 0 && e < 400 ? 1 - e / 400 : 0;
  }

  return {
    object3d,
    sync(state, dtMs, nowMs) {
      const sc = state.sandcastle || null;
      const laserOn = !!(sc && state.laserActive);
      const level = sc ? Math.max(1, Math.min(5, sc.level | 0 || 1)) : 0;

      // 升層 / 進入雷射模式 → 光芒 + 事件
      if (sc && prevCastle && prevCastle.gx === sc.gx && prevCastle.gy === sc.gy) {
        if (level > prevCastle.level) {
          startGlow(sc.gx, sc.gy, level, nowMs);
          cellPos(world, sc.gx, sc.gy, _v);
          events?.emit('sandcastle:levelup', { gx: sc.gx, gy: sc.gy, level, x: _v.x, y: _v.y, z: _v.z });
        }
        if (laserOn && !prevLaser) {
          startGlow(sc.gx, sc.gy, 5, nowMs);
          cellPos(world, sc.gx, sc.gy, _v);
          events?.emit('sandcastle:laser', { gx: sc.gx, gy: sc.gy, x: _v.x, y: _v.y, z: _v.z });
        }
      }
      if (sc && typeof state.sandcastleGlowStart === 'number' && state.sandcastleGlowStart !== lastGlowStartState) {
        lastGlowStartState = state.sandcastleGlowStart;
        startGlow(sc.gx, sc.gy, level, state.sandcastleGlowStart);
      }
      prevCastle = sc ? { gx: sc.gx, gy: sc.gy, level } : null;
      prevLaser = laserOn;

      const beam = state.laserBeam || null;
      updateSlot(live, sc ? { gx: sc.gx, gy: sc.gy, level, laser: laserOn } : null, nowMs,
        sc ? firingAmount(beam, sc.gx, sc.gy, nowMs) : 0);
      const lc = state.laserCastle || null;
      updateSlot(obj, lc ? { gx: lc.gx, gy: lc.gy, level: 5, laser: true } : null, nowMs,
        lc ? firingAmount(beam, lc.gx, lc.gy, nowMs) : 0);
      updateGlow(nowMs);
    },
    dispose() {
      for (const geo of own) geo.dispose();
      discTex.dispose();
      ringTex.dispose();
      live.poles.dispose(); live.flags.dispose(); obj.poles.dispose(); obj.flags.dispose();
      object3d.removeFromParent();
    },
  };
}

/** 四角塔在高度 y 的半徑（上窄下寬） */
function turretRadiusAt(y) {
  const t = clamp01(y / CASTLE.turretTop);
  return CASTLE.turretR0 + (CASTLE.turretR1 - CASTLE.turretR0) * t;
}

/** 三角旗（燕尾）：旗桿在 x = 0，旗面往 +X 飄，雙面 */
function makePennantGeometry() {
  const geo = new BufferGeometry();
  const top = 0.165, bot = 0.1, len = 0.12, notch = 0.085;
  const mid = (top + bot) / 2;
  const v = [
    0, top, 0, len, top - 0.008, 0.004, notch, mid, 0.002,
    0, top, 0, notch, mid, 0.002, 0, bot, 0,
    0, bot, 0, notch, mid, 0.002, len, bot + 0.004, 0.004,
  ];
  geo.setAttribute('position', new Float32BufferAttribute(v, 3));
  geo.computeVertexNormals();
  return geo;
}
