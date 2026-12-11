// ████████████████████████████████████████████████████████████
// src/render/daynight.js — 晝夜週期（同 v1.1 § 00b）
//   白天 300000ms → 轉換 10000ms → 夜晚 30000ms → 轉換 10000ms → 循環
//   輸出 nightFactor（0 白天 … 1 夜晚）與 phase（'day' | 'toNight' | 'night' | 'toDay'）。
//   apply() 依 nightFactor 內插燈光顏色／強度（白天暖白 → 黃昏橘 → 夜晚深藍、極弱）、
//   背景天色，並把 nightFactor 寫進 materials 的共用 uniform（夜晚黑暗遮罩）。
//   setTimeOverride(t)：除錯用，t 為週期內毫秒（0..CYCLE_MS）或 'day' | 'dusk' | 'night'；null 取消。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';
import { DAY_MS, TRANS_MS, NIGHT_MS, CYCLE_MS } from '../core/units.js';
import { DAY_ENV } from './lighting.js';

export const TIME_PRESETS = Object.freeze({ day: 0, dusk: DAY_MS + TRANS_MS * 0.5, night: DAY_MS + TRANS_MS + NIGHT_MS * 0.5 });

const DUSK_ENV = { hemiSky: 0xf2c79a, hemiGround: 0x8a6a55, hemiIntensity: 1.15, sunColor: 0xff9a52, sunIntensity: 1.5, playerLight: 0.6 };
const NIGHT_ENV = { hemiSky: 0x24345e, hemiGround: 0x141a2c, hemiIntensity: 0.32, sunColor: 0x5d74b8, sunIntensity: 0.22, playerLight: 2.2 };
// 背景天色（上／下兩色，對應 screenUV.y 漸層）
export const SKY = Object.freeze({
  day:   [0xf1f4ea, 0xa9cfdc],
  dusk:  [0xf6d2ad, 0x9a9cb8],
  night: [0x0f2744, 0x061426],
});

/** 週期內毫秒 → { phase, nightFactor }（純函式，邏輯層也能用） */
export function phaseAt(tCycle) {
  const t = ((tCycle % CYCLE_MS) + CYCLE_MS) % CYCLE_MS;
  if (t < DAY_MS) return { phase: 'day', nightFactor: 0 };
  if (t < DAY_MS + TRANS_MS) return { phase: 'toNight', nightFactor: (t - DAY_MS) / TRANS_MS };
  if (t < DAY_MS + TRANS_MS + NIGHT_MS) return { phase: 'night', nightFactor: 1 };
  return { phase: 'toDay', nightFactor: 1 - (t - DAY_MS - TRANS_MS - NIGHT_MS) / TRANS_MS };
}

const ca = new THREE.Color(), cb = new THREE.Color();
const lerpHex = (a, b, k) => ca.set(a).lerp(cb.set(b), k).getHex();
function envAt(f) {
  // 0 → 0.5 白天→黃昏、0.5 → 1 黃昏→夜晚
  const [A, B, k] = f < 0.5 ? [DAY_ENV, DUSK_ENV, f / 0.5] : [DUSK_ENV, NIGHT_ENV, (f - 0.5) / 0.5];
  const out = {};
  for (const key of Object.keys(A)) out[key] = /Sky|Ground|Color/.test(key) ? lerpHex(A[key], B[key], k) : A[key] + (B[key] - A[key]) * k;
  return out;
}
export function skyAt(f) {
  const [A, B, k] = f < 0.5 ? [SKY.day, SKY.dusk, f / 0.5] : [SKY.dusk, SKY.night, (f - 0.5) / 0.5];
  return [lerpHex(A[0], B[0], k), lerpHex(A[1], B[1], k)];
}

export function createDayNight({ startMs = 0 } = {}) {
  let override = null;
  const dn = {
    nightFactor: 0, phase: 'day', tCycle: 0,
    /** nowMs：遊戲時間（毫秒） */
    update(nowMs) {
      dn.tCycle = override !== null ? override : ((nowMs - startMs) % CYCLE_MS);
      const r = phaseAt(dn.tCycle);
      dn.phase = r.phase; dn.nightFactor = r.nightFactor;
      return dn;
    },
    setTimeOverride(t) {
      if (t === null || t === undefined) { override = null; return; }
      override = typeof t === 'string' ? TIME_PRESETS[t] ?? 0 : t;
    },
    get override() { return override; },
    /** 把結果套到燈光、背景與材質 uniform */
    apply({ lighting, sky, uniforms }) {
      const f = dn.nightFactor;
      if (lighting) lighting.setEnv(envAt(f));
      if (sky) { const [top, bottom] = skyAt(f); sky.top.value.setHex(top); sky.bottom.value.setHex(bottom); }
      if (uniforms) uniforms.night.value = f;
    },
  };
  return dn;
}
