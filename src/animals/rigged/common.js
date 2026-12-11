// ═══════════════════════════════════════════════════════════════════════════
// src/animals/rigged/common.js — M7a 骨架動物共用工具
// ───────────────────────────────────────────────────────────────────────────
//   loadAnimal(ctx, path, outlineColors)  ctx.assets.instantiate ＋ 依材質名稱指定輪廓色
//   AnimController                         AnimationMixer 包裝：crossfade、one-shot、刷時間（scrub）
//   createBlobShadow(ctx, radius)          地面圓形陰影（materials.unlit，透明度可逐幀調）
//   FadeBuckets                            「會淡出的小東西」（足跡、水紋）：依透明度分桶的 InstancedMesh
//   damp / dampAngle / followPos …         位置與朝向插值
// 規則（docs/ARCHITECTURE.md §15、src/core/view.js）：材質只從 ctx.materials 取得，
// 不寫 GLSL、不自己做輪廓；時間一律毫秒。
// ═══════════════════════════════════════════════════════════════════════════
import {
  AnimationMixer, LoopOnce, MathUtils, CanvasTexture, PlaneGeometry, Mesh, InstancedMesh,
  DynamicDrawUsage, DoubleSide,
} from 'three';
import { vecToYaw, WATER_Y, TERRAIN } from '../../core/units.js';

// ── GLB ────────────────────────────────────────────────────────────────────
/**
 * 取得一份可獨立播放動作的模型。
 * GLB 的材質已由 materials.fromGLTF() 依名稱換成 toon（Eye / Teeth / Mouth 不畫輪廓）；
 * 因為顏色全在頂點色、base color 是白色，自動輪廓色會變成灰色，所以這裡依材質名稱
 * 改用 ctx.materials.toon() 建立「同設定＋指定 outlineColor」的材質（工廠快取，所有複本共用）。
 * @param {any} ctx  ViewContext
 * @param {string} path  專案根目錄相對路徑，例如 'assets/models/crab.glb'
 * @param {Record<string,string>} [outlineColors]  材質名稱 → 輪廓色
 */
export async function loadAnimal(ctx, path, outlineColors = {}) {
  const inst = await ctx.assets.instantiate(path);
  inst.scene.traverse((o) => {
    if (!o.isMesh) return;
    // 蒙皮網格的包圍球是綁定姿勢算的，動作（俯衝、甩尾）會超出 → 不做視錐剔除（數量很少）
    if (o.isSkinnedMesh) o.frustumCulled = false;
    if (Array.isArray(o.material)) o.material = o.material.map((m) => withOutline(ctx, m, outlineColors));
    else o.material = withOutline(ctx, o.material, outlineColors);
  });
  return inst;
}

function withOutline(ctx, m, outlineColors) {
  const qb = m.userData?.qb;
  const oc = outlineColors[m.name];
  if (!qb || qb.kind !== 'toon' || !qb.outline || !oc) return m;
  return ctx.materials.toon({
    name: m.name, color: m.color, vertexColors: m.vertexColors, side: m.side === DoubleSide ? 'double' : 'front',
    outline: true, outlineColor: oc, darkAnchor: qb.darkAnchor ?? 'object', ignoreDarkness: !!qb.ignoreDarkness,
  });
}

// ── 動作控制 ───────────────────────────────────────────────────────────────
/**
 * 一個 AnimationMixer＋具名 action；play() 以 crossfade 切換。
 * oneShots：只播一次、停在最後一格的動作。update() 收毫秒。
 */
export class AnimController {
  constructor(root, clips, { oneShots = [] } = {}) {
    this.mixer = new AnimationMixer(root);
    this.actions = {};
    for (const clip of clips) {
      const a = this.mixer.clipAction(clip);
      if (oneShots.includes(clip.name)) { a.setLoop(LoopOnce, 1); a.clampWhenFinished = true; }
      this.actions[clip.name] = a;
    }
    this.current = null;
    this.currentName = null;
  }

  has(name) { return !!this.actions[name]; }
  get names() { return Object.keys(this.actions); }

  /** 切到 name；已在播且未要求 restart → 只更新 timeScale。fade 單位：秒。 */
  play(name, { fade = 0.25, timeScale = 1, restart = false } = {}) {
    const next = this.actions[name];
    if (!next) return null;
    if (next === this.current && !restart) {
      next.paused = false;
      next.timeScale = timeScale;
      return next;
    }
    const prev = this.current;
    next.reset();
    next.enabled = true;
    next.paused = false;
    next.timeScale = timeScale;
    next.setEffectiveWeight(1);
    next.play();
    if (prev && prev !== next) {
      if (fade > 0) next.crossFadeFrom(prev, fade, false);
      else prev.stop();
    } else if (prev === next && fade > 0) {
      next.fadeIn(fade);
    }
    this.current = next;
    this.currentName = name;
    return next;
  }

  /** 以 0..1 直接指定動作時間並暫停（兔子 hopT 同步、螃蟹探頭停格）。 */
  scrub(name, t01, { fade = 0.12 } = {}) {
    const a = this.play(name, { fade });
    if (!a) return null;
    a.paused = true;
    a.time = MathUtils.clamp(t01, 0, 1) * a.getClip().duration;
    return a;
  }

  /** 目前動作進度 0..1 */
  progress() {
    const a = this.current;
    return a ? a.time / a.getClip().duration : 0;
  }

  /** one-shot 是否播完 */
  finished() {
    const a = this.current;
    return !!a && a.loop === LoopOnce && a.time >= a.getClip().duration - 1e-3;
  }

  update(dtMs) { this.mixer.update(dtMs / 1000); }

  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.mixer.getRoot()); }
}

// ── 插值 ───────────────────────────────────────────────────────────────────
/** 指數平滑（lambda 為 1/秒、dt 為秒） */
export function damp(a, b, lambda, dt) { return a + (b - a) * (1 - Math.exp(-lambda * dt)); }

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function dampAngle(a, b, lambda, dt) { return a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt)); }

/** 平滑跟隨目標位置；距離過大（瞬移、換圖）直接跳過去。 */
export function followPos(cur, target, lambda, dt, snapDist = 3) {
  if (cur.distanceToSquared(target) > snapDist * snapDist) cur.copy(target);
  else cur.lerp(target, 1 - Math.exp(-lambda * dt));
  return cur;
}

/**
 * v1.1 的格座標角度（atan2(dgy, dgx)）→ yaw（模型正面 +Z）。
 * gridToWorld 是平移（x = gx − 9.5、z = gy − 8.5），所以 (dgx, dgy) 直接就是 (dx, dz)。
 */
export function gridAngleToYaw(angle) { return vecToYaw(Math.cos(angle), Math.sin(angle)); }

/** 格座標位移 → yaw；位移太小回傳 null */
export function gridDeltaToYaw(dgx, dgy) {
  if (Math.abs(dgx) + Math.abs(dgy) < 1e-5) return null;
  return vecToYaw(dgx, dgy);
}

/**
 * 格子（可為小數）→ world；y = 地表（水格為水面）。地圖外（VOID）回傳 null 的 ground 資訊：
 * out.y 設為 WATER_Y（v1.1 地圖外是海），回傳值表示「腳下是否有地」。
 */
export function groundAt(world, gx, gy, out) {
  world.gridToWorld(gx, gy, out);
  const t = world.tileAt(Math.round(gx), Math.round(gy));
  if (t === TERRAIN.VOID) { out.y = WATER_Y; return false; }
  return true;
}

/** 可重現的亂數（mulberry32）：截圖與測試需要確定性 */
export function makeRandom(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── 地面 blob 陰影 ─────────────────────────────────────────────────────────
/** 柔邊圓形貼圖（黑色、alpha 由中心向外淡出）；呼叫端負責 dispose */
export function makeRadialTexture(size = 64, stops = [[0, 1], [0.55, 0.75], [1, 0]]) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [t, a] of stops) grd.addColorStop(t, `rgba(255,255,255,${a})`);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return new CanvasTexture(cv);
}

const _flatGeo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
export function flatQuad() { return _flatGeo; }

/**
 * 地面陰影斑：unlit（黑）＋柔邊貼圖，unique 材質 → 可逐幀調 opacity。
 * 只給「飛在空中、shadow map 表現不出高度」的海鷗用；其他動物用引擎的太陽陰影。
 */
export function createBlobShadow(ctx, radius, texture) {
  const mat = ctx.materials.unlit({
    color: '#000000', map: texture, transparent: true, opacity: 0, depthWrite: false, unique: true,
    name: 'm7aBlobShadow',
  });
  const mesh = new Mesh(_flatGeo, mat);
  mesh.name = 'BlobShadow';
  mesh.renderOrder = 2;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.radius = radius;
  mesh.visible = false;
  return {
    mesh,
    /** 位置（地面 y）、縮放倍率、不透明度 */
    set(x, groundY, z, scale, opacity) {
      mesh.position.set(x, groundY + 0.012, z);
      mesh.scale.setScalar(radius * 2 * scale);
      mat.opacity = opacity;
      mesh.visible = opacity > 0.003;
    },
    hide() { mesh.visible = false; },
    dispose() { mat.dispose(); mesh.removeFromParent(); },
  };
}

// ── 會淡出的小東西：依透明度分桶 ─────────────────────────────────────────
/**
 * 足跡、水紋這類「數量多、各自透明度不同」的小平面。
 * 每個透明度等級一個 InstancedMesh（materials.unlit，共享快取材質），
 * 逐幀 begin() → push(matrix, alpha01) → end()；alpha 量化成 levels 級（肉眼看不出階梯）。
 */
export class FadeBuckets {
  /**
   * @param {any} ctx
   * @param {import('three').BufferGeometry} geometry
   * @param {{ color: string, maxOpacity: number, levels?: number, capacity?: number, name: string, renderOrder?: number }} o
   */
  constructor(ctx, geometry, o) {
    this.levels = o.levels ?? 6;
    this.capacity = o.capacity ?? 512;
    this.meshes = [];
    this.counts = new Array(this.levels).fill(0);
    for (let i = 0; i < this.levels; i++) {
      const mat = ctx.materials.unlit({
        color: o.color, opacity: (o.maxOpacity * (i + 1)) / this.levels, transparent: true, depthWrite: false,
        name: `${o.name}_${i}`,
      });
      const im = new InstancedMesh(geometry, mat, this.capacity);
      im.name = `${o.name}_${i}`;
      im.instanceMatrix.setUsage(DynamicDrawUsage);
      im.count = 0;
      im.frustumCulled = false;
      im.renderOrder = o.renderOrder ?? 2;
      im.castShadow = false;
      im.receiveShadow = false;
      this.meshes.push(im);
    }
  }

  addTo(parent) { for (const m of this.meshes) parent.add(m); return this; }

  begin() { this.counts.fill(0); }

  /** alpha01：0..1（相對 maxOpacity） */
  push(matrix, alpha01) {
    if (alpha01 <= 0.02) return;
    const lv = Math.min(this.levels - 1, Math.round(alpha01 * this.levels) - 1);
    if (lv < 0) return;
    const n = this.counts[lv];
    if (n >= this.capacity) return;
    this.meshes[lv].setMatrixAt(n, matrix);
    this.counts[lv] = n + 1;
  }

  end() {
    for (let i = 0; i < this.levels; i++) {
      const m = this.meshes[i];
      m.count = this.counts[i];
      m.visible = m.count > 0;
      if (m.count) m.instanceMatrix.needsUpdate = true;
    }
  }

  get total() { return this.counts.reduce((a, b) => a + b, 0); }

  dispose() { for (const m of this.meshes) { m.dispose(); m.removeFromParent(); } }
}

