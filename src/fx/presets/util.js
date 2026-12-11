// M8 FX — preset helpers.
import { Color } from 'three/webgpu';

const _c = new Color();
const cache = new Map();

/** sRGB hex / css colour → cached linear [r, g, b]. */
export function lin(hex) {
  let v = cache.get(hex);
  if (!v) {
    _c.set(hex);
    v = [_c.r, _c.g, _c.b];
    cache.set(hex, v);
  }
  return v;
}

export function makeRand(random = Math.random) {
  const r = (min = 0, max = 1) => min + (max - min) * random();
  r.int = (min, max) => Math.floor(min + (max - min + 1) * random()); // inclusive
  r.pick = (arr) => arr[Math.floor(random() * arr.length) % arr.length];
  r.sign = () => (random() < 0.5 ? -1 : 1);
  r.angle = () => random() * Math.PI * 2;
  return r;
}

export const TAU = Math.PI * 2;
