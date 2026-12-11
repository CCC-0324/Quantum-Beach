// M8 FX — TSL node graphs for GPU particles.
//
// The vertex stage evaluates each particle analytically from its spawn data
// and the view clock uniform (closed-form ballistic motion with linear drag),
// so the CPU never touches a particle after it is spawned.
//
// Time: the clock uniform and the stored t0 / life are ms (ARCHITECTURE § 2);
// the motion maths converts to seconds because rates are per second.

import {
  attribute, float, vec2, vec3, vec4, mix, smoothstep, step, select, exp,
  sin, cos, atan, length, normalize, max, min, clamp, abs, floor, dot, cross,
  positionGeometry, normalGeometry, modelViewMatrix, varying, rotate, hash,
  instanceIndex, Fn, If, Discard, PI,
} from 'three/tsl';
import { SHAPE } from './layout.js';

/**
 * Per-particle motion & look, evaluated in the vertex stage.
 * @param {import('three/tsl').UniformNode} uMs view clock, ms since the view epoch
 */
export function particleNodes(uMs) {
  const A = attribute('iA', 'vec4');
  const B = attribute('iB', 'vec4');
  const C = attribute('iC', 'vec4');
  const D = attribute('iD', 'vec4');
  const E = attribute('iE', 'vec4');
  const F = attribute('iF', 'vec4');
  const G = attribute('iG', 'vec4');

  const p0 = A.xyz, t0 = A.w;
  const v0 = B.xyz, life = B.w.mul(0.001);
  const size0 = C.x, size1 = C.y, rot0 = C.z, rotVel = C.w;
  const col0 = D.xyz, alpha0 = D.w;
  const col1 = E.xyz, shape = E.w;
  const gravity = F.x, drag = F.y, floorY = F.z, floorMode = F.w;
  const fadeIn = G.x, fadeOut = G.y, sway = G.z, stretch = G.w;

  const age = uMs.sub(t0).mul(0.001); // seconds
  const ageC = max(age, 0.0);
  const tN = clamp(age.div(max(life, 1e-4)), 0.0, 1.0);
  const born = step(0.0, age);
  const notExpired = step(age, life);

  // Linear drag k:  v' = a - k v   →   x(t) = x0 + v0·f + a·(t - f)/k,  f = (1 - e^{-kt})/k
  const k = max(drag, 1e-4);
  const ek = exp(k.negate().mul(ageC));
  const fExact = float(1.0).sub(ek).div(k);
  const gExact = ageC.sub(fExact).div(k);
  const t2 = ageC.mul(ageC);
  const fSeries = ageC.sub(k.mul(t2).mul(0.5));
  const gSeries = t2.mul(0.5).sub(k.mul(t2).mul(ageC).div(6.0));
  const small = k.lessThan(0.02);
  const f = select(small, fSeries, fExact);
  const g = select(small, gSeries, gExact);

  const swayRamp = smoothstep(0.0, 0.25, ageC);
  const swayOff = vec3(
    sin(ageC.mul(5.3).add(rot0.mul(3.1))),
    0.0,
    cos(ageC.mul(4.1).add(rot0.mul(1.7))),
  ).mul(sway.mul(swayRamp));

  const raw = p0.add(v0.mul(f)).add(vec3(0.0, gravity.negate().mul(g), 0.0)).add(swayOff);
  const landed = step(raw.y, floorY); // 1 when at / below the floor
  const isDie = step(0.5, floorMode).mul(step(floorMode, 1.5));
  const isNone = step(1.5, floorMode);
  const y = mix(max(raw.y, floorY), raw.y, isNone);
  const pos = vec3(raw.x, y, raw.z);

  const alive = born.mul(notExpired).mul(float(1.0).sub(isDie.mul(landed)));
  const vel = v0.mul(ek).add(vec3(0.0, gravity.negate().mul(f), 0.0));
  const size = mix(size0, size1, tN);
  const rot = rot0.add(rotVel.mul(f)); // spin bleeds off with the same drag
  const fade = smoothstep(0.0, max(fadeIn, 1e-3), tN)
    .mul(float(1.0).sub(smoothstep(min(fadeOut, 0.999), 1.0, tN)));
  const alpha = alpha0.mul(fade).mul(alive);
  const color = mix(col0, col1, tN);

  return { age: ageC, tN, alive, pos, vel, size, rot, alpha, color, shape, stretch, fadeOut, landed };
}

/**
 * World xz of the particle centre as a varying: the night-mask anchor
 * (materials.adopt darkAnchor) — each particle darkens as a whole, like
 * darkAnchor 'object' per instance.
 */
export function particleAnchor(P, name = 'vFxAnchor') {
  return varying(P.pos.xz, name);
}

/** View-facing quad; optional velocity stretch (droplets). Returns view-space position. */
export function billboardPositionView(P) {
  const corner = positionGeometry.xy; // quad in [-0.5, 0.5]
  const mv = modelViewMatrix.mul(vec4(P.pos, 1.0));
  const vv = modelViewMatrix.mul(vec4(P.vel, 0.0)).xy;
  const vlen = length(vv);
  const useStretch = P.stretch.greaterThan(0.0).and(vlen.greaterThan(1e-3));
  const ang = select(useStretch, atan(vv.y, vv.x).sub(PI.mul(0.5)), P.rot);
  const sy = select(useStretch, float(1.0).add(P.stretch.mul(vlen)), float(1.0));
  const c = rotate(corner.mul(vec2(1.0, sy)).mul(P.size.mul(P.alive)), ang);
  return vec3(mv.xy.add(c), mv.z);
}

/**
 * Quad lying on the XZ plane (decals, ripples).
 * @returns {{ positionView: any, worldXZ: any }} worldXZ = per-fragment night-mask anchor
 */
export function groundPositionView(P) {
  const c = rotate(positionGeometry.xy, P.rot).mul(P.size.mul(P.alive));
  const world = P.pos.add(vec3(c.x, 0.0, c.y.negate()));
  return { positionView: modelViewMatrix.mul(vec4(world, 1.0)).xyz, worldXZ: varying(world.xz, 'vFxGroundXZ') };
}

function rodrigues(v, axis, ang) {
  const c = cos(ang), s = sin(ang);
  return v.mul(c).add(cross(axis, v).mul(s)).add(axis.mul(dot(axis, v).mul(float(1.0).sub(c))));
}

/**
 * Small 3D mesh (chunks / grains). Shrinks out instead of fading so it can stay
 * opaque (no sorting). stretch = flatten factor along local Y.
 * @returns {{ positionView: any, normalView: any }} normalView is a vertex-stage view-space normal
 */
export function chunkPositionView(P) {
  const id = float(instanceIndex);
  const axis = normalize(vec3(hash(id).sub(0.5), hash(id.add(17.31)).sub(0.5), hash(id.add(41.7)).sub(0.5)).add(vec3(0.0, 0.0001, 0.0)));
  const shrink = float(1.0).sub(smoothstep(min(P.fadeOut, 0.999), 1.0, P.tN));
  const scale = P.size.mul(P.alive).mul(shrink);
  const flatten = float(1.0).sub(clamp(P.stretch, 0.0, 0.9));
  const local = positionGeometry.mul(vec3(1.0, flatten, 1.0)).mul(scale);
  const world = P.pos.add(rodrigues(local, axis, P.rot));
  const n = rodrigues(normalGeometry.mul(vec3(flatten, 1.0, flatten)), axis, P.rot);
  return {
    positionView: modelViewMatrix.mul(vec4(world, 1.0)).xyz,
    normalView: normalize(modelViewMatrix.mul(vec4(n, 0.0)).xyz),
  };
}

// ── fragment shapes ─────────────────────────────────────────────────────────
// Every shape returns vec3(mask, shade, white):
//   mask  → coverage alpha, shade → colour multiplier, white → mix toward white

const shapeBuilders = {
  [SHAPE.PUFF]: (p) => {
    // flat cel puff: lit body + shadow crescent lower-right (no gloss, so it reads as smoke)
    const d = length(p);
    const mask = float(1.0).sub(smoothstep(0.86, 1.0, d));
    const shadow = smoothstep(0.6, 0.7, length(p.sub(vec2(-0.32, 0.32))));
    const lit = float(1.0).sub(smoothstep(0.3, 0.4, length(p.sub(vec2(-0.3, 0.34)))));
    return vec3(mask, mix(1.0, 0.8, shadow).add(lit.mul(0.08)), 0.0);
  },
  [SHAPE.DISC]: (p) => {
    const d = length(p);
    const mask = float(1.0).sub(smoothstep(0.84, 1.0, d));
    const rim = smoothstep(0.62, 0.8, d);
    const hl = float(1.0).sub(smoothstep(0.18, 0.28, length(p.sub(vec2(-0.3, 0.34)))));
    return vec3(mask, mix(1.0, 0.72, rim), hl.mul(0.8));
  },
  [SHAPE.RING]: (p) => {
    const d = length(p);
    const mask = smoothstep(0.6, 0.72, d).mul(float(1.0).sub(smoothstep(0.88, 1.0, d)));
    return vec3(mask, 1.0, 0.0);
  },
  [SHAPE.BUBBLE]: (p) => {
    const d = length(p);
    const outer = float(1.0).sub(smoothstep(0.86, 1.0, d));
    const rim = smoothstep(0.62, 0.8, d);
    const hl = float(1.0).sub(smoothstep(0.14, 0.24, length(p.sub(vec2(-0.32, 0.34)))));
    const mask = outer.mul(mix(0.28, 1.0, max(rim, hl)));
    return vec3(mask, 1.0, hl.mul(0.9));
  },
  [SHAPE.FEATHER]: (p) => {
    const e = length(vec2(p.x, p.y.mul(2.7)));
    const mask = float(1.0).sub(smoothstep(0.84, 1.0, e));
    const quill = float(1.0).sub(smoothstep(0.035, 0.07, abs(p.y))).mul(step(abs(p.x), 0.86));
    const side = select(p.y.lessThan(0.0), float(0.88), float(1.0));
    return vec3(mask, side.mul(mix(1.0, 0.62, quill)), 0.0);
  },
  [SHAPE.SHARD]: (p) => {
    const ax = abs(p.x).div(0.62);
    const kite = select(p.y.greaterThan(0.0), ax.add(p.y.div(0.95)), ax.add(p.y.negate().div(0.62)));
    const mask = float(1.0).sub(smoothstep(0.88, 1.0, kite));
    const edge = smoothstep(0.66, 0.82, kite);
    const facet = select(p.x.greaterThan(0.0), float(0.86), float(1.0));
    return vec3(mask, facet.mul(mix(1.0, 0.58, edge)), 0.0);
  },
  [SHAPE.STAR]: (p) => {
    const a = abs(p);
    const d = length(p);
    const rays = exp(a.x.mul(-14.0)).mul(exp(a.y.mul(-2.4))).add(exp(a.y.mul(-14.0)).mul(exp(a.x.mul(-2.4))));
    const core = exp(d.mul(d).mul(-22.0));
    const glow = exp(d.mul(-3.6)).mul(0.35);
    const fall = float(1.0).sub(smoothstep(0.85, 1.0, d));
    return vec3(clamp(rays.add(core).add(glow), 0.0, 1.0).mul(fall), 1.0, core.mul(0.8));
  },
  [SHAPE.GLOW]: (p) => {
    const d = length(p);
    const m = float(1.0).sub(smoothstep(0.0, 1.0, d));
    return vec3(m.mul(m), 1.0, 0.0);
  },
  [SHAPE.FOOT]: (p) => {
    // p.y = forward. Sole ellipse + three toe dots, lighter pushed-up rim.
    const sole = length(vec2(p.x.div(0.36), p.y.add(0.16).div(0.66)));
    const soleM = float(1.0).sub(smoothstep(0.86, 1.0, sole));
    const toe = (cx, cy, r) => float(1.0).sub(smoothstep(r * 0.8, r, length(p.sub(vec2(cx, cy)))));
    const toes = max(max(toe(-0.21, 0.6, 0.16), toe(0.0, 0.7, 0.17)), toe(0.21, 0.6, 0.16));
    const mask = max(soleM, toes);
    const rim = smoothstep(0.62, 0.92, sole).mul(soleM);
    return vec3(mask, mix(1.0, 0.8, rim), 0.0);
  },
  [SHAPE.SCORCH]: (p) => {
    const d0 = length(p);
    const wob = float(1.0).add(sin(atan(p.y, p.x).mul(5.0)).mul(0.08)).add(sin(atan(p.y, p.x).mul(9.0).add(1.3)).mul(0.05));
    const d = d0.mul(wob);
    const mask = float(1.0).sub(smoothstep(0.72, 1.0, d));
    const hot = float(1.0).sub(smoothstep(0.0, 0.5, d));
    return vec3(mask, float(1.0).add(hot.mul(0.7)), 0.0);
  },
  [SHAPE.CROWN]: (p) => {
    const d = length(p);
    const mask = float(1.0).sub(smoothstep(0.05, 0.1, abs(d.sub(0.88))));
    return vec3(mask, 1.0, 0.25);
  },
};

/** RIPPLE needs the normalised age (inner ring appears after 15%, lines thin). */
function rippleShape(p, tN) {
  const d = length(p);
  const th = mix(0.09, 0.035, tN);
  const outer = float(1.0).sub(smoothstep(th, th.add(0.04), abs(d.sub(0.9))));
  const t2 = clamp(tN.sub(0.15).div(0.85), 0.0, 1.0);
  const r2 = float(0.9).mul(0.6).mul(t2).div(max(tN, 1e-3));
  const inner = float(1.0).sub(smoothstep(th.mul(0.7), th.mul(0.7).add(0.04), abs(d.sub(r2)))).mul(step(0.15, tN)).mul(0.6);
  return vec3(max(outer, inner), 1.0, 0.0);
}

/**
 * Builds a fragment shape selector containing only the shapes a pool uses.
 * @param {number[]} shapeIds
 */
export function buildShapeNode(shapeIds) {
  return Fn(([p, tN, shapeIn]) => {
    const s = floor(shapeIn.add(0.5));
    const res = vec3(0.0, 1.0, 0.0).toVar();
    shapeIds.forEach((id, i) => {
      const body = () => {
        res.assign(id === SHAPE.RIPPLE ? rippleShape(p, tN) : shapeBuilders[id](p));
      };
      if (i === 0) {
        if (shapeIds.length === 1) body();
        else If(s.equal(float(id)), body);
      } else {
        If(s.equal(float(id)), body);
      }
    });
    return res;
  });
}

/**
 * Fragment colour/alpha for quad pools. No night handling here: the pool's
 * material goes through materials.adopt(), which applies the shared night mask.
 *
 * - default: normal alpha blending → { colorNode, opacityNode }
 * - emissive: light (additive pool) → the shape alpha is folded into
 *   emissiveNode so it reaches both the colour target and the bloom
 *   (MRT emissive) target with the same weight.
 * @param {object} [o]
 * @param {boolean} [o.emissive=false]
 * @param {number} [o.intensity=1] emissive gain
 * @returns {{ colorNode: any, opacityNode: any, emissiveNode?: any }}
 */
export function quadFragment(P, shapeIds, { emissive = false, intensity = 1 } = {}) {
  const vColor = varying(P.color, 'vFxColor');
  const vAlpha = varying(P.alpha, 'vFxAlpha');
  const vTN = varying(P.tN, 'vFxTN');
  const vShape = varying(P.shape, 'vFxShape');
  const vP = varying(positionGeometry.xy.mul(2.0), 'vFxP');
  const shapeFn = buildShapeNode(shapeIds);

  const out = Fn(() => {
    const sh = shapeFn(vP, vTN, vShape);
    const a = vAlpha.mul(sh.x);
    If(a.lessThan(0.004), () => { Discard(); });
    const rgb = mix(vColor.mul(sh.y), vec3(1.0), clamp(sh.z, 0.0, 1.0));
    return vec4(rgb, a);
  })();
  if (emissive) {
    return { colorNode: vec4(0.0, 0.0, 0.0, 1.0), opacityNode: float(1.0), emissiveNode: out.xyz.mul(out.w).mul(intensity) };
  }
  return { colorNode: vec4(out.xyz, 1.0), opacityNode: out.w };
}
