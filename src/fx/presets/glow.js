// M8 FX presets — additive light: sparkle (quantum person gold), laser impact, shield sparks.
// v1.1 refs: § 01e addQPSparkles / drawQPSparkles, § 01f drawLaserBeam (hit glow),
//            addEnergyShield particles / drawEnergyShields.
import { SHAPE, FLOOR } from '../core/layout.js';
import { lin } from './util.js';

const GOLD = lin('#ffe880');
const GOLD_DEEP = lin('#ffd700');

/**
 * sparkle — golden teleport residue (v1.1: 6 dots, 400–700 ms, #ffe880 glow #ffd700).
 * params: pos | gx gy, count (6), spread (0.25), color (css), scale
 */
export function sparkle(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  const count = params.count ?? fx.n(6);
  const spread = params.spread ?? 0.25;
  const col = params.color ? lin(params.color) : GOLD;
  let n = 0;
  for (let i = 0; i < count; i++) {
    const x = p.x + fx.rand(-spread, spread) * s;
    const y = p.y + fx.rand(0.1, 0.5) * s;
    const z = p.z + fx.rand(-spread, spread) * s;
    const lifeMs = fx.rand(400, 750);
    const delayMs = fx.rand(0, 120);
    fx.glow({
      x, y, z, delayMs, vy: fx.rand(0.1, 0.35) * s, lifeMs,
      size0: fx.rand(0.16, 0.26) * s, size1: 0.06 * s,
      color: col, alpha: fx.rand(0.75, 1.0), shape: SHAPE.STAR, fadeOut: 0.3,
      rot: fx.rand(0, 0.8), rotVel: fx.rand(-2.5, 2.5),
    });
    fx.glow({
      x, y, z, delayMs, vy: fx.rand(0.1, 0.35) * s, lifeMs: lifeMs * 0.8,
      size0: 0.22 * s, size1: 0.12 * s,
      color: GOLD_DEEP, alpha: 0.35, shape: SHAPE.GLOW, fadeOut: 0.0,
    });
    n += 2;
  }
  return n;
}

/** Laser impact: hot glow + ballistic sparks (part of laser state handling). */
export function laserImpact(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  fx.glow({
    x: p.x, y: p.y + 0.05, z: p.z, size0: 0.9 * s, size1: 0.5 * s, lifeMs: 550,
    color: lin('rgb(255,190,60)'), alpha: 0.85, shape: SHAPE.GLOW, fadeIn: 0.05, fadeOut: 0.2,
  });
  let n = 1;
  const sparks = fx.n(10);
  for (let i = 0; i < sparks; i++) {
    const a = fx.rand.angle();
    const sp = fx.rand(0.8, 2.2) * s;
    fx.glow({
      x: p.x, y: p.y + 0.05, z: p.z,
      vx: Math.cos(a) * sp, vy: fx.rand(1.2, 2.6) * s, vz: Math.sin(a) * sp,
      gravity: 8, drag: 0.8, floorY: p.y, floorMode: FLOOR.DIE,
      size0: 0.1 * s, size1: 0.04 * s, lifeMs: fx.rand(350, 600),
      color: lin(fx.rand.pick(['rgb(255,230,120)', 'rgb(255,170,60)'])), alpha: 1,
      shape: SHAPE.STAR, stretch: 0.25, fadeOut: 0.5,
    });
    n++;
  }
  return n;
}

/** Energy-shield hit sparks (v1.1: 12–17 cyan bits, 500 ms). */
export function shieldSparks(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  const count = params.count ?? fx.n(fx.rand.int(12, 17));
  let n = 0;
  for (let i = 0; i < count; i++) {
    const a = fx.rand.angle();
    const sp = fx.rand(0.3, 1.4) * s;
    fx.glow({
      x: p.x + fx.rand(-0.08, 0.08), y: p.y + fx.rand(-0.08, 0.08), z: p.z + fx.rand(-0.08, 0.08),
      vx: Math.cos(a) * sp + (params.nx ?? 0) * 0.8, vy: fx.rand(0.2, 1.0) * s + (params.ny ?? 0) * 0.8, vz: Math.sin(a) * sp + (params.nz ?? 0) * 0.8,
      gravity: 1.5, drag: 1.8, size0: fx.rand(0.07, 0.13) * s, size1: 0.03 * s, lifeMs: fx.rand(400, 600),
      color: lin('rgb(140,210,255)'), alpha: fx.rand(0.6, 1.0), shape: SHAPE.STAR, fadeOut: 0.3,
      rot: fx.rand(0, 1.5),
    });
    n++;
  }
  return n;
}
