// M7a 螃蟹地面 decal：洞口（小凹洞＋周圍散沙）與足跡（細小點狀印痕，漸淡）。
// 對應 v1.1 drawOneCrabBurrow / drawCrabTrails。材質用 Lambert → 跟著場景光變暗（夜晚自然變黑）。
import * as THREE from 'three';

export const DECAL_CONFIG = {
  burrowSize: 0.5,          // 洞口 decal 邊長（u）
  footprintLifeFrames: 1800, // v1.1 CRAB_FOOTPRINT_LIFETIME（60fps ≈ 30 秒）
  footprintAlpha: 0.32,      // 最濃時的不透明度（v1.1 線條 0.22；點狀較小所以略加深）
  footprintDot: 0.03,        // 單一點印直徑（u）
  footprintSide: 0.05,       // 左右腳印離中線距離
  maxDots: 2400,
};

let _burrowTex = null;
function burrowTexture() {
  if (_burrowTex) return _burrowTex;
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
    const light = rnd() < 0.6;
    g.fillStyle = light ? 'rgba(246,230,186,0.9)' : 'rgba(176,150,98,0.7)';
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
  _burrowTex = new THREE.CanvasTexture(cv);
  _burrowTex.colorSpace = THREE.SRGBColorSpace;
  return _burrowTex;
}

let _dotTex = null;
function dotTexture() {
  if (_dotTex) return _dotTex;
  const S = 32;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.6, 'rgba(255,255,255,0.85)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  _dotTex = new THREE.CanvasTexture(cv);
  return _dotTex;
}

const _flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
let _burrowMat = null;

export function createBurrowDecal() {
  if (!_burrowMat) {
    _burrowMat = new THREE.MeshLambertMaterial({
      map: burrowTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    _burrowMat.name = 'M_CrabBurrow';
  }
  const m = new THREE.Mesh(_flat, _burrowMat);
  m.name = 'CrabBurrow';
  m.scale.setScalar(DECAL_CONFIG.burrowSize);
  m.renderOrder = 1;
  m.receiveShadow = true;
  return m;
}

/** 點狀足跡：InstancedMesh＋每個 instance 的透明度（aAlpha）。 */
export class FootprintLayer {
  constructor(maxDots = DECAL_CONFIG.maxDots) {
    const geo = new THREE.InstancedBufferGeometry().copy(_flat);
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(maxDots), 1);
    this.alpha.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAlpha', this.alpha);
    const mat = new THREE.MeshLambertMaterial({
      color: 0x7a6040, map: dotTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    mat.name = 'M_CrabFootprint';
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute float aAlpha;\nvarying float vAlpha;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n  vAlpha = aAlpha;');
      sh.fragmentShader = 'varying float vAlpha;\n' + sh.fragmentShader.replace(
        '#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.a *= vAlpha;');
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, maxDots);
    this.mesh.name = 'CrabFootprints';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
    this.max = maxDots;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  /** points: [{ x, y, z, dx, dz, alpha }]，每點畫左右兩個小點（間隔錯開＝點狀爪印）。 */
  set(points) {
    const cfg = DECAL_CONFIG;
    let n = 0;
    for (let i = 0; i < points.length && n < this.max - 1; i++) {
      const p = points[i];
      if (p.alpha <= 0.004) continue;
      const len = Math.hypot(p.dx, p.dz) || 1;
      const sx = -p.dz / len, sz = p.dx / len;            // 側向單位向量
      const fx = p.dx / len, fz = p.dz / len;
      for (const side of [-1, 1]) {
        const stagger = side * 0.012 * (i % 2 ? 1 : -1);
        this._p.set(p.x + sx * cfg.footprintSide * side + fx * stagger, p.y + 0.004, p.z + sz * cfg.footprintSide * side + fz * stagger);
        const sc = cfg.footprintDot * (0.8 + 0.4 * ((i * 7 + (side > 0 ? 3 : 0)) % 5) / 5);
        this._s.set(sc, 1, sc * 0.8);
        this._q.setFromAxisAngle(this._up, Math.atan2(fx, fz));
        this._m.compose(this._p, this._q, this._s);
        this.mesh.setMatrixAt(n, this._m);
        this.alpha.array[n] = p.alpha * cfg.footprintAlpha / 0.22;
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alpha.needsUpdate = true;
  }
}

/** v1.1 足跡透明度曲線（drawCrabTrails）：前 70% 壽命維持 0.22，之後線性淡出。 */
export function footprintAlpha(ageFrames, lifeFrames = DECAL_CONFIG.footprintLifeFrames) {
  const t = ageFrames / lifeFrames;
  if (t >= 1) return 0;
  return t < 0.7 ? 0.22 : (1 - (t - 0.7) / 0.3) * 0.22;
}
