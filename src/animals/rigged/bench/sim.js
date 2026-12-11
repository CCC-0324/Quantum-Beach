// M7a 測試台用的 v1.1 動物邏輯移植（精簡版，只用來驅動 test/animals-rigged.html 的 View）。
// 產生的 state 物件欄位與 v1.1 相同（seagull / crabs / crabTrails / crabFootprintFrame / restRabbit / shark），
// 用來驗證 View 只依賴 v1.1 契約。數值常數取自 reference/Quantum-Beach_v1.1.html 同名常數；以 60Hz 固定步進
// （v1.1 為每幀邏輯）。正式遊戲邏輯不屬於 M7a，請勿在遊戲中引用本檔。
import { COLS, ROWS, TERRAIN } from '../../../core/units.js';

/**
 * 測試台地圖（20×18，依 gx 分帶，與 v1.1 海灘同樣由海到陸）：
 *   gx 0–4 深海、5–6 淺海、7–13 沙、14–19 草（右上角幾格石頭）。
 */
export const BENCH_BANDS = Object.freeze({ deepMax: 4, shallowMax: 6, sandMax: 13 });
export function makeBenchMap() {
  const map = [];
  for (let gy = 0; gy < ROWS; gy++) {
    const row = [];
    for (let gx = 0; gx < COLS; gx++) {
      let t;
      if (gx <= BENCH_BANDS.deepMax) t = TERRAIN.DEEP;
      else if (gx <= BENCH_BANDS.shallowMax) t = TERRAIN.SHALLOW;
      else if (gx <= BENCH_BANDS.sandMax) t = TERRAIN.SAND;
      else t = (gx >= 18 && gy <= 2) ? TERRAIN.STONE : TERRAIN.GRASS;
      row.push(t);
    }
    map.push(row);
  }
  return map;
}

/** 可重現的亂數（截圖用）；seedSim(n) 之後所有亂數由 mulberry32 產生。 */
let random = Math.random;
export function seedSim(seed) {
  let a = seed >>> 0;
  random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => t * t * (3 - 2 * t);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const rnd = (a, b) => a + random() * (b - a);

// v1.1 常數
const CRAB_WANDER_RANGE = 5, CRAB_FLEE_DIST = 5, CRAB_SPEED_NORMAL = 0.014, CRAB_SPEED_FLEE = 0.22;
const CRAB_FOOTPRINT_LIFETIME = 1800, CRAB_CAPTURE_COOLDOWN_FRAMES = 3600, SEAGULL_HUNT_RANGE = 5;
const REST_RABBIT_RANGE = 3;
const SHARK_NORMAL_SPEED = 0.012, SHARK_CHARGE_SPEED = 0.12, SHARK_DETECT_RANGE = 10, SHARK_SINK_MS = 900;

export class AnimalSim {
  /** @param {{ tileAt: (gx:number, gy:number) => number, nowMs?: number }} opts */
  constructor({ tileAt, nowMs = 1000 } = {}) {
    this.tileAt = tileAt;
    this.now = nowMs;          // ms（與 View 收到的 nowMs 同一時鐘；v1.1 為 performance.now）
    this.frame = 0;
    this.player = { gx: 12, gy: 9, tx: 12, ty: 9 };
    this.playerResting = false;
    this.restStartTime = 0;
    this.swimmer = null;       // 下水的玩家替身 { gx, gy }
    this.seagull = null;
    this.crabs = [];
    this.crabTrails = {};
    this.crabFootprintFrame = 0;
    this.restRabbit = null;
    this.shark = null;
    this.grassClusters = [[16, 4], [17, 14], [15, 9]];
    this.fishes = [];
    this.events = [];
    this.spawnCrabs();
  }

  get state() {
    return {
      seagull: this.seagull, crabs: this.crabs, crabTrails: this.crabTrails,
      crabFootprintFrame: this.crabFootprintFrame, restRabbit: this.restRabbit, shark: this.shark,
      playerResting: this.playerResting,
    };
  }

  playerScaresWildlife() { return !this.playerResting; }

  step() {
    this.frame++;
    this.now += 1000 / 60;
    this.updateSeagull();
    this.updateCrabs();
    this.updateRestRabbit();
    this.updateShark();
  }

  // ═══════════ 海鷗（§14 updateSeagull，不含築巢） ═══════════
  spawnSeagull({ fishing = false } = {}) {
    const target = fishing ? { gx: rnd(1, 4) | 0, gy: rnd(3, 14) | 0 } : { gx: rnd(8, 12) | 0, gy: rnd(3, 9) | 0 };
    const circleCenterGx = target.gx + 0.5, circleCenterGy = target.gy + 0.5;
    const circleRadius = 2.0 + random() * 2.5;
    const side = Math.floor(random() * 4);
    let startGx, startGy;
    if (side === 0) { startGx = random() * COLS; startGy = -3; }
    else if (side === 1) { startGx = random() * COLS; startGy = ROWS + 3; }
    else if (side === 2) { startGx = -3; startGy = random() * ROWS; }
    else { startGx = COLS + 3; startGy = random() * ROWS; }
    const entryAngle = Math.atan2((circleCenterGy - startGy) / 0.55, circleCenterGx - startGx);
    const entryGx = circleCenterGx + Math.cos(entryAngle) * circleRadius;
    const entryGy = circleCenterGy + Math.sin(entryAngle) * circleRadius * 0.55;
    this.seagull = {
      gx: startGx, gy: startGy, altitude: 1.0, state: 'flying_in',
      landGx: target.gx + 0.5, landGy: target.gy + 0.5, born: this.now,
      wingPhase: random() * Math.PI * 2, flightAngle: Math.atan2(entryGy - startGy, entryGx - startGx),
      feathers: [], entryGx, entryGy, entryAngle, circleAngle: 0, circleRadius, circleCenterGx, circleCenterGy,
      circleTime: 4000 + random() * 4000, circleStart: 0, landProgress: 0, scaredSpeed: false,
      landFacingRight: true, isFishing: fishing, targetFish: null, carryingFish: null,
      fishCircleMin: 1800 + random() * 1400,
    };
    if (fishing) this.fishes = [{ gx: target.gx + rnd(-1.5, 1.5), gy: target.gy + rnd(-1.5, 1.5), hue: rnd(170, 220) | 0 }];
  }

  startTakingOff(sg, scared) {
    const side = Math.floor(random() * 4);
    if (side === 0) { sg.exitGx = random() * COLS; sg.exitGy = -8; }
    else if (side === 1) { sg.exitGx = random() * COLS; sg.exitGy = ROWS + 8; }
    else if (side === 2) { sg.exitGx = -8; sg.exitGy = random() * ROWS; }
    else { sg.exitGx = COLS + 8; sg.exitGy = random() * ROWS; }
    sg.flightAngle = Math.atan2(sg.exitGy - sg.gy, sg.exitGx - sg.gx);
    sg.state = 'taking_off';
    sg.scaredSpeed = !!scared;
  }

  scareSeagull() { if (this.seagull && this.seagull.state !== 'dead') this.startTakingOff(this.seagull, true); }

  killSeagull() {
    const sg = this.seagull;
    if (!sg || sg.state === 'dead') return;
    sg.state = 'dead';
    sg.deathTime = this.now;
    sg.feathers = [{ life: 30 }];   // View 自己做羽毛；這裡只維持 v1.1 的生命週期
  }

  forceHunt() {
    const sg = this.seagull;
    if (!sg || sg.state !== 'perching') return false;
    const prey = this.crabs.find((c) => c.state === 'wander' && !c._captured);
    if (!prey) return false;
    sg.preyCrab = prey; sg.state = 'hunting'; sg.scaredSpeed = true;
    sg.flightAngle = Math.atan2(prey.gy - sg.gy, prey.gx - sg.gx);
    return true;
  }

  turnToward(sg, tx, ty, k) {
    let da = wrap(Math.atan2(ty - sg.gy, tx - sg.gx) - sg.flightAngle);
    sg.flightAngle += da * k;
  }

  flyOut(sg, speed, k) {
    const dx = sg.exitGx - sg.gx, dy = sg.exitGy - sg.gy, dist = Math.hypot(dx, dy);
    this.turnToward(sg, sg.exitGx, sg.exitGy, k);
    sg.gx += (dx / dist) * speed; sg.gy += (dy / dist) * speed;
    if (sg.gx < -8 || sg.gx > COLS + 8 || sg.gy < -8 || sg.gy > ROWS + 8) this.seagull = null;
  }

  updateSeagull() {
    const sg = this.seagull;
    if (!sg) return;
    const now = this.now;
    sg.wingPhase += 0.12;
    const p = this.player;
    const playerNear = () => this.playerScaresWildlife() && Math.hypot(sg.gx - p.tx, sg.gy - p.ty) < 5.0;
    switch (sg.state) {
      case 'flying_in': {
        const speed = 0.055, ex = sg.entryGx - sg.gx, ey = sg.entryGy - sg.gy, d = Math.hypot(ex, ey);
        sg.flightAngle = Math.atan2(ey, ex);
        if (d <= speed * 1.5) {
          sg.gx = sg.entryGx; sg.gy = sg.entryGy; sg.circleAngle = sg.entryAngle;
          sg.flightAngle = Math.atan2(Math.cos(sg.circleAngle) * 0.55, -Math.sin(sg.circleAngle));
          sg.state = 'circling'; sg.circleStart = now;
        } else { sg.gx += (ex / d) * speed; sg.gy += (ey / d) * speed; }
        sg.altitude = 1.0;
        break;
      }
      case 'circling': {
        const elapsed = now - sg.circleStart;
        sg.circleAngle += 0.022;
        sg.gx = sg.circleCenterGx + Math.cos(sg.circleAngle) * sg.circleRadius;
        sg.gy = sg.circleCenterGy + Math.sin(sg.circleAngle) * sg.circleRadius * 0.55;
        sg.flightAngle = Math.atan2(Math.cos(sg.circleAngle) * 0.55, -Math.sin(sg.circleAngle));
        sg.altitude = 1.0;
        if (sg.isFishing) {
          if (elapsed >= sg.fishCircleMin && this.fishes.length) {
            sg.targetFish = this.fishes[0]; sg.state = 'fishing_dive'; sg.scaredSpeed = true;
          }
        } else if (elapsed >= sg.circleTime) {
          sg.landStartGx = sg.gx; sg.landStartGy = sg.gy;
          sg.landAltBaseDist = Math.max(Math.hypot(sg.landGx - sg.gx, sg.landGy - sg.gy), 0.01);
          sg.state = 'landing'; sg.landProgress = 0;
        }
        break;
      }
      case 'landing': {
        const dx = sg.landGx - sg.gx, dy = sg.landGy - sg.gy, dist = Math.hypot(dx, dy);
        this.turnToward(sg, sg.landGx, sg.landGy, 0.12);
        if (dist < 0.12) {
          sg.gx = sg.landGx; sg.gy = sg.landGy; sg.altitude = 0;
          sg.landFacingRight = sg.landGx >= sg.landStartGx;
          sg.state = 'perching'; sg.perchStart = now;
        } else {
          sg.gx += (dx / dist) * 0.038; sg.gy += (dy / dist) * 0.038;
          sg.altitude = Math.max(0, Math.min(1, dist / sg.landAltBaseDist));
        }
        break;
      }
      case 'perching': {
        sg.altitude = 0;
        if (playerNear()) this.startTakingOff(sg, true);
        else {
          const prey = this.crabs.find((c) => !c._captured && c.state === 'wander'
            && Math.abs(c.gx - sg.gx) + Math.abs(c.gy - sg.gy) <= SEAGULL_HUNT_RANGE);
          if (prey && this.autoHunt) { sg.preyCrab = prey; sg.state = 'hunting'; sg.scaredSpeed = true; }
          else if (now - sg.perchStart >= (this.perchMs ?? 10000)) this.startTakingOff(sg, false);
        }
        break;
      }
      case 'hunting': {
        sg.altitude = 0;
        const prey = sg.preyCrab;
        if (!prey || prey._captured || prey.state === 'hidden') { sg.preyCrab = null; this.startTakingOff(sg, true); break; }
        const dx = prey.gx - sg.gx, dy = prey.gy - sg.gy, dist = Math.hypot(dx, dy);
        this.turnToward(sg, prey.gx, prey.gy, 0.35);
        if (dist < 0.25) this.captureCrab(sg, prey);
        else { sg.gx += (dx / dist) * 0.18; sg.gy += (dy / dist) * 0.18; }
        break;
      }
      case 'fishing_dive': {
        const prey = sg.targetFish;
        const dx = prey.gx - sg.gx, dy = prey.gy - sg.gy, dist = Math.hypot(dx, dy);
        this.turnToward(sg, prey.gx, prey.gy, 0.35);
        sg.altitude = Math.max(0, sg.altitude - 0.06);
        if (dist < 0.3) {
          this.events.push({ type: 'splash', gx: prey.gx, gy: prey.gy });
          sg.carryingFish = { bodyLen: 14, bodyW: 6, hue: prey.hue };
          sg.targetFish = null; this.fishes = [];
          this.startTakingOff(sg, true); sg.state = 'flying_out_with_fish';
        } else { sg.gx += (dx / dist) * 0.18; sg.gy += (dy / dist) * 0.18; }
        break;
      }
      case 'flying_out_with_crab': sg.altitude = Math.min(1, sg.altitude + 0.025); this.flyOut(sg, 0.18, 0.35); break;
      case 'flying_out_with_fish': sg.altitude = Math.min(1, sg.altitude + 0.04); this.flyOut(sg, 0.18, 0.35); break;
      case 'taking_off':
        sg.altitude = Math.min(1, sg.altitude + 0.025);
        this.flyOut(sg, sg.scaredSpeed ? 0.18 : 0.06, sg.scaredSpeed ? 0.35 : 0.18);
        break;
      case 'dead':
        if (now - sg.deathTime > 400) this.seagull = null;
        break;
      default: break;
    }
  }

  captureCrab(sg, prey) {
    prey._captured = true;
    prey.state = 'hidden';
    prey.captureCooldown = CRAB_CAPTURE_COOLDOWN_FRAMES;
    prey.hideTimer = CRAB_CAPTURE_COOLDOWN_FRAMES;
    prey.gx = prey.bx; prey.gy = prey.by; prey.tx = prey.bx; prey.ty = prey.by;
    sg.carryingCrab = { dir: prey.dir, frame: prey.frame, legPhase: prey.legPhase };
    sg.preyCrab = null;
    this.startTakingOff(sg, true);
    sg.state = 'flying_out_with_crab';
  }

  // ═══════════ 螃蟹（§17.5 updateCrabs） ═══════════
  spawnCrabs(n = 3) {
    this.crabs = [];
    this.crabTrails = {};
    const used = new Set();
    const spots = [[9, 5], [11, 8], [9, 11], [12, 4], [8, 8]];
    for (const [gx, gy] of spots) {
      if (this.crabs.length >= n) break;
      if (used.has(gx + ',' + gy)) continue;
      used.add(gx + ',' + gy);
      this.crabs.push({
        bx: gx, by: gy, gx, gy, tx: gx, ty: gy, state: 'hidden',
        hideTimer: 60 + Math.floor(random() * 120), wanderTimer: 0,
        dir: random() < 0.5 ? 0 : 1, frame: 0, legPhase: random() * Math.PI * 2, peekTimer: 0, lookoutTimer: 0,
      });
    }
  }

  crabDrunkStep(c) {
    const dirs = [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 }].sort(() => random() - 0.5);
    for (const d of dirs) {
      const nx = Math.round(c.tx) + d.dx, ny = Math.round(c.ty) + d.dy;
      if (this.tileAt(nx, ny) !== 1) continue;
      if (Math.abs(nx - c.bx) > CRAB_WANDER_RANGE || Math.abs(ny - c.by) > CRAB_WANDER_RANGE) continue;
      return { tx: nx, ty: ny };
    }
    return { tx: c.bx, ty: c.by };
  }

  crabsOut() { for (const c of this.crabs) if (c.state === 'hidden' && !c.captureCooldown) c.hideTimer = 0; }

  scareCrabs() {
    for (const c of this.crabs) {
      if (c.state === 'hidden') c.hideTimer = Math.max(c.hideTimer, 420);
      else { c.state = 'flee'; c.tx = c.bx; c.ty = c.by; }
    }
  }

  killCrab(c = this.crabs.find((x) => x.state !== 'hidden')) {
    if (!c) return false;
    c._captured = false;
    c.state = 'hidden';
    c.captureCooldown = CRAB_CAPTURE_COOLDOWN_FRAMES;
    c.hideTimer = CRAB_CAPTURE_COOLDOWN_FRAMES;
    c.gx = c.bx; c.gy = c.by; c.tx = c.bx; c.ty = c.by;
    const ci = this.crabs.indexOf(c);
    if (ci !== -1 && this.crabTrails[ci]) this.crabTrails[ci] = [];
    // 測試台：縮短冷卻，方便重看出洞
    c.captureCooldown = 240; c.hideTimer = 240;
    return true;
  }

  updateCrabs() {
    this.crabFootprintFrame++;
    if (this.crabFootprintFrame % 60 === 0) {
      for (const k in this.crabTrails) this.crabTrails[k] = this.crabTrails[k].filter((p) => this.crabFootprintFrame - p.born < CRAB_FOOTPRINT_LIFETIME);
    }
    const p = this.player;
    this.crabs.forEach((c, ci) => {
      c.frame++;
      const dist = this.playerScaresWildlife() ? Math.abs(p.gx - c.gx) + Math.abs(p.gy - c.gy) : Infinity;
      const speed = c.state === 'flee' ? CRAB_SPEED_FLEE : CRAB_SPEED_NORMAL;
      const ddx = c.tx - c.gx, ddy = c.ty - c.gy, len = Math.hypot(ddx, ddy);
      if (len > 0.04) {
        const step = Math.min(speed, len);
        c.gx += (ddx / len) * step; c.gy += (ddy / len) * step;
        if (ddx > 0.01) c.dir = 0; else if (ddx < -0.01) c.dir = 1;
        if (c.state === 'wander' && (!c._lastTpGx || Math.abs(c.gx - c._lastTpGx) + Math.abs(c.gy - c._lastTpGy) > 0.18)) {
          (this.crabTrails[ci] ||= []).push({ gx: c.gx, gy: c.gy, born: this.crabFootprintFrame });
          c._lastTpGx = c.gx; c._lastTpGy = c.gy;
        }
      } else { c.gx = c.tx; c.gy = c.ty; }
      const atTarget = Math.abs(c.gx - c.tx) < 0.1 && Math.abs(c.gy - c.ty) < 0.1;
      if (c.state === 'hidden') {
        if (c.captureCooldown > 0 && --c.captureCooldown <= 0) { c._captured = false; c.captureCooldown = 0; c.hideTimer = Math.min(c.hideTimer, 60); }
        if (c.hideTimer > 0) c.hideTimer--;
        if (c.hideTimer <= 0 && dist > CRAB_FLEE_DIST) {
          c.state = 'peeking'; c.gx = c.bx; c.gy = c.by; c.tx = c.bx; c.ty = c.by; c.peekTimer = 180;
        }
      } else if (c.state === 'peeking') {
        if (dist <= CRAB_FLEE_DIST) { c.state = 'flee'; c.tx = c.bx; c.ty = c.by; }
        else if (--c.peekTimer <= 0) { c.state = 'lookout'; c.lookoutTimer = 180; }
      } else if (c.state === 'lookout') {
        if (dist <= CRAB_FLEE_DIST) { c.state = 'flee'; c.tx = c.bx; c.ty = c.by; }
        else if (--c.lookoutTimer <= 0) { c.state = 'wander'; c.wanderTimer = 0; }
      } else if (c.state === 'wander') {
        if (dist <= CRAB_FLEE_DIST) { c.state = 'flee'; c.tx = c.bx; c.ty = c.by; }
        else if (c.wanderTimer > 0) c.wanderTimer--;
        else if (atTarget) { const w = this.crabDrunkStep(c); c.tx = w.tx; c.ty = w.ty; c.wanderTimer = 10 + Math.floor(random() * 20); }
      } else if (c.state === 'flee') {
        c.tx = c.bx; c.ty = c.by;
        if (atTarget) { c.state = 'hidden'; c.hideTimer = 420; c.gx = c.bx; c.gy = c.by; }
      }
    });
  }

  // ═══════════ 休息陪伴白兔（§17.6 updateRestRabbit，不含草海桐） ═══════════
  restWalkable(gx, gy) { return this.tileAt(gx, gy) === 2; }

  setResting(on) {
    if (on && !this.playerResting) this.restStartTime = this.now;
    this.playerResting = on;
  }

  startRabbitFlee() {
    const r = this.restRabbit;
    let best = null, bd = Infinity;
    for (const [gx, gy] of this.grassClusters) {
      const d = Math.abs(gx - r.gx) + Math.abs(gy - r.gy);
      if (d < bd) { bd = d; best = [gx, gy]; }
    }
    r.mode = 'flee'; r.sx = r.gx; r.sy = r.gy; r.tx = best[0]; r.ty = best[1];
    const ddx = r.tx - r.sx, ddy = r.ty - r.sy;
    if (ddx - ddy !== 0) r.facingRight = (ddx - ddy) > 0;
    r.hopState = 'hopping'; r.hopT = 0;
  }

  updateRestRabbit() {
    const p = this.player;
    if (this.playerResting && !this.restRabbit && this.now - this.restStartTime >= (this.rabbitDelayMs ?? 1500)) {
      const cands = [];
      for (let y = p.ty - REST_RABBIT_RANGE; y <= p.ty + REST_RABBIT_RANGE; y++)
        for (let x = p.tx - REST_RABBIT_RANGE; x <= p.tx + REST_RABBIT_RANGE; x++)
          if (this.restWalkable(x, y)) cands.push([x, y]);
      if (cands.length) {
        const t = cands[Math.floor(random() * cands.length)];
        this.restRabbit = { gx: t[0], gy: t[1], sx: t[0], sy: t[1], tx: t[0], ty: t[1], hopState: 'idle', hopT: 0,
          timer: 20 + random() * 40, facingRight: true, frame: 0, mode: 'roam', vanishT: 0 };
      }
    }
    const r = this.restRabbit;
    if (!r) return;
    r.frame++;
    if (!this.playerResting && r.mode === 'roam') this.startRabbitFlee();
    if (r.mode === 'vanish') { r.vanishT += 0.06; if (r.vanishT >= 1) this.restRabbit = null; return; }
    if (r.mode === 'flee') {
      r.hopT += 0.10;
      if (r.hopT >= 1) { r.hopT = 1; r.gx = r.tx; r.gy = r.ty; r.mode = 'vanish'; r.vanishT = 0; r.hopState = 'idle'; }
      else { r.gx = lerp(r.sx, r.tx, r.hopT); r.gy = lerp(r.sy, r.ty, r.hopT); }
      return;
    }
    if (r.hopState === 'idle') {
      if (--r.timer <= 0) {
        const cx = Math.round(r.gx), cy = Math.round(r.gy);
        const opts = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [cx + dx, cy + dy]).filter(([x, y]) =>
          this.restWalkable(x, y) && !(x === p.tx && y === p.ty) && Math.max(Math.abs(x - p.tx), Math.abs(y - p.ty)) <= REST_RABBIT_RANGE + 2);
        if (!opts.length) { r.timer = 40 + random() * 50; return; }
        const [nx, ny] = opts[Math.floor(random() * opts.length)];
        r.sx = r.gx = cx; r.sy = r.gy = cy; r.tx = nx; r.ty = ny;
        const ddx = nx - cx, ddy = ny - cy;
        if (ddx - ddy !== 0) r.facingRight = (ddx - ddy) > 0;
        r.hopState = 'hopping'; r.hopT = 0;
      }
    } else {
      r.hopT += 0.06;
      if (r.hopT >= 1) {
        r.hopT = 1; r.gx = r.sx = r.tx; r.gy = r.sy = r.ty;
        r.hopState = 'idle';
        // 測試台：偶爾停久一點，好觀察 Sit / Lie
        r.timer = this.rabbitPauseMs ? this.rabbitPauseMs / (1000 / 60)
          : random() < 0.3 ? 200 + random() * 200 : 25 + random() * 60;
      } else { r.gx = lerp(r.sx, r.tx, r.hopT); r.gy = lerp(r.sy, r.ty, r.hopT); }
    }
  }

  // ═══════════ 鯊魚（patrol / charge / sink） ═══════════
  isSharkSafe(gx, gy) {
    const t = this.tileAt(gx, gy);
    if (t !== 0 && t !== -1) return false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.tileAt(gx + dx, gy + dy) === 1) return false;
    return gx >= 0 && gy >= 1 && gy < ROWS - 1;
  }

  spawnShark() {
    const gx = 2, gy = rnd(3, ROWS - 4);
    const angle = Math.atan2(ROWS / 2 - gy, COLS / 2 - gx);
    this.shark = { gx, gy, angle, targetAngle: angle, speed: SHARK_NORMAL_SPEED, turnAt: this.now + 2000,
      born: this.now, lastTrail: this.now, phase: 'patrol', sinkStart: 0, sinkGx: 0, sinkGy: 0, chargeTargetGx: 0, chargeTargetGy: 0 };
  }

  playerIntoSea() { this.swimmer = { gx: 5.2, gy: this.shark ? Math.min(ROWS - 2, Math.max(1, this.shark.gy + rnd(-3, 3))) : 8 }; }

  scareShark() { this.sharkScareUntil = this.now + 1500; }

  updateShark() {
    const s = this.shark;
    if (!s) return;
    const now = this.now;
    if (s.phase === 'sink') {
      const t = Math.min((now - s.sinkStart) / SHARK_SINK_MS, 1);
      this.swimmer.gx = lerp(s.chargeTargetGx, s.sinkGx, smoothstep(t));
      this.swimmer.gy = lerp(s.chargeTargetGy, s.sinkGy, smoothstep(t));
      s.gx = this.swimmer.gx; s.gy = this.swimmer.gy;
      if (now - s.sinkStart > SHARK_SINK_MS + 1600) {   // v1.1 這裡是死亡畫面；測試台改成回到巡邏
        this.swimmer = null; s.phase = 'patrol'; s.turnAt = now + 500; s.targetAngle = s.angle + Math.PI;
      }
      return;
    }
    if (s.phase === 'charge') {
      if (!this.swimmer || (this.sharkScareUntil && now < this.sharkScareUntil)) { s.phase = 'patrol'; s.targetAngle = s.angle + Math.PI; s.turnAt = now + 1500; return; }
      const sw = this.swimmer;
      const dx = sw.gx - s.gx, dy = sw.gy - s.gy, dist = Math.hypot(dx, dy);
      s.angle += wrap(Math.atan2(dy, dx) - s.angle) * 0.3;
      s.speed = SHARK_CHARGE_SPEED;
      s.gx += Math.cos(s.angle) * s.speed; s.gy += Math.sin(s.angle) * s.speed;
      if (dist < 0.6) {
        s.phase = 'sink'; s.sinkStart = now; s.sinkGx = s.gx; s.sinkGy = s.gy;
        s.chargeTargetGx = sw.gx; s.chargeTargetGy = sw.gy;
      }
      return;
    }
    // patrol
    if (this.swimmer && Math.hypot(this.swimmer.gx - s.gx, this.swimmer.gy - s.gy) <= SHARK_DETECT_RANGE
      && !(this.sharkScareUntil && now < this.sharkScareUntil)) { s.phase = 'charge'; return; }
    const scared = this.sharkScareUntil && now < this.sharkScareUntil;
    if (now > s.turnAt) { s.targetAngle = s.angle + (random() - 0.5) * Math.PI; s.turnAt = now + 2500 + random() * 4000; }
    let avoid = false;
    for (const st of [3, 5, 7]) {
      const lx = Math.round(s.gx + Math.cos(s.angle) * st * SHARK_NORMAL_SPEED * 60);
      const ly = Math.round(s.gy + Math.sin(s.angle) * st * SHARK_NORMAL_SPEED * 60);
      if (!this.isSharkSafe(lx, ly)) { avoid = true; break; }
    }
    if (avoid) {
      let best = s.angle + Math.PI, bestClear = 0;
      for (const k of [0.4, -0.4, 0.7, -0.7, 1, 0.2, -0.2]) {
        const ca = s.angle + Math.PI * k;
        let clear = 0;
        for (let d = 1; d <= 8; d++) { if (this.isSharkSafe(Math.round(s.gx + Math.cos(ca) * d), Math.round(s.gy + Math.sin(ca) * d))) clear = d; else break; }
        if (clear > bestClear) { bestClear = clear; best = ca; }
      }
      s.targetAngle = best; s.turnAt = now + 800;
    }
    s.angle += wrap(s.targetAngle - s.angle) * (avoid ? 0.15 : 0.03);
    s.speed = scared ? SHARK_NORMAL_SPEED * 2.5 : SHARK_NORMAL_SPEED;
    const nx = s.gx + Math.cos(s.angle) * s.speed, ny = s.gy + Math.sin(s.angle) * s.speed;
    if (this.isSharkSafe(Math.round(nx), Math.round(ny))) { s.gx = nx; s.gy = ny; }
    else s.angle += wrap(Math.atan2(ROWS / 2 - s.gy, 2 - s.gx) - s.angle) * 0.35;
  }
}
