// M8 FX — per-particle instance layout shared by every GPU particle pool.
//
// One particle = STRIDE float32s in a single interleaved instanced buffer
// (one vertex buffer per pool, which keeps WebGPU's 8-vertex-buffer limit
// and WebGL2's 16-attribute limit comfortable).
//
//   slot  x          y          z          w
//   A     p0.x       p0.y       p0.z       t0      (spawn time, ms since the view epoch)
//   B     v0.x       v0.y       v0.z       life    (ms)
//   C     size0      size1      rot0       rotVel  (world units, rad, rad/s)
//   D     col0.r     col0.g     col0.b     alpha   (linear rgb)
//   E     col1.r     col1.g     col1.b     shape   (SHAPE id)
//   F     gravity    drag       floorY     floorMode
//   G     fadeIn     fadeOut    sway       stretch
//
// Everything after spawn (position, rotation, size, colour, fade, death) is
// evaluated on the GPU from the view clock uniform (ms); the CPU only writes a
// particle once. Time stamps and durations are ms (ARCHITECTURE § 2); rates stay
// per second (velocity u/s, gravity u/s², rotVel rad/s, drag 1/s).

export const STRIDE = 28;

export const OFF = {
  A: 0, B: 4, C: 8, D: 12, E: 16, F: 20, G: 24,
};

/** Fragment shape ids (see core/nodes.js shapeBuilders). */
export const SHAPE = {
  PUFF: 0,     // flat cel smoke puff (2-tone)
  DISC: 1,     // water droplet (rim + highlight)
  RING: 2,     // thin ring
  BUBBLE: 3,   // translucent bubble with rim + highlight
  FEATHER: 4,  // long ellipse with quill
  SHARD: 5,    // kite shard (shell / crab shell)
  STAR: 6,     // 4-point sparkle (additive)
  GLOW: 7,     // soft radial glow (additive)
  FOOT: 8,     // footprint decal (ground)
  SCORCH: 9,   // laser scorch decal (ground)
  CROWN: 10,   // splash crown ring (ground)
  RIPPLE: 11,  // double ripple ring that thins with age (ground)
};

/** floorMode values. */
export const FLOOR = {
  CLAMP: 0,    // rest on floorY (chunks, feathers, sand)
  DIE: 1,      // vanish when crossing floorY (droplets into water)
  NONE: 2,     // ignore floorY
};

export const NO_FLOOR = -1e4;
