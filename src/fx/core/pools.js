// M8 FX — the four shared particle pools (≤ 4 draw calls for all particle presets).
//
//   sprite  alpha-blended view-facing quads  (smoke, droplets, bubbles, feathers, shards, rain)
//   glow    additive light quads → bloom     (sparkles, glows, laser hit, shield sparks)
//   ground  alpha-blended XZ decals           (footprints, ripples, crowns, scorches, rain rings)
//   chunk   small opaque toon meshes          (crab / shell / sand debris)
//
// Night (ARCHITECTURE § 9.3): every material goes through materials.adopt().
//   sprite / chunk  darkAnchor = particle centre (the whole particle darkens together)
//   ground          darkAnchor = fragment world xz (decals lie on the tiles)
//   glow            ignoreDarkness (light; v1.1 draws these after ndClear())

import * as THREE from 'three/webgpu';
import { vec4, varying, normalize } from 'three/tsl';
import { GpuParticlePool, FxNodeMaterial, FxToonMaterial } from './GpuParticlePool.js';
import {
  particleNodes, particleAnchor, billboardPositionView, groundPositionView, chunkPositionView, quadFragment,
} from './nodes.js';
import { SHAPE } from './layout.js';

export const POOL_SHAPES = {
  sprite: [SHAPE.PUFF, SHAPE.DISC, SHAPE.BUBBLE, SHAPE.FEATHER, SHAPE.SHARD, SHAPE.RING],
  glow: [SHAPE.STAR, SHAPE.GLOW],
  ground: [SHAPE.FOOT, SHAPE.RIPPLE, SHAPE.CROWN, SHAPE.SCORCH],
};

export const DEFAULT_CAPACITY = { sprite: 8192, glow: 4096, ground: 2048, chunk: 2048 };

/** Emissive gain of the glow pool (bloom threshold is 0.15 on the emissive buffer). */
export const GLOW_INTENSITY = 1.6;

function quadGeometry() {
  const g = new THREE.PlaneGeometry(1, 1); // xy in [-0.5, 0.5]
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  return g;
}

function chunkGeometry() {
  // Low-poly faceted nugget, flat-shaded for the toon look.
  const g = new THREE.IcosahedronGeometry(0.5, 0);
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/**
 * @param {object} o
 * @param {any} o.materials   ctx.materials (render/materials.js)
 * @param {any} o.uMs         view clock uniform (ms)
 * @param {Partial<typeof DEFAULT_CAPACITY>} [o.capacity]
 */
export function createPools({ materials, uMs, capacity = {} }) {
  const cap = { ...DEFAULT_CAPACITY, ...capacity };
  const pools = {};

  // sprite ────────────────────────────────────────────────────────────────
  {
    const P = particleNodes(uMs);
    const m = new FxNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    m.name = 'fx_sprite';
    m.fxPositionView = billboardPositionView(P);
    Object.assign(m, quadFragment(P, POOL_SHAPES.sprite));
    materials.adopt(m, { darkAnchor: particleAnchor(P) });
    pools.sprite = new GpuParticlePool({ name: 'sprite', capacity: cap.sprite, geometry: quadGeometry(), material: m, renderOrder: 3 });
  }

  // glow (additive light, enters bloom through emissive) ──────────────────
  {
    const P = particleNodes(uMs);
    const m = new FxNodeMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
    });
    m.name = 'fx_glow';
    m.fxPositionView = billboardPositionView(P);
    Object.assign(m, quadFragment(P, POOL_SHAPES.glow, { emissive: true, intensity: GLOW_INTENSITY }));
    materials.adopt(m, { ignoreDarkness: true });
    pools.glow = new GpuParticlePool({ name: 'glow', capacity: cap.glow, geometry: quadGeometry(), material: m, renderOrder: 4 });
  }

  // ground decals ─────────────────────────────────────────────────────────
  {
    const P = particleNodes(uMs);
    const m = new FxNodeMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    m.name = 'fx_ground';
    const g = groundPositionView(P);
    m.fxPositionView = g.positionView;
    Object.assign(m, quadFragment(P, POOL_SHAPES.ground));
    materials.adopt(m, { darkAnchor: g.worldXZ });
    pools.ground = new GpuParticlePool({ name: 'ground', capacity: cap.ground, geometry: quadGeometry(), material: m, renderOrder: 1 });
  }

  // chunk (opaque toon nuggets, shrink-out) ───────────────────────────────
  // Toon-lit with the engine's shared ramp, so sun colour / dusk / night lamp
  // apply like on every other toon object. No outline: chunks are < 0.15u
  // (ART_DIRECTION § 4: tiny parts get outline: false).
  {
    const P = particleNodes(uMs);
    const m = new FxToonMaterial();
    m.name = 'fx_chunk';
    m.gradientMap = materials.gradientMap;
    const c = chunkPositionView(P);
    m.fxPositionView = c.positionView;
    m.normalNode = normalize(varying(c.normalView, 'vFxChunkN'));
    m.colorNode = vec4(varying(P.color, 'vFxChunkColor'), 1.0);
    materials.adopt(m, { darkAnchor: particleAnchor(P, 'vFxChunkAnchor'), outline: false });
    pools.chunk = new GpuParticlePool({ name: 'chunk', capacity: cap.chunk, geometry: chunkGeometry(), material: m, renderOrder: 0 });
  }

  return pools;
}
