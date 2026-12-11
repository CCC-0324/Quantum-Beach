// M8 FX presets — ground decals: footprint, ripple, scorch.
// v1.1 refs: § 03 addFootprint / drawFootprint, addRipple / drawRipplesAt,
//            § 01f drawLaserScorches.
// Decals sit DECAL_LIFT above the tile top (src/fx/README: 0.005u, no z-fighting).
import { SHAPE } from '../core/layout.js';
import { lin } from './util.js';

export const DECAL_LIFT = 0.006;

// v1.1 drawFootprint colours per tile type (1 sand, 2 grass, 3 rock, else wet)
const FOOT_COLOR = {
  sand: lin('rgb(155,130,90)'),
  grass: lin('rgb(55,95,75)'),
  rock: lin('rgb(95,105,125)'),
  wet: lin('rgb(80,120,160)'),
};
const SURFACE_OF_TYPE = { 1: 'sand', 2: 'grass', 3: 'rock' };

let autoFoot = 0;

/**
 * footprint — one foot decal, fades out (v1.1: 0.7 alpha, fade from 30% of 1.5 s ±15%).
 * params: pos | gx gy, yaw (rad, facing; 0 = +Z) or dir (v1.1 dir 0..3),
 *         foot (0 left / 1 right, auto-alternates), surface ('sand'|'grass'|'rock'|'wet',
 *         default from the tile type), lifeMs, scale
 */
export function footprint(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  const yaw = params.yaw ?? (params.dir !== undefined ? fx.dirToYaw(params.dir) : 0);
  const foot = params.foot ?? (autoFoot = 1 - autoFoot);
  const side = foot === 0 ? -1 : 1;
  // right vector for facing (sin yaw, 0, cos yaw) is (-cos yaw, 0, sin yaw)
  const off = 0.075 * s * side;
  const lifeMs = params.lifeMs ?? 1500 * fx.rand(0.85, 1.15);
  const surface = params.surface ?? SURFACE_OF_TYPE[fx.typeAt(p.x, p.z)] ?? 'wet';
  fx.ground({
    x: p.x - Math.cos(yaw) * off, y: p.y + DECAL_LIFT, z: p.z + Math.sin(yaw) * off,
    size: 0.2 * s, rot: yaw + Math.PI, lifeMs,
    color: FOOT_COLOR[surface] ?? FOOT_COLOR.sand, alpha: params.alpha ?? 0.7,
    shape: SHAPE.FOOT, fadeIn: 0.02, fadeOut: 0.3,
  });
  return 1;
}

/**
 * ripple — iso water ring (v1.1: 3 s ±20%, 2.2 half-tiles max radius, second ring after 15%).
 * params: pos | gx gy (on the water surface), scale, lifeMs
 */
export function ripple(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  const lifeMs = params.lifeMs ?? 3000 * fx.rand(0.8, 1.2);
  fx.ground({
    x: p.x, y: p.y + DECAL_LIFT * 2, z: p.z,
    size0: 0.05 * s, size1: 2.3 * s, lifeMs,
    color: lin('rgb(180,230,255)'), alpha: params.alpha ?? 0.6,
    shape: SHAPE.RIPPLE, fadeIn: 0.02, fadeOut: 0.0, rot: fx.rand(0, 6.28),
  });
  return 1;
}

/**
 * scorch — laser burn mark: glowing decal that cools, plus rising wisps
 * (v1.1: 3 s, solid until 70% then fade, 4 looping smoke puffs).
 * params: pos | gx gy, scale, lifeMs
 */
export function scorch(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  const lifeMs = params.lifeMs ?? 3000;
  fx.ground({
    x: p.x, y: p.y + DECAL_LIFT * 1.5, z: p.z,
    size0: 0.3 * s, size1: 0.36 * s, lifeMs,
    color: lin('rgb(225,90,30)'), color1: lin('rgb(110,26,10)'), alpha: 0.85,
    shape: SHAPE.SCORCH, fadeIn: 0.02, fadeOut: 0.7, rot: fx.rand(0, 6.28),
  });
  // hot core glow while it cools (light: survives the night mask)
  fx.glow({
    x: p.x, y: p.y + 0.04, z: p.z, size0: 0.32 * s, size1: 0.12 * s, lifeMs: lifeMs * 0.45,
    color: lin('rgb(255,120,40)'), alpha: 0.5, shape: SHAPE.GLOW, fadeIn: 0.02, fadeOut: 0.0,
  });
  let n = 2;
  const wisps = fx.n(7);
  for (let i = 0; i < wisps; i++) {
    fx.sprite({
      x: p.x + fx.rand(-0.06, 0.06) * s, y: p.y + 0.03, z: p.z + fx.rand(-0.06, 0.06) * s,
      delayMs: (i / wisps) * lifeMs * 0.75,
      vx: fx.rand(-0.05, 0.05), vy: fx.rand(0.25, 0.4) * s, vz: fx.rand(-0.05, 0.05),
      size0: 0.035 * s, size1: 0.1 * s, lifeMs: fx.rand(700, 1000),
      color: lin('rgb(90,88,86)'), color1: lin('rgb(150,148,145)'), alpha: 0.45,
      shape: SHAPE.PUFF, fadeIn: 0.25, fadeOut: 0.3, sway: 0.03, rot: fx.rand(0, 6.28),
    });
    n++;
  }
  return n;
}
