// ═══════════════════════════════════════════════════════════════════════════
// src/animals/rigged/crabDecals.js — M7a 螃蟹地面 decal
// ───────────────────────────────────────────────────────────────────────────
// 洞口（凹洞＋周圍被挖出的散沙；v1.1 drawOneCrabBurrow）與點狀足跡（漸淡；v1.1 drawCrabTrails）。
// 洞口：一個 InstancedMesh（toon＋貼圖，跟沙地一樣受光）；足跡：FadeBuckets（unlit 分桶）。
// 兩者都在夜晚遮罩內（materials 內建），不需要另外處理晝夜。
// ═══════════════════════════════════════════════════════════════════════════
import { CanvasTexture, SRGBColorSpace, InstancedMesh, CircleGeometry, Matrix4, Quaternion, Vector3, DynamicDrawUsage } from 'three';
import { FadeBuckets, flatQuad } from './common.js';

export const DECAL_CONFIG = {
  burrowSize: 0.5,            // 洞口 decal 邊長（u）
  footprintLifeFrames: 1800,  // v1.1 CRAB_FOOTPRINT_LIFETIME（60fps ≈ 30 秒）
  footprintOpacity: 0.5,     // 最濃時的不透明度（v1.1 線條 0.22；點狀較小所以略加深）
  footprintColor: '#6a5234',
  footprintDot: 0.042,        // 單一點印直徑（u）
  footprintSide: 0.055,       // 左右爪印離中線距離
  maxDots: 1600,
};

/** v1.1 足跡透明度曲線（drawCrabTrails）：前 70% 壽命維持 0.22，之後線性淡出。 */
export function footprintAlpha(ageFrames, lifeFrames = DECAL_CONFIG.footprintLifeFrames) {
  const t = ageFrames / lifeFrames;
  if (t >= 1 || t < 0) return 0;
  return t < 0.7 ? 0.22 : (1 - (t - 0.7) / 0.3) * 0.22;
}

function burrowTexture() {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const cx = S / 2, cy = S / 2;
  // 被挖出的散沙（洞口周圍較淺的沙色環＋顆粒）
  const ring = g.createRadialGradient(cx, cy, S * 0.12, cx, cy, S * 0.42);
  ring.addColorStop(0, 'rgba(236,214,160,0.95)');
  ring.addColorStop(0.55, 'rgba(232,210,155,0.55)');
  ring.addColorStop(1, 'rgba(232,210,155,0)');
  g.fillStyle = ring;
  g.beginPath(); g.ellipse(cx, cy, S * 0.42, S * 0.38, 0, 0, Math.PI * 2); g.fill();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const a = rnd() * Math.PI * 2, r = S * (0.2 + rnd() * 0.26);
    g.fillStyle = rnd() < 0.6 ? 'rgba(246,230,186,0.9)' : 'rgba(176,150,98,0.7)';
    g.beginPath(); g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9, 1 + rnd() * 2.2, 0, Math.PI * 2); g.fill();
  }
  // 洞緣陰影＋洞口
  g.fillStyle = 'rgba(150,120,70,0.55)';
  g.beginPath(); g.ellipse(cx, cy + 1, S * 0.17, S * 0.15, 0, 0, Math.PI * 2); g.fill();
  const hole = g.createRadialGradient(cx, cy + 2, 1, cx, cy + 2, S * 0.13);
  hole.addColorStop(0, 'rgba(38,26,14,1)');
  hole.addColorStop(0.7, 'rgba(66,46,24,0.97)');
  hole.addColorStop(1, 'rgba(110,84,48,0.9)');
  g.fillStyle = hole;
  g.beginPath(); g.ellipse(cx, cy + 2, S * 0.13, S * 0.11, 0, 0, Math.PI * 2); g.fill();
  // 洞口後緣的亮邊（凹陷感）
  g.strokeStyle = 'rgba(250,236,196,0.8)';
  g.lineWidth = 2;
  g.beginPath(); g.ellipse(cx, cy - 1, S * 0.15, S * 0.12, 0, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** 所有洞口共用一個 InstancedMesh */
export class BurrowLayer {
  constructor(ctx, capacity = 32) {
    this.texture = burrowTexture();
    const mat = ctx.materials.toon({
      map: this.texture, transparent: true, depthWrite: false, outline: false, name: 'm7aCrabBurrow',
    });
    this.material = mat;
    this.mesh = new InstancedMesh(flatQuad(), mat, capacity);
    this.mesh.name = 'CrabBurrows';
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.capacity = capacity;
    this._m = new Matrix4();
    this._s = new Vector3();
    this._q = new Quaternion();
    this._p = new Vector3();
  }

  /** list: [{ x, y, z, rot, scale }] */
  set(list) {
    const n = Math.min(list.length, this.capacity);
    for (let i = 0; i < n; i++) {
      const b = list[i];
      const s = DECAL_CONFIG.burrowSize * (b.scale ?? 1);
      this._p.set(b.x, b.y + 0.006, b.z);
      this._q.setFromAxisAngle(_up, b.rot ?? 0);
      this._s.set(s, 1, s);
      this.mesh.setMatrixAt(i, this._m.compose(this._p, this._q, this._s));
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() { this.mesh.dispose(); this.mesh.removeFromParent(); this.material.dispose(); this.texture.dispose(); }
}

const _up = new Vector3(0, 1, 0);

/** 點狀足跡：每個軌跡點畫左右兩個小圓點（前後錯開＝爪印） */
export class FootprintLayer {
  constructor(ctx) {
    this.geometry = new CircleGeometry(0.5, 7).rotateX(-Math.PI / 2);
    this.buckets = new FadeBuckets(ctx, this.geometry, {
      color: DECAL_CONFIG.footprintColor, maxOpacity: DECAL_CONFIG.footprintOpacity, levels: 6,
      capacity: DECAL_CONFIG.maxDots, name: 'm7aCrabFootprint', renderOrder: 1,
    });
    this._m = new Matrix4();
    this._q = new Quaternion();
    this._s = new Vector3();
    this._p = new Vector3();
  }

  addTo(parent) { this.buckets.addTo(parent); return this; }

  /** points: [{ x, y, z, dx, dz, alpha }]（alpha 為 v1.1 的 0..0.22） */
  set(points) {
    const cfg = DECAL_CONFIG;
    this.buckets.begin();
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.alpha <= 0.004) continue;
      const len = Math.hypot(p.dx, p.dz) || 1;
      const fx = p.dx / len, fz = p.dz / len;
      const sx = -fz, sz = fx;                       // 側向單位向量
      this._q.setFromAxisAngle(_up, Math.atan2(fx, fz));
      for (const side of [-1, 1]) {
        const stagger = side * 0.012 * (i % 2 ? 1 : -1);
        this._p.set(p.x + sx * cfg.footprintSide * side + fx * stagger, p.y + 0.008,
          p.z + sz * cfg.footprintSide * side + fz * stagger);
        const sc = cfg.footprintDot * (0.8 + (0.4 * ((i * 7 + (side > 0 ? 3 : 0)) % 5)) / 5);
        this._s.set(sc, 1, sc * 0.8);
        this.buckets.push(this._m.compose(this._p, this._q, this._s), p.alpha / 0.22);
      }
    }
    this.buckets.end();
  }

  get count() { return this.buckets.total; }

  dispose() { this.buckets.dispose(); this.geometry.dispose(); }
}
