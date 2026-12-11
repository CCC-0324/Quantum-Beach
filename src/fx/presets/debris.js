// M8 FX presets — debris: burst (crab / shell / sand), feather.
// v1.1 refs: addCrabBurst / drawCrabBursts, addSandcastleBurst (sandcastle hit),
//            handlePebbleHitShell / drawShellFragments, § 14 seagull death feathers.
import { SHAPE, FLOOR } from '../core/layout.js';
import { lin } from './util.js';

const PALETTE = {
  // v1.1 crab: pale shell orange-red, cream meat, darker shell accents
  crab: [['rgb(225,170,150)', 0.5], ['rgb(235,210,195)', 0.3], ['rgb(200,140,120)', 0.2]],
  // v1.1 sandcastle: lit sand, mid sand, shadow sand
  sand: [['rgb(240,217,162)', 0.5], ['rgb(212,170,106)', 0.3], ['rgb(181,147,90)', 0.2]],
  shell: [['#f0c89a', 0.2], ['#e8d8b8', 0.2], ['#f5a07a', 0.2], ['#e8e0cc', 0.2], ['#d0c0a0', 0.2]],
};

function weighted(fx, list) {
  let r = fx.rand();
  for (const [c, w] of list) { if ((r -= w) <= 0) return lin(c); }
  return lin(list[list.length - 1][0]);
}

const BURST = {
  // v1.1 crab: 9–12 small bits, up-and-out, 600 ms
  crab: { count: [9, 12], hs: [0.5, 1.4], vs: [1.6, 2.8], size: [0.05, 0.1], flat: 0.35, lifeMs: [800, 1100], shards: 4, dust: 0 },
  // v1.1 sandcastle: 24–31 grains, higher & wider, 760 ms
  sand: { count: [24, 31], hs: [0.6, 2.0], vs: [2.0, 3.6], size: [0.045, 0.11], flat: 0.0, lifeMs: [900, 1300], shards: 0, dust: 7 },
  // v1.1 shell: 3–4 fragments flung into one sector, arc + spin
  shell: { count: [3, 4], hs: [1.1, 1.8], vs: [2.2, 3.0], size: [0.11, 0.15], flat: 0.75, lifeMs: [1000, 1200], shards: 3, dust: 2, sector: true },
};

/**
 * burst — debris explosion. Opaque toon chunks (shrink out) + sprite shards / dust.
 * params: pos | gx gy (ground point), variant ('crab'|'shell'|'sand'), dir (yaw rad, shell sector), scale
 */
export function burst(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  const variant = BURST[params.variant] ? params.variant : 'crab';
  const cfg = BURST[variant];
  const pal = PALETTE[variant];
  const sectorYaw = params.dir ?? fx.rand.angle();
  const count = params.count ?? fx.n(fx.rand.int(cfg.count[0], cfg.count[1]));
  const floorY = p.y + 0.02;
  const dirAt = () => (cfg.sector ? sectorYaw + fx.rand(-0.45, 0.45) : fx.rand.angle());
  let n = 0;
  for (let i = 0; i < count; i++) {
    const a = dirAt();
    const hs = fx.rand(cfg.hs[0], cfg.hs[1]) * s;
    fx.chunk({
      x: p.x + fx.rand(-0.06, 0.06) * s, y: p.y + 0.12 * s, z: p.z + fx.rand(-0.06, 0.06) * s,
      vx: Math.sin(a) * hs, vy: fx.rand(cfg.vs[0], cfg.vs[1]) * Math.sqrt(s), vz: Math.cos(a) * hs,
      gravity: 9.5, drag: 1.2, floorY, floorMode: FLOOR.CLAMP,
      size: fx.rand(cfg.size[0], cfg.size[1]) * s, lifeMs: fx.rand(cfg.lifeMs[0], cfg.lifeMs[1]),
      color: weighted(fx, pal), stretch: cfg.flat, fadeOut: 0.65,
      rot: fx.rand.angle(), rotVel: fx.rand(6, 14) * fx.rand.sign(),
    });
    n++;
  }
  const shards = cfg.shards ? fx.n(cfg.shards) : 0;
  for (let i = 0; i < shards; i++) {
    const a = dirAt();
    const hs = fx.rand(cfg.hs[0], cfg.hs[1]) * s;
    fx.sprite({
      x: p.x, y: p.y + 0.12 * s, z: p.z,
      vx: Math.sin(a) * hs, vy: fx.rand(cfg.vs[0], cfg.vs[1]) * Math.sqrt(s), vz: Math.cos(a) * hs,
      gravity: 9.5, drag: 1.2, floorY, floorMode: FLOOR.CLAMP,
      size: fx.rand(0.1, 0.16) * s, lifeMs: fx.rand(cfg.lifeMs[0], cfg.lifeMs[1]),
      color: weighted(fx, pal), alpha: 1, shape: SHAPE.SHARD, fadeOut: 0.6,
      rot: fx.rand.angle(), rotVel: fx.rand(5, 10) * fx.rand.sign(),
    });
    n++;
  }
  const dust = cfg.dust ? fx.n(cfg.dust) : 0;
  for (let i = 0; i < dust; i++) {
    const a = fx.rand.angle();
    const sp = fx.rand(0.3, 0.9) * s;
    const size = fx.rand(0.14, 0.24) * s;
    fx.sprite({
      x: p.x, y: p.y + 0.1 * s, z: p.z,
      vx: Math.sin(a) * sp, vy: fx.rand(0.3, 0.7) * s, vz: Math.cos(a) * sp, gravity: -0.3, drag: 2.5,
      size0: size, size1: size * 1.6, lifeMs: fx.rand(600, 900),
      color: lin('rgb(232,212,165)'), alpha: 0.5, shape: SHAPE.PUFF, fadeIn: 0.05, fadeOut: 0.15,
    });
    n++;
  }
  return n;
}

const FEATHER_COLORS = ['#f0f0f0', '#e8e8e8', '#d0d0d0', '#c8c8c8', '#a0a0a0'];

/**
 * feather — seagull death feathers: 5–9 flutter down with sway & spin.
 * params: pos | gx gy h (bird position, may be in the air), floorY (default: tile top under the bird),
 *         count, scale
 */
export function feather(fx, params = {}) {
  const p = fx.pos(params);
  const s = params.scale ?? 1;
  const count = params.count ?? fx.n(fx.rand.int(5, 9));
  const floorY = params.floorY ?? fx.floorAt(p.x, p.z, p.y - 1);
  let n = 0;
  for (let i = 0; i < count; i++) {
    const a = fx.rand.angle();
    const sp = fx.rand(0.5, 1.2) * s;
    fx.sprite({
      x: p.x + fx.rand(-0.08, 0.08) * s, y: p.y + fx.rand(-0.05, 0.05) * s, z: p.z + fx.rand(-0.08, 0.08) * s,
      vx: Math.cos(a) * sp, vy: fx.rand(0.6, 1.4) * s, vz: Math.sin(a) * sp,
      gravity: 1.1, drag: 2.2, sway: fx.rand(0.08, 0.16) * s, floorY, floorMode: FLOOR.CLAMP,
      size: fx.rand(0.15, 0.22) * s, lifeMs: fx.rand(1400, 2200),
      color: lin(fx.rand.pick(FEATHER_COLORS)), alpha: 1, shape: SHAPE.FEATHER, fadeIn: 0.03, fadeOut: 0.6,
      rot: fx.rand.angle(), rotVel: fx.rand(1.5, 4) * fx.rand.sign(),
    });
    n++;
  }
  return n;
}
