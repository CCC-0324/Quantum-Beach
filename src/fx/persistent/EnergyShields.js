// M8 FX — spherical energy barriers with hit ripples (state-driven, one draw call).
// v1.1 ref: addEnergyShield / drawEnergyShields (pale-blue hex shield flash on hit,
// 500 ms, fade in 30% / out 70%). In 3D: geodesic sphere, fresnel rim, cell lines,
// a ripple ring that travels over the surface from each hit point.
// Energy barrier: ignores the night mask (v1.1 draws it after ndClear()).

import * as THREE from 'three/webgpu';
import {
  attribute, float, vec3, vec4, max, min, abs, exp, acos, dot, clamp, smoothstep, step, select, mix,
  normalize, positionGeometry, modelViewMatrix, varying, Fn, If, Discard, frontFacing,
} from 'three/tsl';
import { FxNodeMaterial } from '../core/GpuParticlePool.js';

const STRIDE = 16; // centre.xyz radius | hit0.xyz t | hit1.xyz t | born removed base _   (times: ms, view clock)
export const SHIELD_FAR = 1e9; // ms: 'not removed'

function geodesic(detail = 2) {
  const g = new THREE.IcosahedronGeometry(1, detail); // already non-indexed
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const n = g.attributes.position.count;
  const bary = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) bary[i * 3 + (i % 3)] = 1;
  g.setAttribute('bary', new THREE.BufferAttribute(bary, 3));
  return g;
}

export class EnergyShields {
  /** @param {{ materials: any, uMs: any }} o  uMs = view clock (ms) */
  constructor({ materials, uMs }, maxShields = 16) {
    this.max = maxShields;
    this.data = new Float32Array(maxShields * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);

    const base = geodesic(2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('bary', base.attributes.bary);
    ['sA', 'sB', 'sC', 'sD'].forEach((k, i) => geo.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geo.instanceCount = 0;
    this.geometry = geo;

    const A = attribute('sA', 'vec4'), B = attribute('sB', 'vec4'), C = attribute('sC', 'vec4'), D = attribute('sD', 'vec4');
    const t = uMs.mul(0.001); // shader maths in seconds
    const centre = A.xyz, radius = A.w;
    const born = D.x.mul(0.001), removed = D.y.mul(0.001), baseAlpha = D.z;

    // pop-in (ease-out-back) & fade-out on removal
    const k = clamp(t.sub(born).div(0.28), 0.0, 1.0);
    const k1 = k.sub(1.0);
    const pop = float(1.0).add(k1.mul(k1).mul(k1).mul(2.7)).add(k1.mul(k1).mul(1.7));
    const gone = float(1.0).sub(smoothstep(removed, removed.add(0.3), t));
    const n = normalize(positionGeometry);
    const world = centre.add(n.mul(radius.mul(pop)));

    // normal blending (not additive) so the barrier stays blue over bright sand by day
    const m = new FxNodeMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
    });
    m.name = 'fx_energyShields';
    m.fxPositionView = modelViewMatrix.mul(vec4(world, 1.0)).xyz;

    const vN = varying(n, 'vShN');
    const vNV = varying(modelViewMatrix.mul(vec4(n, 0.0)).xyz, 'vShNV');
    const vBary = varying(attribute('bary', 'vec3'), 'vShBary');
    const vH0 = varying(B, 'vShH0');
    const vH1 = varying(C, 'vShH1');
    const vLevel = varying(vec4(baseAlpha, gone.mul(step(born, t)), pop, 0.0), 'vShLevel');

    const hit = (h, nn) => {
      const age = t.sub(h.w.mul(0.001));
      const live = step(0.0, age);
      const ang = acos(clamp(dot(nn, normalize(h.xyz)), -1.0, 1.0));
      const front = age.mul(2.6);
      const ring = float(1.0).sub(smoothstep(0.0, 0.3, abs(ang.sub(front))))
        .mul(float(1.0).sub(smoothstep(0.0, 0.9, age))).mul(live);
      const spot = exp(ang.mul(-5.0)).mul(exp(age.mul(-6.0))).mul(live);
      const flash = exp(age.mul(-3.2)).mul(live);
      return vec3(ring, spot, flash);
    };

    const shade = Fn(() => {
      const nn = normalize(vN);
      const fres = float(1.0).sub(abs(normalize(vNV).z)).pow(2.2);
      const edge = min(min(vBary.x, vBary.y), vBary.z);
      const grid = float(1.0).sub(smoothstep(0.0, 0.07, edge));
      const h0 = hit(vH0, nn);
      const h1 = hit(vH1, nn);
      const ring = max(h0.x, h1.x);
      const spot = max(h0.y, h1.y);
      const flash = max(h0.z, h1.z);
      const base = vLevel.x;
      const glowAmt = base.mul(fres.mul(0.55).add(grid.mul(0.16)).add(0.04))
        .add(flash.mul(fres.mul(0.4).add(grid.mul(0.25)).add(0.05)))
        .add(ring.mul(grid.mul(0.5).add(0.6)))
        .add(spot.mul(0.9));
      const facing = select(frontFacing, float(1.0), float(0.45));
      const lvl = glowAmt.mul(vLevel.y).mul(facing);
      If(lvl.lessThan(0.003), () => { Discard(); });
      const lines = mix(vec3(0.3, 0.62, 1.0), vec3(0.8, 0.93, 1.0), grid.mul(0.4));
      const rgb = mix(lines, vec3(0.45, 0.95, 1.0), clamp(ring.add(spot), 0.0, 1.0));
      return vec4(rgb, clamp(lvl, 0.0, 0.95));
    })();
    m.colorNode = vec4(shade.xyz, 1.0);
    m.opacityNode = shade.w;
    materials.adopt(m, { ignoreDarkness: true });

    this.mesh = new THREE.Mesh(geo, m);
    this.mesh.name = 'fx:energyShields';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  /**
   * @param {Array<{pos:{x,y,z}, radius:number, born:number, removed:number, base:number,
   *                 hits: Array<{dir:{x,y,z}, t:number}>}>} list   times in ms (view clock)
   */
  write(list) {
    const n = Math.min(list.length, this.max);
    const a = this.data;
    for (let i = 0; i < n; i++) {
      const s = list[i];
      const o = i * STRIDE;
      a[o] = s.pos.x; a[o + 1] = s.pos.y; a[o + 2] = s.pos.z; a[o + 3] = s.radius;
      const h0 = s.hits[s.hits.length - 1];
      const h1 = s.hits[s.hits.length - 2];
      writeHit(a, o + 4, h0);
      writeHit(a, o + 8, h1);
      a[o + 12] = s.born; a[o + 13] = s.removed ?? SHIELD_FAR; a[o + 14] = s.base; a[o + 15] = 0;
    }
    if (n > 0) {
      this.buffer.clearUpdateRanges();
      this.buffer.addUpdateRange(0, n * STRIDE);
      this.buffer.needsUpdate = true;
    }
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
  }

  dispose() {
    this.geometry.dispose();
    this.mesh.material.dispose();
  }
}

function writeHit(a, o, h) {
  if (!h) { a[o] = 0; a[o + 1] = 1; a[o + 2] = 0; a[o + 3] = -SHIELD_FAR; return; }
  a[o] = h.dir.x; a[o + 1] = h.dir.y; a[o + 2] = h.dir.z; a[o + 3] = h.t;
}
