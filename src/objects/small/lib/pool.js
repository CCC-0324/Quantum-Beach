// ═══════════════════════════════════════════════════════════════════════════
// src/objects/small/lib/pool.js — 可自動擴充的 InstancedMesh 池
// ───────────────────────────────────────────────────────────────────────────
//   const pool = new InstancePool(parent, geometry, material, { name: 'pebble_v0' });
//   pool.begin();                    // 每幀開始
//   pool.push(matrix, color?);       // 每個物件一次
//   pool.end();                      // 寫入 count 與 needsUpdate
// ‧ 容量不足時建立兩倍容量的新 InstancedMesh 並替換（舊的 dispose）。
// ‧ 矩陣與顏色都與上一幀相同時不重新上傳（靜態物件大多如此）。
// ‧ geometry / material 不屬於 pool；pool.dispose() 只釋放 InstancedMesh 自己的 buffer。
// ═══════════════════════════════════════════════════════════════════════════
import { InstancedMesh, Color } from 'three/webgpu';

const _white = new Color(1, 1, 1);

export class InstancePool {
  /**
   * @param {import('three').Object3D} parent
   * @param {import('three').BufferGeometry} geometry
   * @param {import('three').Material} material
   * @param {{ name?: string, capacity?: number, castShadow?: boolean, receiveShadow?: boolean,
   *           colors?: boolean, fixedCapacity?: boolean, renderOrder?: number }} [opt]
   */
  constructor(parent, geometry, material, opt = {}) {
    this.parent = parent;
    this.geometry = geometry;
    this.material = material;
    this.opt = opt;
    this.capacity = Math.max(1, opt.capacity ?? 8);
    this.count = 0;
    this._prev = new Float32Array(0);
    this._prevCount = -1;
    this._warned = false;
    this.mesh = this._create(this.capacity);
  }

  _create(cap) {
    const m = new InstancedMesh(this.geometry, this.material, cap);
    m.name = this.opt.name || 'm6a_pool';
    m.count = 0;
    m.frustumCulled = false; // 物件會移動（投擲、浮沉），不維護 instance 包圍球
    m.castShadow = this.opt.castShadow !== false;
    m.receiveShadow = this.opt.receiveShadow !== false;
    if (this.opt.renderOrder !== undefined) m.renderOrder = this.opt.renderOrder;
    if (this.opt.colors) { for (let i = 0; i < cap; i++) m.setColorAt(i, _white); }
    this.parent.add(m);
    return m;
  }

  _grow() {
    if (this.opt.fixedCapacity) return false;
    const old = this.mesh;
    const cap = this.capacity * 2;
    const m = this._create(cap);
    m.instanceMatrix.array.set(old.instanceMatrix.array);
    if (old.instanceColor && m.instanceColor) m.instanceColor.array.set(old.instanceColor.array);
    old.removeFromParent();
    old.dispose();
    this.mesh = m;
    this.capacity = cap;
    return true;
  }

  begin() { this.count = 0; }

  /**
   * @param {import('three').Matrix4} matrix
   * @param {import('three').Color} [color]
   * @returns {number} instance index，或 -1（固定容量已滿）
   */
  push(matrix, color) {
    if (this.count >= this.capacity && !this._grow()) {
      if (!this._warned) { console.warn(`[m6a] ${this.opt.name} 超過固定容量 ${this.capacity}，多的不顯示`); this._warned = true; }
      return -1;
    }
    const i = this.count++;
    this.mesh.setMatrixAt(i, matrix);
    if (color && this.mesh.instanceColor) this.mesh.setColorAt(i, color);
    return i;
  }

  end() {
    const m = this.mesh;
    m.count = this.count;
    // 與上一幀比較，相同就不上傳
    const n = this.count * 16;
    const arr = m.instanceMatrix.array;
    let same = this._prevCount === this.count && this._prev.length >= n;
    if (same) for (let i = 0; i < n; i++) { if (arr[i] !== this._prev[i]) { same = false; break; } }
    const carr = m.instanceColor ? m.instanceColor.array : null;
    const nc = this.count * 3;
    if (same && carr) {
      if (!this._prevC || this._prevC.length < nc) same = false;
      else for (let i = 0; i < nc; i++) { if (carr[i] !== this._prevC[i]) { same = false; break; } }
    }
    if (!same) {
      m.instanceMatrix.needsUpdate = true;
      if (this._prev.length < arr.length) this._prev = new Float32Array(arr.length);
      this._prev.set(arr.subarray(0, n));
      if (carr) {
        m.instanceColor.needsUpdate = true;
        if (!this._prevC || this._prevC.length < carr.length) this._prevC = new Float32Array(carr.length);
        this._prevC.set(carr.subarray(0, nc));
      }
      this._prevCount = this.count;
    }
    m.visible = this.count > 0;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
  }
}
