// M8 FX — overhead icons that follow an actor's socket_head (one draw call).
// v1.1 refs: exclamationState / drawExclamation (blink 3× at 280 ms then vanish),
// § 23 drawSurvivalIcons (thirst drop + hunger drumstick side by side, bobbing;
// critical = faster bob + red pulse; "!" is lifted above them when both show).
// UI-like billboards: always on top (depthTest off), ignore the night mask
// (v1.1 draws them after ndClear(); the player is always inside the lit ring).

import * as THREE from 'three/webgpu';
import {
  attribute, float, vec2, vec3, vec4, texture, positionGeometry, modelViewMatrix, varying, Fn, If, Discard,
} from 'three/tsl';
import { FxNodeMaterial } from '../core/GpuParticlePool.js';
import { drawIconAtlas, ICON, ICON_CELLS } from './iconAtlas.js';

const STRIDE = 12; // anchor.xyz size | offX offY cell alpha | scale glow _ _

export const EXCLAIM_BLINK_MS = 280; // v1.1 EXCL_BLINK_MS
export const EXCLAIM_BLINKS = 3;     // v1.1 EXCL_TOTAL
export const EXCLAIM_TOTAL_MS = EXCLAIM_BLINK_MS * EXCLAIM_BLINKS * 2;

export const ICON_SIZE = 0.36;
const ICON_GAP = 0.1;
const EXCLAIM_SIZE = 0.42;
const EXCLAIM_LIFT = 0.48;

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Pure layout: icon entries (already resolved to anchors) → drawable instances.
 * @param {Array<{key:string, kind:'exclaim'|'thirst'|'hunger', critical?:boolean, startMs:number,
 *                anchor:{x:number,y:number,z:number}}>} entries
 * @param {number} tMs current time (ms, same clock as startMs)
 * @returns {{ items: object[], expired: Set<object> }}
 */
export function layoutIcons(entries, tMs) {
  const t = tMs / 1000; // bob / pulse phases below are per second
  const byActor = new Map();
  for (const e of entries) {
    let g = byActor.get(e.key);
    if (!g) { g = { anchor: e.anchor, survival: [], exclaim: [] }; byActor.set(e.key, g); }
    if (e.kind === 'exclaim') g.exclaim.push(e);
    else if (e.kind === 'thirst' || e.kind === 'hunger') g.survival.push(e);
  }
  const items = [];
  const expired = new Set();
  for (const g of byActor.values()) {
    g.survival.sort((a, b) => (a.kind === 'thirst' ? -1 : 1) - (b.kind === 'thirst' ? -1 : 1));
    const n = g.survival.length;
    const totalW = n * ICON_SIZE + Math.max(0, n - 1) * ICON_GAP;
    g.survival.forEach((e, i) => {
      const crit = !!e.critical;
      const pulse = (Math.sin(t * 9) + 1) / 2;
      const bob = crit ? Math.sin(t * 7.5) * 0.07 : Math.sin(t * 2.8) * 0.025;
      items.push({
        anchor: g.anchor, size: ICON_SIZE,
        ox: -totalW / 2 + ICON_SIZE / 2 + i * (ICON_SIZE + ICON_GAP), oy: bob,
        cell: e.kind === 'thirst' ? (crit ? ICON.THIRST_CRIT : ICON.THIRST) : (crit ? ICON.HUNGER_CRIT : ICON.HUNGER),
        alpha: crit ? 1 : 0.88, scale: crit ? 1 + 0.08 * pulse : 1, glow: crit ? pulse : 0,
      });
    });
    for (const e of g.exclaim) {
      const el = tMs - e.startMs;
      if (el < 0) continue;
      const cycle = Math.floor(el / EXCLAIM_BLINK_MS);
      if (cycle >= EXCLAIM_BLINKS * 2) { expired.add(e); continue; }
      if (cycle % 2 !== 0) continue; // v1.1: visible = (cycle % 2 === 0)
      const pop = 1 + 0.3 * (1 - smooth(0, 100, el - cycle * EXCLAIM_BLINK_MS));
      items.push({
        anchor: g.anchor, size: EXCLAIM_SIZE, ox: 0, oy: n > 0 ? EXCLAIM_LIFT : 0,
        cell: ICON.EXCLAIM, alpha: 1, scale: pop, glow: 0,
      });
    }
  }
  return { items, expired };
}

export class HeadIcons {
  /** @param {{ materials: any }} o */
  constructor({ materials }, maxIcons = 64) {
    this.max = maxIcons;
    this.data = new Float32Array(maxIcons * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);

    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    ['hA', 'hB', 'hC'].forEach((k, i) => geo.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geo.instanceCount = 0;
    this.geometry = geo;

    const canvas = typeof document !== 'undefined' || typeof OffscreenCanvas !== 'undefined' ? drawIconAtlas() : null;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const A = attribute('hA', 'vec4'), B = attribute('hB', 'vec4'), C = attribute('hC', 'vec4');
    const mv = modelViewMatrix.mul(vec4(A.xyz, 1.0));
    const corner = positionGeometry.xy;
    const xy = mv.xy.add(B.xy).add(corner.mul(A.w.mul(C.x)));

    const m = new FxNodeMaterial({
      transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
    });
    m.name = 'fx_headIcons';
    m.fxPositionView = vec3(xy, mv.z);

    const vUV = varying(vec2(B.z.add(corner.x).add(0.5).div(ICON_CELLS), corner.y.add(0.5)), 'vIcUV');
    const vAlpha = varying(B.w, 'vIcAlpha');
    const vGlow = varying(C.y, 'vIcGlow');
    const tex = texture(this.texture, vUV);
    m.colorNode = Fn(() => {
      const a = tex.a.mul(vAlpha);
      If(a.lessThan(0.01), () => { Discard(); });
      return vec4(tex.rgb.mul(float(1.0).add(vGlow.mul(0.3))), 1.0);
    })();
    m.opacityNode = tex.a.mul(vAlpha);
    materials.adopt(m, { ignoreDarkness: true });

    this.mesh = new THREE.Mesh(geo, m);
    this.mesh.name = 'fx:headIcons';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;
  }

  write(items) {
    const n = Math.min(items.length, this.max);
    const a = this.data;
    for (let i = 0; i < n; i++) {
      const it = items[i];
      const o = i * STRIDE;
      a[o] = it.anchor.x; a[o + 1] = it.anchor.y; a[o + 2] = it.anchor.z; a[o + 3] = it.size;
      a[o + 4] = it.ox; a[o + 5] = it.oy; a[o + 6] = it.cell; a[o + 7] = it.alpha;
      a[o + 8] = it.scale; a[o + 9] = it.glow; a[o + 10] = 0; a[o + 11] = 0;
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
    this.texture.dispose();
  }
}
