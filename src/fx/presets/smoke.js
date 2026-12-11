// M8 FX presets — smoke (normal coconut / quantum anchor / eat meat / cut vine).
// v1.1 refs: § 13 addCoconutSmoke / drawCoconutSmokesAt, addAnchorSmoke (§ 01),
//            drawMeatSmokes, drawVineSmokes.
import { SHAPE, FLOOR } from '../core/layout.js';
import { lin } from './util.js';

const VARIANTS = {
  // v1.1: 14 puffs, rgba(210,200,180), alpha 0.5, 1 s, slight float-up
  normal: {
    count: 14, colors: ['rgb(210,200,180)'], fadeTo: 'rgb(230,224,212)', alpha: 0.55,
    size: [0.12, 0.26], grow: 1.6, speed: [0.3, 0.8], rise: [0.35, 0.7], lifeMs: [800, 1100], spread: 0.15,
  },
  // v1.1 anchor: 38 puffs, blue-white / cyan / lavender, glow halo, 1.4 s, bigger burst
  quantum: {
    count: 38, colors: ['rgb(140,210,255)', 'rgb(140,210,255)', 'rgb(80,200,230)', 'rgb(200,170,255)'], alpha: 0.72,
    size: [0.15, 0.4], grow: 1.5, speed: [0.6, 1.9], rise: [0.5, 1.1], lifeMs: [1000, 1400], spread: 0.25,
    glow: 14, sparkle: 8,
  },
  // eating meat: warm roast-brown smoke
  meat: {
    count: 16, colors: ['rgb(225,190,160)', 'rgb(205,170,140)'], fadeTo: 'rgb(235,225,215)', alpha: 0.55,
    size: [0.12, 0.26], grow: 1.6, speed: [0.3, 0.8], rise: [0.4, 0.8], lifeMs: [800, 1100], spread: 0.15,
    bits: { n: 5, colors: ['rgb(150,80,40)', 'rgb(190,110,60)'], shape: SHAPE.DISC, size: [0.025, 0.04] },
  },
  // cutting vine: green-grey dust + leaf bits
  vine: {
    count: 14, colors: ['rgb(205,212,175)', 'rgb(190,200,160)'], fadeTo: 'rgb(228,230,212)', alpha: 0.55,
    size: [0.12, 0.26], grow: 1.6, speed: [0.3, 0.8], rise: [0.35, 0.7], lifeMs: [800, 1100], spread: 0.15,
    bits: { n: 6, colors: ['rgb(90,160,70)', 'rgb(60,130,60)', 'rgb(120,180,80)'], shape: SHAPE.FEATHER, size: [0.07, 0.11] },
  },
};

/**
 * smoke — puff cloud.
 * params: pos | gx gy (ground point), variant ('normal'|'quantum'|'meat'|'vine'), scale
 */
export function smoke(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  const v = VARIANTS[params.variant] ?? VARIANTS.normal;
  const base = { x: p.x, y: p.y + 0.15 * s, z: p.z };
  let n = 0;
  const count = fx.n(v.count);
  for (let i = 0; i < count; i++) {
    const a = fx.rand.angle();
    const sp = fx.rand(v.speed[0], v.speed[1]) * s;
    const size = fx.rand(v.size[0], v.size[1]) * s;
    const col = lin(fx.rand.pick(v.colors));
    fx.sprite({
      x: base.x + fx.rand(-v.spread, v.spread) * s,
      y: base.y + fx.rand(-0.05, 0.1) * s,
      z: base.z + fx.rand(-v.spread, v.spread) * s,
      vx: Math.cos(a) * sp, vy: fx.rand(v.rise[0], v.rise[1]) * s, vz: Math.sin(a) * sp,
      gravity: -0.5, drag: 2.4,
      size0: size, size1: size * v.grow, lifeMs: fx.rand(v.lifeMs[0], v.lifeMs[1]),
      color: col, color1: v.fadeTo ? lin(v.fadeTo) : col, alpha: v.alpha * fx.rand(0.8, 1.0),
      shape: SHAPE.PUFF, fadeIn: 0.06, fadeOut: 0.15, rot: fx.rand(-0.4, 0.4), rotVel: fx.rand(-0.6, 0.6),
    });
    n++;
  }
  if (v.glow) {
    // coloured halo (v1.1: shadowBlur glow on anchor smoke)
    const glows = fx.n(v.glow);
    for (let i = 0; i < glows; i++) {
      const a = fx.rand.angle();
      const sp = fx.rand(0.4, 1.4) * s;
      const size = fx.rand(0.35, 0.6) * s;
      fx.glow({
        x: base.x, y: base.y, z: base.z,
        vx: Math.cos(a) * sp, vy: fx.rand(0.4, 0.9) * s, vz: Math.sin(a) * sp, gravity: -0.3, drag: 2.2,
        size0: size, size1: size * 1.4, lifeMs: fx.rand(900, 1300),
        color: lin(fx.rand.pick(v.colors)), alpha: 0.32, shape: SHAPE.GLOW, fadeIn: 0.1, fadeOut: 0.1,
      });
      n++;
    }
  }
  if (v.sparkle) {
    const sparkles = fx.n(v.sparkle);
    for (let i = 0; i < sparkles; i++) {
      const a = fx.rand.angle();
      const sp = fx.rand(0.5, 1.5) * s;
      fx.glow({
        x: base.x, y: base.y + 0.1, z: base.z,
        vx: Math.cos(a) * sp, vy: fx.rand(0.6, 1.4) * s, vz: Math.sin(a) * sp, gravity: -0.2, drag: 2.0,
        delayMs: fx.rand(0, 300), size0: 0.16 * s, size1: 0.06 * s, lifeMs: fx.rand(600, 1000),
        color: lin(fx.rand.pick(['rgb(200,240,255)', 'rgb(220,200,255)'])), alpha: 0.9,
        shape: SHAPE.STAR, fadeOut: 0.4, rot: fx.rand(0, 1.5), rotVel: fx.rand(-2, 2),
      });
      n++;
    }
  }
  if (v.bits) {
    const b = v.bits;
    const bits = fx.n(b.n);
    for (let i = 0; i < bits; i++) {
      const a = fx.rand.angle();
      const sp = fx.rand(0.4, 1.0) * s;
      fx.sprite({
        x: base.x, y: base.y, z: base.z,
        vx: Math.cos(a) * sp, vy: fx.rand(1.2, 2.0) * s, vz: Math.sin(a) * sp,
        gravity: 5, drag: 1.5, floorY: p.y + 0.02, floorMode: FLOOR.CLAMP, sway: b.shape === SHAPE.FEATHER ? 0.05 : 0,
        size: fx.rand(b.size[0], b.size[1]) * s, lifeMs: fx.rand(800, 1100),
        color: lin(fx.rand.pick(b.colors)), alpha: 1, shape: b.shape, fadeOut: 0.6,
        rot: fx.rand.angle(), rotVel: fx.rand(-6, 6),
      });
      n++;
    }
  }
  return n;
}
