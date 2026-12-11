// M8 FX presets — water: bubble, splash (enter / pebble / tentacle / shark), drip.
// v1.1 refs: § 03 surfaceBubbles / drawSurfaceBubblesAt, addSplash / drawSplashDropsAt,
//            drawBodyDroplets; § 05 addPebbleSplash / drawPebbleSplashes;
//            § 22.5 spawnEmergeSplash / drawTentacleSplashes; § 22.7 sharkSplashes.
import { SHAPE, FLOOR } from '../core/layout.js';
import { lin } from './util.js';
import { ripple } from './ground.js';

const WATER = {
  drop: lin('rgb(160,220,255)'),
  dropPebble: lin('rgb(150,215,255)'),
  dropTentacle: lin('rgb(190,225,245)'),
  crown: lin('rgb(140,210,255)'),
  crownPebble: lin('rgb(120,200,255)'),
  foam: lin('rgb(235,248,255)'),
  bodyDrop: lin('rgb(180,230,255)'),
  bubble: lin('#ffffff'),
  bubbleCrit: lin('rgb(255,70,55)'),
};

/**
 * bubble — rising surface bubble(s) over deep water (v1.1: r 1–3 px, rise, 1.2–2 s).
 * params: pos | gx gy, count (1), spread (0.3), critical (oxygen 0 → red pulsing), scale
 */
export function bubble(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  const count = params.count ?? 1;
  const spread = params.spread ?? 0.3;
  const crit = !!params.critical;
  let n = 0;
  for (let i = 0; i < count; i++) {
    const x = p.x + fx.rand(-spread, spread) * s;
    const z = p.z + fx.rand(-spread, spread) * 0.5 * s;
    const lifeMs = fx.rand(1200, 2000);
    const size = fx.rand(0.05, 0.11) * s;
    fx.sprite({
      x, y: p.y + 0.02, z, delayMs: i * 80,
      vy: 0.22 * s, vx: fx.rand(-0.02, 0.02), lifeMs,
      size0: size * 0.6, size1: size,
      color: crit ? WATER.bubbleCrit : WATER.bubble, alpha: crit ? 0.95 : 0.7,
      shape: SHAPE.BUBBLE, fadeIn: 0.08, fadeOut: 0.0, sway: 0.02, rot: fx.rand(0, 6.28),
    });
    n++;
    if (crit) {
      fx.glow({
        x, y: p.y + 0.02, z, delayMs: i * 80, vy: 0.22 * s, lifeMs,
        size0: size * 2.2, size1: size * 3.0,
        color: lin('rgb(255,60,60)'), alpha: 0.6, shape: SHAPE.GLOW, fadeIn: 0.1, fadeOut: 0.0,
      });
      n++;
    }
  }
  return n;
}

const SPLASH = {
  // drops: [min,max] count, horizontal speed, upward speed, size; crown radius; extras
  enter: { drops: [4, 9], hs: [0.35, 1.1], vs: [2.0, 3.6], size: [0.035, 0.08], crown: 0.75, col: WATER.drop, crownCol: WATER.crown, ripple: true },
  pebble: { drops: [8, 13], hs: [0.3, 1.0], vs: [1.8, 3.3], size: [0.03, 0.085], crown: 0.95, col: WATER.dropPebble, crownCol: WATER.crownPebble, ripple: true },
  tentacle: { drops: [10, 14], hs: [0.3, 1.2], vs: [2.2, 3.8], size: [0.04, 0.09], crown: 1.1, col: WATER.dropTentacle, crownCol: WATER.crown, foam: 5 },
  shark: { drops: [16, 22], hs: [0.5, 1.6], vs: [2.4, 4.4], size: [0.045, 0.1], crown: 1.4, col: WATER.drop, crownCol: WATER.crown, foam: 9, ripple: true },
};

/**
 * splash — droplets + crown ring on the water surface.
 * params: pos | gx gy (water surface), variant ('enter'|'pebble'|'tentacle'|'shark'), count, scale
 */
export function splash(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  const cfg = SPLASH[params.variant] ?? SPLASH.enter;
  const count = params.count ?? fx.n(fx.rand.int(cfg.drops[0], cfg.drops[1]));
  let n = 0;
  for (let i = 0; i < count; i++) {
    const a = fx.rand.angle();
    const hs = fx.rand(cfg.hs[0], cfg.hs[1]) * s;
    fx.sprite({
      x: p.x + fx.rand(-0.1, 0.1) * s, y: p.y + 0.02, z: p.z + fx.rand(-0.1, 0.1) * s,
      vx: Math.cos(a) * hs, vy: fx.rand(cfg.vs[0], cfg.vs[1]) * Math.sqrt(s), vz: Math.sin(a) * hs,
      gravity: 9.5, floorY: p.y, floorMode: FLOOR.DIE,
      size: fx.rand(cfg.size[0], cfg.size[1]) * s, lifeMs: 1400,
      color: cfg.col, alpha: fx.rand(0.85, 1.0), shape: SHAPE.DISC, stretch: 0.06, fadeOut: 0.85,
    });
    n++;
  }
  // crown ring on the surface (v1.1 isCrown: grows 0 → maxR, 350–400 ms)
  fx.ground({
    x: p.x, y: p.y + 0.012, z: p.z, size0: 0.08 * s, size1: cfg.crown * s, lifeMs: 420,
    color: cfg.crownCol, alpha: 0.8, shape: SHAPE.CROWN, fadeIn: 0.02, fadeOut: 0.0,
  });
  n++;
  if (cfg.foam) {
    const foam = fx.n(cfg.foam);
    for (let i = 0; i < foam; i++) {
      const a = fx.rand.angle();
      const r = fx.rand(0.05, 0.25) * s;
      fx.sprite({
        x: p.x + Math.cos(a) * r, y: p.y + 0.05, z: p.z + Math.sin(a) * r,
        vx: Math.cos(a) * 0.4 * s, vy: fx.rand(0.5, 1.2) * s, vz: Math.sin(a) * 0.4 * s,
        gravity: 2.0, drag: 2.5, floorY: p.y, floorMode: FLOOR.DIE,
        size0: fx.rand(0.12, 0.2) * s, size1: fx.rand(0.25, 0.35) * s, lifeMs: fx.rand(500, 800),
        color: WATER.foam, alpha: 0.75, shape: SHAPE.PUFF, fadeOut: 0.3, rot: fx.rand(0, 6.28),
      });
      n++;
    }
  }
  if (cfg.ripple && params.ripple !== false) n += ripple(fx, { pos: p, scale: 0.8 * s });
  return n;
}

/**
 * dripDrop — single body droplet (used by the drip emitter, see index.js).
 * v1.1 drawBodyDroplets: r 1–2.5 px, fall + stretch, 400–550 ms.
 */
export function dripDrop(fx, p, floorY, s = 1, radius = 0.3) {
  // spawn on the body surface (a ring around the socket) so the body does not hide the drops
  const a = fx.rand.angle();
  const r = radius * fx.rand(0.9, 1.1) * s;
  fx.sprite({
    x: p.x + Math.cos(a) * r, y: p.y + fx.rand(-0.25, 0.15) * s, z: p.z + Math.sin(a) * r,
    vx: Math.cos(a) * 0.08, vy: fx.rand(-0.5, -0.15), vz: Math.sin(a) * 0.08,
    gravity: 7.0, floorY, floorMode: FLOOR.DIE,
    size: fx.rand(0.03, 0.055) * s, lifeMs: fx.rand(450, 650),
    color: WATER.bodyDrop, alpha: fx.rand(0.7, 1.0), shape: SHAPE.DISC, stretch: 0.12, fadeOut: 0.6,
  });
  return 1;
}

/**
 * drip — body dripping after leaving water. Follows the actor for durationMs
 * (CPU emitter in a bare array, droplets on the GPU).
 * params: actorId ('player' follows state.player, or opts.resolveSocket) | pos | gx gy,
 *         intensity (0..1, v1.1: 1.0 from deep, 0.65 from shallow),
 *         durationMs (700), radius (body radius, 0.3 for the 1.6u character), socket ('socket_body'),
 *         floorY (default: top of the tile under the drop), scale
 */
export function drip(fx, params = {}) {
  fx.addEmitter({
    kind: 'drip',
    actorId: params.actorId ?? null,
    socket: params.socket ?? 'socket_body',
    pos: params.actorId == null ? fx.pos(params, 'pos', null) : null,
    floorY: params.floorY,
    intensity: params.intensity ?? 1,
    radius: params.radius ?? 0.3,
    scale: params.scale ?? 1,
    durationMs: params.durationMs ?? 700,
  });
  return 0;
}
