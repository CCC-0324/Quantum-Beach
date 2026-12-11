// M8 FX — one GPU particle pool = one instanced mesh = one draw call.
//
// Particles live in a ring buffer (bare Float32Array, no entity registry —
// same spirit as v1.1's bare arrays). Spawning writes STRIDE floats and marks
// a dirty range; flush() uploads only that range. When every particle has
// expired the mesh is hidden, so an idle pool costs zero draw calls.

import * as THREE from 'three/webgpu';
import { STRIDE, OFF, FLOOR, NO_FLOOR } from './layout.js';

const ATTRS = ['iA', 'iB', 'iC', 'iD', 'iE', 'iF', 'iG'];

// ── custom TSL materials (ARCHITECTURE § 9.1 escape hatch) ──────────────────
// GPU particles compute their view-space vertex position from per-instance
// spawn data (billboards, ground decals, tumbling chunks). No materials.js
// factory can express that, so these two subclasses only add a
// `fxPositionView` hook; every instance is passed through materials.adopt()
// (night mask) by its owner. See docs/modules/m8-fx.md「材質」.

/** Unlit node material whose view-space vertex position is a TSL node. */
export class FxNodeMaterial extends THREE.MeshBasicNodeMaterial {
  constructor(params) {
    super(params);
    this.fxPositionView = null;
  }

  setupPositionView(builder) {
    return this.fxPositionView ?? super.setupPositionView(builder);
  }
}

/** Toon-lit variant (same 3-band ramp as materials.toon) for opaque debris chunks. */
export class FxToonMaterial extends THREE.MeshToonNodeMaterial {
  constructor(params) {
    super(params);
    this.fxPositionView = null;
  }

  setupPositionView(builder) {
    return this.fxPositionView ?? super.setupPositionView(builder);
  }
}

export class GpuParticlePool {
  /**
   * @param {object} o
   * @param {string} o.name
   * @param {number} o.capacity
   * @param {THREE.BufferGeometry} o.geometry base geometry (quad or chunk mesh)
   * @param {THREE.Material} o.material
   * @param {number} [o.renderOrder]
   */
  constructor({ name, capacity, geometry, material, renderOrder = 0 }) {
    this.name = name;
    this.capacity = capacity;
    this.data = new Float32Array(capacity * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);

    const geo = new THREE.InstancedBufferGeometry();
    geo.index = geometry.index;
    for (const [key, attr] of Object.entries(geometry.attributes)) geo.setAttribute(key, attr);
    ATTRS.forEach((key, i) => geo.setAttribute(key, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geo.instanceCount = 0;
    this.geometry = geo;

    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = `fx:${name}`;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.visible = false;

    this.head = 0;          // next slot to write
    this.used = 0;          // high-water mark → instanceCount
    this.aliveUntil = -Infinity;
    this.dirtyMin = Infinity;
    this.dirtyMax = -1;
    this.spawnedTotal = 0;
  }

  /**
   * Write one particle. Units: world units; times in ms (view epoch); rates per second.
   * @param {number} tNow current view time (ms)
   * @param {object} d particle description (see layout.js): x y z, vx vy vz (u/s),
   *        lifeMs, delayMs, size | size0 size1, rot, rotVel (rad/s), color color1 (linear rgb),
   *        alpha, shape, gravity (u/s²), drag (1/s), floorY, floorMode, fadeIn, fadeOut, sway, stretch
   */
  spawn(tNow, d) {
    const slot = this.head;
    this.head = (this.head + 1) % this.capacity;
    if (slot + 1 > this.used) this.used = slot + 1;

    const o = slot * STRIDE;
    const a = this.data;
    const t0 = tNow + (d.delayMs ?? 0);
    const life = Math.max(1, d.lifeMs ?? 1000);
    const c0 = d.color ?? WHITE;
    const c1 = d.color1 ?? c0;

    a[o + OFF.A] = d.x; a[o + OFF.A + 1] = d.y; a[o + OFF.A + 2] = d.z; a[o + OFF.A + 3] = t0;
    a[o + OFF.B] = d.vx ?? 0; a[o + OFF.B + 1] = d.vy ?? 0; a[o + OFF.B + 2] = d.vz ?? 0; a[o + OFF.B + 3] = life;
    const s0 = d.size0 ?? d.size ?? 0.1;
    a[o + OFF.C] = s0; a[o + OFF.C + 1] = d.size1 ?? s0; a[o + OFF.C + 2] = d.rot ?? 0; a[o + OFF.C + 3] = d.rotVel ?? 0;
    a[o + OFF.D] = c0[0]; a[o + OFF.D + 1] = c0[1]; a[o + OFF.D + 2] = c0[2]; a[o + OFF.D + 3] = d.alpha ?? 1;
    a[o + OFF.E] = c1[0]; a[o + OFF.E + 1] = c1[1]; a[o + OFF.E + 2] = c1[2]; a[o + OFF.E + 3] = d.shape ?? 0;
    a[o + OFF.F] = d.gravity ?? 0; a[o + OFF.F + 1] = d.drag ?? 0;
    a[o + OFF.F + 2] = d.floorY ?? NO_FLOOR; a[o + OFF.F + 3] = d.floorMode ?? (d.floorY === undefined ? FLOOR.NONE : FLOOR.CLAMP);
    a[o + OFF.G] = d.fadeIn ?? 0; a[o + OFF.G + 1] = d.fadeOut ?? 0; a[o + OFF.G + 2] = d.sway ?? 0; a[o + OFF.G + 3] = d.stretch ?? 0;

    if (slot < this.dirtyMin) this.dirtyMin = slot;
    if (slot > this.dirtyMax) this.dirtyMax = slot;
    const end = t0 + life;
    if (end > this.aliveUntil) this.aliveUntil = end;
    this.spawnedTotal++;
    return slot;
  }

  /** Upload dirty slots, update instance count / visibility. */
  flush(tNow) {
    if (this.dirtyMax >= 0) {
      const b = this.buffer;
      b.clearUpdateRanges();
      b.addUpdateRange(this.dirtyMin * STRIDE, (this.dirtyMax - this.dirtyMin + 1) * STRIDE);
      b.needsUpdate = true;
      this.dirtyMin = Infinity;
      this.dirtyMax = -1;
    }
    const alive = tNow <= this.aliveUntil;
    if (!alive && this.used > 0) {
      // everything expired → rewind so the next burst draws few instances
      this.head = 0;
      this.used = 0;
    }
    this.geometry.instanceCount = this.used;
    this.mesh.visible = alive && this.used > 0;
  }

  /** Shift every stored spawn time by -dt ms (keeps float32 time precision). */
  rebase(dt) {
    const a = this.data;
    for (let i = 0; i < this.used; i++) a[i * STRIDE + OFF.A + 3] -= dt;
    this.aliveUntil -= dt;
    if (this.used > 0) {
      this.dirtyMin = Math.min(this.dirtyMin, 0);
      this.dirtyMax = Math.max(this.dirtyMax, this.used - 1);
    }
  }

  clear() {
    this.head = 0;
    this.used = 0;
    this.aliveUntil = -Infinity;
    this.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  /** Approximate live count (CPU-side estimate for HUD/tests). */
  liveCount(tNow) {
    let n = 0;
    const a = this.data;
    for (let i = 0; i < this.used; i++) {
      const o = i * STRIDE;
      const age = tNow - a[o + OFF.A + 3];
      if (age >= 0 && age <= a[o + OFF.B + 3]) n++;
    }
    return n;
  }

  dispose() {
    this.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const WHITE = [1, 1, 1];
