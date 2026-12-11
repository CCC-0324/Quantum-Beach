// M8 FX — rain (v1.1 § 00.5), state-driven, no mesh of its own.
//
// v1.1 draws screen-space streaks slanting toward the lower right and a small
// splash arc where each drop lands. Here every drop is a stretched DISC in the
// sprite pool falling in world space onto the real tile top (floorMode DIE),
// plus a delayed CROWN ring in the ground pool at the landing point. Both pools
// darken by position at night (src/fx/README: 雨滴在夜晚也要依位置變暗).
//
// State (v1.1 names): rainActive, rainAlpha (0..1, smoothed by the logic),
// rainTargetCount (55..305 drops on screen), rainSpeedMul (0.85..1.45).

import { SHAPE, FLOOR } from '../core/layout.js';
import { lin } from '../presets/util.js';
import { HALF_COLS, HALF_ROWS, COLS, ROWS, TERRAIN } from '../../core/units.js';

const DROP_DAY = lin('#d7e6f8');   // ART_DIRECTION § 2.2 雨
const RING = lin('#e1eefc');
// screen-right on the ground plane (+X is screen lower-right, +Z lower-left)
const WIND = { x: Math.SQRT1_2, z: -Math.SQRT1_2 };
const SPAWN_MIN_H = 3.0, SPAWN_MAX_H = 5.5;

export function createRain(fx, world) {
  let acc = 0;
  let cells = [];
  let cellsVersion = -1;

  function refreshCells() {
    if (!world || world.version === cellsVersion) return;
    cellsVersion = world.version;
    cells = [];
    for (let gy = 0; gy < ROWS; gy++) {
      for (let gx = 0; gx < COLS; gx++) {
        const t = world.tileAt(gx, gy);
        if (t !== TERRAIN.VOID) cells.push(gx, gy, world.topYAt(gx, gy));
      }
    }
  }

  function spawnDrop(alpha, speedMul) {
    const n = cells.length / 3;
    if (!n) return 0;
    const i = Math.floor(fx.rand() * n) * 3;
    // landing point: anywhere on that tile
    const lx = cells[i] - HALF_COLS + fx.rand(-0.5, 0.5);
    const lz = cells[i + 1] - HALF_ROWS + fx.rand(-0.5, 0.5);
    const floorY = cells[i + 2];
    const vy = -fx.rand(10, 16) * speedMul;
    const wind = fx.rand(2.0, 3.4);
    const vx = WIND.x * wind, vz = WIND.z * wind;
    const h = fx.rand(SPAWN_MIN_H, SPAWN_MAX_H);
    const T = h / -vy; // s to land
    fx.sprite({
      x: lx - vx * T, y: floorY + h, z: lz - vz * T,
      vx, vy, vz, floorY, floorMode: FLOOR.DIE,
      size: fx.rand(0.022, 0.032), lifeMs: T * 1000 + 40,
      color: DROP_DAY, alpha: 0.5 * alpha, shape: SHAPE.DISC, stretch: fx.rand(0.55, 0.85), fadeIn: 0.08,
    });
    if (fx.rand() < 0.65) {
      fx.ground({
        x: lx, y: floorY + 0.008, z: lz, delayMs: T * 1000,
        size0: 0.04, size1: fx.rand(0.16, 0.22), lifeMs: fx.rand(150, 260),
        color: RING, alpha: 0.5 * alpha, shape: SHAPE.CROWN, fadeOut: 0.0,
      });
      return 2;
    }
    return 1;
  }

  return {
    /** @returns {number} particles spawned this frame */
    update(state, dtMs) {
      const active = state?.rainActive ?? ((state?.rainAlpha ?? 0) > 0.02);
      const alpha = Math.min(1, Math.max(0, state?.rainAlpha ?? (active ? 1 : 0)));
      if (!active || alpha <= 0.01 || !(dtMs > 0)) { acc = 0; return 0; }
      refreshCells();
      const count = fx.n(state.rainTargetCount ?? 180);
      const speedMul = state.rainSpeedMul ?? 1;
      // keep ≈ count drops in the air: average fall time ≈ 4.25u / 13u/s
      const meanFall = (SPAWN_MIN_H + SPAWN_MAX_H) / 2 / (13 * speedMul);
      acc += (count / meanFall) * Math.min(dtMs, 100) / 1000;
      let n = 0;
      while (acc >= 1) { n += spawnDrop(alpha, speedMul); acc -= 1; }
      return n;
    },
    reset() { acc = 0; },
  };
}
