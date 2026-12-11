// M8 FX — golden laser beams (state-driven, one instanced draw call).
// v1.1 ref: § 01f drawLaserBeam — 3 layers (wide 0.3α / core 0.7α / white centre 0.9α),
// 800 ms, fade in over the first 20% then out.
// Light: emissive (bloom), ignores the night mask (v1.1 draws it after ndClear()).

import * as THREE from 'three/webgpu';
import {
  attribute, float, vec2, vec3, vec4, length, normalize, max, abs, smoothstep, step, select, mix,
  positionGeometry, modelViewMatrix, varying, sin, clamp, Fn, If, Discard,
} from 'three/tsl';
import { FxNodeMaterial } from '../core/GpuParticlePool.js';

const STRIDE = 12; // from.xyz t0(ms) | to.xyz duration(ms) | width intensity seed _

export class LaserBeams {
  /** @param {{ materials: any, uMs: any }} o  uMs = view clock (ms) */
  constructor({ materials, uMs }, maxBeams = 16) {
    this.max = maxBeams;
    this.data = new Float32Array(maxBeams * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);

    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('lA', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    geo.setAttribute('lB', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    geo.setAttribute('lC', new THREE.InterleavedBufferAttribute(this.buffer, 4, 8));
    geo.instanceCount = 0;
    this.geometry = geo;

    const A = attribute('lA', 'vec4'), B = attribute('lB', 'vec4'), C = attribute('lC', 'vec4');
    const from = A.xyz, t0 = A.w, to = B.xyz, dur = B.w, width = C.x, intensity = C.y, seed = C.z;

    const p = uMs.sub(t0).div(max(dur, 1.0));
    const env = select(p.lessThan(0.2), p.div(0.2), float(1.0).sub(p.sub(0.2).div(0.8)));
    const alive = step(0.0, p).mul(step(p, 1.0));
    const flicker = float(0.88).add(sin(uMs.mul(0.057).add(seed.mul(13.0))).mul(0.12));
    const level = clamp(env, 0.0, 1.0).mul(alive).mul(flicker).mul(intensity);

    // camera-facing ribbon between the two endpoints, with round caps
    const a = modelViewMatrix.mul(vec4(from, 1.0)).xyz;
    const b = modelViewMatrix.mul(vec4(to, 1.0)).xyz;
    const d2 = b.xy.sub(a.xy);
    const L = length(d2);
    const dir = select(L.greaterThan(1e-4), d2.div(max(L, 1e-4)), vec2(0.0, 1.0));
    const perp = vec2(dir.y.negate(), dir.x);
    const gx = positionGeometry.x; // across  [-0.5, 0.5]
    const gy = positionGeometry.y; // along   [-0.5, 0.5]
    const along = gy.mul(L.add(width));
    const centre = a.add(b).mul(0.5);
    const xy = centre.xy.add(dir.mul(along)).add(perp.mul(gx.mul(width).mul(alive)));
    const z = mix(a.z, b.z, clamp(gy.add(0.5), 0.0, 1.0));

    const m = new FxNodeMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, forceSinglePass: true, fog: false,
    });
    m.name = 'fx_laserBeams';
    m.fxPositionView = vec3(xy, z);

    const vAcross = varying(gx.mul(2.0), 'vLzAcross');                         // -1..1
    const vAlong = varying(along.div(width.mul(0.5)), 'vLzAlong');             // in half-widths
    const vHalfLen = varying(L.div(width), 'vLzHalfLen');                      // segment half length in half-widths
    const vLevel = varying(level, 'vLzLevel');

    const out = Fn(() => {
      const da = max(abs(vAlong).sub(vHalfLen), 0.0);
      const dist = length(vec2(da, vAcross)); // 0 centre line → 1 edge
      const wide = float(1.0).sub(smoothstep(0.0, 1.0, dist)).pow(2.0).mul(0.45);
      const core = float(1.0).sub(smoothstep(0.22, 0.4, dist)).mul(0.75);
      const centreLine = float(1.0).sub(smoothstep(0.06, 0.14, dist));
      const rgb = vec3(1.0, 0.72, 0.18).mul(wide)
        .add(vec3(1.0, 0.85, 0.3).mul(core))
        .add(vec3(1.0, 1.0, 0.82).mul(centreLine));
      const aOut = vLevel.mul(max(max(wide, core), centreLine));
      If(aOut.lessThan(0.003), () => { Discard(); });
      return vec4(rgb.mul(vLevel), 1.0);
    })();
    m.colorNode = vec4(0.0, 0.0, 0.0, 1.0);
    m.emissiveNode = out.xyz;
    m.opacityNode = float(1.0);
    materials.adopt(m, { ignoreDarkness: true });

    this.mesh = new THREE.Mesh(geo, m);
    this.mesh.name = 'fx:laserBeams';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  /**
   * @param {Array<{from:{x,y,z}, to:{x,y,z}, t0:number, dur:number, width?:number, intensity?:number, seed?:number}>} beams
   *        t0 / dur in ms (view clock)
   */
  write(beams) {
    const n = Math.min(beams.length, this.max);
    const a = this.data;
    for (let i = 0; i < n; i++) {
      const bm = beams[i];
      const o = i * STRIDE;
      a[o] = bm.from.x; a[o + 1] = bm.from.y; a[o + 2] = bm.from.z; a[o + 3] = bm.t0;
      a[o + 4] = bm.to.x; a[o + 5] = bm.to.y; a[o + 6] = bm.to.z; a[o + 7] = bm.dur;
      a[o + 8] = bm.width ?? 0.2; a[o + 9] = bm.intensity ?? 1; a[o + 10] = bm.seed ?? i; a[o + 11] = 0;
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
