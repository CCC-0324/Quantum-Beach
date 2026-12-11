// ═══════════════════════════════════════════════════════════════════════════
// src/animals/rigged/bench/bench.js — M7a 測試台邏輯（test/animals-rigged.html 使用）
// ───────────────────────────────────────────────────────────────────────────
// 模式：
//   sim     狀態機模擬：bench/sim.js（v1.1 邏輯移植）產生 v1.1 欄位的 state → createRiggedAnimalsView
//   show    動作展示：四種動物固定在場上，GUI 按鈕逐一播放每個動作（可配合 harness 轉盤）
//   lineup  動作一覽（?lineup=seagull|crab|rabbit|shark）：每個動作一隻並排，附名稱標籤
// URL 參數（截圖用，皆可省略）：
//   ?mode=sim|show  ?scene=<名稱>（見 SCENES：確定性快轉後暫停）  ?lineup=<動物>&pose=0..1
//   ?seed=<n>  ?ff=<秒>（模擬快轉）  ?focus=<動物>（鏡頭／夜晚光圈對準）  ?freeze=1（快轉後暫停）
// 這裡的程式只屬於測試台；正式遊戲只需要 src/animals/rigged/index.js。
// ═══════════════════════════════════════════════════════════════════════════
import { Group, Mesh, CapsuleGeometry, SphereGeometry, Vector3 } from 'three';
import {
  createRiggedAnimalsView, createSeagullView, createCrabsView, createRabbitView, createSharkView,
} from '../index.js';
import { AnimalSim, makeBenchMap, seedSim } from './sim.js';

export { makeBenchMap };
export const BENCH_PLAYER = Object.freeze({ gx: 12, gy: 9 });
const STEP = 1000 / 60;

/** 展示模式的位置（格座標） */
const SHOW_POS = { seagull: [9.6, 8.2], crab: [11.0, 8.6], rabbit: [14.6, 8.2], shark: [2.4, 8.6] };
const LABEL = { seagull: '海鷗', crab: '螃蟹', rabbit: '兔子', shark: '鯊魚' };

/** 確定性情境：seed → 快轉到條件成立（＋after 毫秒）→ 暫停，鏡頭對準 focus */
export const SCENES = {
  overview: { seed: 11, director: true, until: (s) => s.seagull?.state === 'circling' && s.restRabbit && s.crabs.filter((c) => c.state === 'wander').length >= 2, max: 90000, after: 0 },
  'gull-in': { seed: 3, setup: (sim) => sim.spawnSeagull(), until: (s) => s.seagull?.state === 'circling', after: 600, focus: 'seagull' },
  'gull-land': { seed: 3, setup: (sim) => sim.spawnSeagull(), until: (s) => s.seagull?.state === 'landing' && s.seagull.altitude < 0.3, focus: 'seagull' },
  'gull-perch': { seed: 3, setup: (sim) => sim.spawnSeagull(), until: (s) => s.seagull?.state === 'perching', after: 1200, focus: 'seagull' },
  'gull-hunt': {
    seed: 4, setup: (sim) => { sim.crabsOut(); sim.spawnSeagull(); },
    until: (s, sim) => { if (s.seagull?.state === 'perching') sim.forceHunt(); return s.seagull?.state === 'hunting' && s.seagull.altitude < 0.45; },
    focus: 'seagull',
  },
  'gull-carry': {
    seed: 4, setup: (sim) => { sim.crabsOut(); sim.spawnSeagull(); },
    until: (s, sim) => { if (s.seagull?.state === 'perching') sim.forceHunt(); return s.seagull?.state === 'flying_out_with_crab'; },
    after: 500, focus: 'seagull',
  },
  'gull-fish': { seed: 5, setup: (sim) => sim.spawnSeagull({ fishing: true }), until: (s) => s.seagull?.state === 'flying_out_with_fish', after: 300, focus: 'seagull' },
  'gull-dead': {
    seed: 3, setup: (sim) => sim.spawnSeagull(),
    until: (s, sim) => { if (s.seagull?.state === 'circling') { sim.killSeagull(); return true; } return false; }, after: 260, focus: 'seagull',
  },
  'crab-peek': { seed: 6, until: (s) => s.crabs.some((c) => c.state === 'peeking'), after: 250, focus: 'crab' },
  'crab-wander': { seed: 6, setup: (sim) => sim.crabsOut(), until: () => false, max: 9000, focus: 'crab' },
  'crab-flee': { seed: 6, setup: (sim) => sim.crabsOut(), until: (s, sim, t) => { if (t > 6000) sim.scareCrabs(); return t > 6250; }, focus: 'crab' },
  'crab-dead': { seed: 6, setup: (sim) => sim.crabsOut(), until: (s, sim, t) => { if (t > 6000 && !sim._benchKilled) { sim.killCrab(); sim._benchKilled = true; } return t > 6700; }, focus: 'crab' },
  cannibal: { seed: 6, setup: (sim) => { sim.crabsOut(); sim.crabs[0].cannibal = true; }, until: () => false, max: 7000, focus: 'crab' },
  rabbit: { seed: 8, setup: (sim) => sim.setResting(true), until: (s) => s.restRabbit?.hopState === 'hopping' && s.restRabbit.hopT > 0.45, focus: 'rabbit' },
  'rabbit-flee': {
    seed: 8, setup: (sim) => sim.setResting(true),
    until: (s, sim, t) => { if (s.restRabbit && t > 3000 && sim.playerResting) sim.setResting(false); return s.restRabbit?.mode === 'flee' && s.restRabbit.hopT > 0.4; },
    focus: 'rabbit',
  },
  'rabbit-lie': { seed: 8, setup: (sim) => { sim.setResting(true); sim.rabbitPauseMs = 999999; }, until: (s) => !!s.restRabbit, after: 6000, focus: 'rabbit' },
  'shark-patrol': { seed: 9, setup: (sim) => sim.spawnShark(), until: () => false, max: 2500, focus: 'shark' },
  'shark-charge': { seed: 9, setup: (sim) => { sim.spawnShark(); sim.playerIntoSea(); }, until: (s) => s.shark?.phase === 'charge', after: 700, focus: 'shark' },
  'shark-sink': { seed: 9, setup: (sim) => { sim.spawnShark(); sim.playerIntoSea(); }, until: (s) => s.shark?.phase === 'sink', after: 380, focus: 'shark' },
};

/**
 * @param {any} ctx harness ctx
 * @param {URLSearchParams} params
 */
export async function setupRiggedBench(ctx, params) {
  const mats = ctx.materials;
  const helpers = new Group();
  helpers.name = 'M7aBenchHelpers';
  ctx.stage.add(helpers);

  const animals = createRiggedAnimalsView(ctx);
  const sim = new AnimalSim({ tileAt: (gx, gy) => ctx.world.tileAt(gx, gy), nowMs: ctx.time.nowMs });

  // ── 展示模式的固定 state（欄位與 v1.1 相同；物件身分固定，View 不會重建） ──
  const P = SHOW_POS;
  const show = {
    seagull: { gx: P.seagull[0], gy: P.seagull[1], altitude: 0, state: 'perching', flightAngle: Math.PI * 0.75, landFacingRight: false, feathers: [] },
    crabs: [{ bx: P.crab[0] + 0.3, by: P.crab[1] - 0.4, gx: P.crab[0], gy: P.crab[1], tx: P.crab[0], ty: P.crab[1], state: 'wander' }],
    crabTrails: {},
    crabFootprintFrame: 0,
    restRabbit: { gx: P.rabbit[0], gy: P.rabbit[1], sx: P.rabbit[0], sy: P.rabbit[1], tx: P.rabbit[0] - 1, ty: P.rabbit[1] + 1, hopState: 'idle', hopT: 0, mode: 'roam', vanishT: 0 },
    shark: { gx: P.shark[0], gy: P.shark[1], angle: Math.PI / 2, speed: 0.012, phase: 'patrol', born: 0 },
  };

  const bench = {
    ctx, sim, animals, show, helpers,
    mode: params.get('mode') === 'show' ? 'show' : 'sim',
    director: params.get('director') !== '0',
    autoHunt: false,
    follow: params.get('focus') || 'player',
    cannibal: false,
    sharkLift: 0,
    lineup: null,
    acc: 0,
    dir: { nextGull: 1500, gullCount: 0, restToggleAt: 40000, swimAt: 14000 },
  };
  sim.setResting(true);
  sim.restStartTime = sim.now - 2000;

  ctx.addView(animals, () => bench.state(), 'M7a_RiggedAnimals');
  await animals.ready;

  // ── 下水的玩家替身（角色屬其他部件；這裡只用膠囊示意） ──
  const dummyMat = mats.toon({ color: '#d9684a', name: 'm7aBenchDummy' });
  const skinMat = mats.toon({ color: '#f1c9a5', name: 'm7aBenchDummySkin' });
  const capsule = new CapsuleGeometry(0.11, 0.3, 4, 10);
  const headGeo = new SphereGeometry(0.1, 16, 12);
  const swimmer = new Group();
  const sb = new Mesh(capsule, dummyMat); sb.position.y = 0.26;
  const sh = new Mesh(headGeo, skinMat); sh.position.y = 0.55;
  swimmer.add(sb, sh);
  swimmer.visible = false;
  helpers.add(swimmer);

  bench.state = () => (bench.mode === 'show' ? show : sim.state);

  // ── 自動劇本（模擬模式）：輪流讓各種情況出現 ──
  function directorStep() {
    const d = bench.dir;
    const t = sim.now - sim.t0;
    if (!sim.shark) sim.spawnShark();
    if (!sim.seagull && t > d.nextGull) {
      d.gullCount++;
      sim.spawnSeagull({ fishing: d.gullCount % 3 === 0 });
      sim.perchMs = d.gullCount % 3 === 2 ? 5000 : 9000;
      sim.autoHunt = d.gullCount % 3 === 2 || bench.autoHunt;
    }
    if (sim.seagull) d.nextGull = t + 2500;
    if (t > d.restToggleAt) {
      sim.setResting(!sim.playerResting);
      d.restToggleAt = t + (sim.playerResting ? 40000 : 9000);
    }
    if (t > d.swimAt && sim.shark && sim.shark.phase === 'patrol' && !sim.swimmer) {
      sim.playerIntoSea();
      d.swimAt = t + 30000;
    }
  }
  sim.t0 = sim.now;

  function simStep(nowMs) {
    if (bench.director) directorStep();
    sim.step();
    sim.now = nowMs;
  }

  // ── 每幀（harness update，在 View sync 之前） ──
  const followVec = new Vector3();
  const _v = new Vector3();
  bench.update = (dtMs, nowMs) => {
    if (bench.mode === 'sim' && !bench.lineup) {
      // 玩家位置與 harness 假玩家同步（點擊地形可移動；未休息時會驚動動物）
      sim.player.gx = sim.player.tx = ctx.player.gx;
      sim.player.gy = sim.player.ty = ctx.player.gy;
      bench.acc += dtMs;
      let n = 0;
      while (bench.acc >= STEP && n++ < 30) { bench.acc -= STEP; simStep(nowMs); }
      if (n >= 30) bench.acc = 0;
    } else if (bench.mode === 'show') {
      show.crabFootprintFrame++;
    }
    animals.shark.lift = bench.mode === 'show' ? bench.sharkLift : 0;
    updateSwimmer();
    updateFollow();
    hud.update();
  };

  function updateSwimmer() {
    const sw = bench.mode === 'sim' ? sim.swimmer : null;
    swimmer.visible = !!sw;
    if (!sw) return;
    const s = sim.shark;
    const sock = animals.shark.getSocket();
    if (s && s.phase === 'sink' && sock) {
      sock.getWorldPosition(_v);
      helpers.worldToLocal(_v);
      swimmer.position.copy(_v).add(new Vector3(0, -0.3, 0));
      swimmer.rotation.set(0.6, 0, 0.3);
    } else {
      ctx.world.gridToWorld(sw.gx, sw.gy, swimmer.position);
      swimmer.position.y = 0.22 - 0.36 + Math.sin(sim.now * 0.005) * 0.03;
      swimmer.rotation.set(0, 0, 0);
    }
  }

  /** 動物的 world 位置（找不到回傳 null） */
  function animalPos(kind, out) {
    let obj = null;
    if (kind === 'seagull') obj = animals.seagull.object3d.getObjectByName('SeagullBody');
    else if (kind === 'rabbit') obj = animals.rabbit.object3d.getObjectByName('RabbitBody');
    else if (kind === 'shark') obj = animals.shark.object3d.getObjectByName('SharkBody');
    else if (kind === 'crab') obj = animals.crabs.object3d.children.find((c) => c.name === 'Crab' && c.visible) || null;
    if (!obj || !obj.visible) return null;
    obj.getWorldPosition(out);
    return out;
  }

  function updateFollow() {
    if (bench.lineup || bench.follow === 'player') return;
    if (!animalPos(bench.follow, _v)) return;
    followVec.lerp(_v, 0.12);
    if (bench.follow === 'shark') followVec.y = Math.max(followVec.y, 0.22);
  }
  bench.setFollow = (kind) => {
    bench.follow = kind;
    if (kind === 'player') ctx.cameraRig.setFollowTarget(ctx.playerWorld);
    else {
      if (animalPos(kind, _v)) followVec.copy(_v);
      ctx.cameraRig.setFollowTarget(followVec);
      if (ctx.cameraRig.targetZoom < 1.6) ctx.cameraRig.targetZoom = 2.2;
    }
  };

  /** 把假玩家（＝夜晚光圈中心、鏡頭跟隨點）移到某動物腳下 */
  /** 假玩家標記（harness 的倒錐）：鏡頭對準動物時隱藏，免得擋住 */
  bench.showMarker = (v) => {
    const c = ctx.gui.controllersRecursive().find((k) => k.property === 'showMarker');
    if (c) c.setValue(v);
  };
  bench.focusOn = (kind) => {
    if (kind === 'player') return;
    const p = animalPos(kind, _v);
    if (!p) return;
    bench.showMarker(false);
    ctx.player.gx = p.x + 9.5;
    ctx.player.gy = p.z + 8.5;
    bench.follow = kind;
    followVec.copy(p);
    if (kind === 'shark') followVec.y = Math.max(followVec.y, 0.22);
    ctx.cameraRig.setFollowTarget(followVec);
    ctx.cameraRig.snap();
  };
  /** 焦點動物在畫面上的位置（0..1，左上為原點；截圖裁切用）；找不到回傳 null */
  bench.focusUV = () => {
    const kind = bench.lineup ? null : bench.follow;
    const p = kind && kind !== 'player' ? animalPos(kind, new Vector3()) : ctx.world.gridToWorld(ctx.player.gx, ctx.player.gy, new Vector3());
    if (!p) return null;
    p.project(ctx.cameraRig.camera);
    return { u: (p.x + 1) / 2, v: (1 - p.y) / 2 };
  };

  // ── 確定性快轉 ──
  /** 以固定 1/60 s 推進（模擬＋View），同時推進 harness 時鐘，讓 nowMs 與 sim.now 一致 */
  bench.advance = (ms) => {
    for (let t = 0; t < ms; t += STEP) {
      ctx.time.nowMs += STEP;
      if (bench.mode === 'sim') simStep(ctx.time.nowMs);
      animals.sync(bench.state(), STEP, ctx.time.nowMs);
    }
  };
  bench.advanceUntil = (pred, maxMs = 60000) => {
    const t0 = ctx.time.nowMs;
    while (ctx.time.nowMs - t0 < maxMs) {
      bench.advance(STEP);
      if (pred(bench.state(), sim, ctx.time.nowMs - t0)) return true;
    }
    return false;
  };
  bench.runScene = (name) => {
    const sc = SCENES[name];
    if (!sc) { console.warn(`[M7a bench] 未知情境 ${name}`); return false; }
    bench.mode = 'sim';
    bench.director = !!sc.director;
    if (sc.setup) sc.setup(sim);
    const ok = bench.advanceUntil(sc.until, sc.max ?? 60000);
    if (sc.until.length && !ok && sc.max === undefined) console.warn(`[M7a bench] 情境 ${name} 條件未達成`);
    if (sc.after) bench.advance(sc.after);
    if (sc.focus) bench.focusOn(sc.focus);
    return ok;
  };

  // ── 動作一覽（每個動作一隻） ──
  bench.buildLineup = async (kind, pose = null) => {
    bench.lineup = { kind, items: [] };
    animals.object3d.visible = false;
    const factory = { seagull: createSeagullView, crab: createCrabsView, rabbit: createRabbitView, shark: createSharkView }[kind];
    const probe = factory(ctx);
    await probe.ready;
    if (kind === 'crab') probe.sync({ crabs: [] }, 0, 0);
    const names = [...probe.actions];
    probe.dispose();
    if (kind === 'crab') names.push('Walk_Side (cannibal)');
    // 排列方向：螢幕水平（鏡頭的右方向投影到地面）；鯊魚沿深海那一欄
    const cam = ctx.cameraRig.camera;
    cam.updateMatrixWorld();
    const right = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0).setY(0).normalize();
    const down = new Vector3(right.z, 0, -right.x);
    if (down.x + down.z < 0) down.negate();
    const cfg = {
      seagull: { center: [10.2, 8.5], gap: 1.25, perRow: 5, rowGap: 2.3 },
      crab: { center: [10.5, 8.5], gap: 1.15, perRow: 4, rowGap: 1.45 },
      rabbit: { center: [15.5, 8.5], gap: 0.95, perRow: 5, rowGap: 1.0 },
      shark: { center: [2.0, 8.5], gap: 2.4, perRow: 2, rowGap: 2.6 },
    }[kind];
    const rows = Math.ceil(names.length / cfg.perRow);
    const items = [];
    for (let i = 0; i < names.length; i++) {
      const r = Math.floor(i / cfg.perRow), c = i % cfg.perRow;
      const inRow = Math.min(cfg.perRow, names.length - r * cfg.perRow);
      const u = (c - (inRow - 1) / 2) * cfg.gap, v = (r - (rows - 1) / 2) * cfg.rowGap;
      let gx = cfg.center[0] + right.x * u + down.x * v, gy = cfg.center[1] + right.z * u + down.z * v;
      if (kind === 'shark') { gx = cfg.center[0] + (c - 0.5) * 1.6; gy = cfg.center[1] + (r - (rows - 1) / 2) * cfg.rowGap * 1.3 + (c - 0.5) * 1.2; }
      const view = factory(ctx);
      ctx.addView(view, null, `lineup_${i}`);
      await view.ready;
      const action = names[i].replace(' (cannibal)', '');
      const st = lineupState(kind, gx, gy, action, names[i].includes('cannibal'));
      const entry = ctx.views[ctx.views.length - 1];
      entry.state = st;
      items.push({ view, name: names[i], action, st, gx, gy });
    }
    // 先 sync 一次讓模型就位，再指定動作
    for (const it of items) it.view.sync(it.st, 0, ctx.time.nowMs);
    for (const it of items) {
      if (pose !== null) it.view.scrubAction(it.action, pose);
      else it.view.playAction(it.action, { fade: 0 });
      it.view.sync(it.st, 0, ctx.time.nowMs);
      if (kind === 'shark') it.view.lift = bench.sharkLift || 0.62;
    }
    bench.lineup.items = items;
    const mid = cfg.center;
    bench.showMarker(false);
    ctx.player.gx = mid[0];
    ctx.player.gy = mid[1];
    ctx.world.gridToWorld(mid[0], mid[1], ctx.playerWorld);
    ctx.cameraRig.snap();
    hud.labels(items, kind);
  };

  function lineupState(kind, gx, gy, action, cannibal) {
    if (kind === 'seagull') {
      const air = ['Fly_Flap', 'Fly_Glide', 'Dive', 'Carry', 'TakeOff'].includes(action);
      return { gx, gy, altitude: air ? 0.22 : 0, state: air ? 'flying_in' : 'perching', flightAngle: Math.PI * 0.75, landFacingRight: false };
    }
    if (kind === 'crab') return { crabs: [{ bx: gx + 0.25, by: gy - 0.25, gx, gy, tx: gx, ty: gy, state: 'lookout', cannibal }], crabFootprintFrame: 0 };
    if (kind === 'rabbit') return { gx, gy, sx: gx, sy: gy, tx: gx - 1, ty: gy + 1, hopState: 'idle', hopT: 0, mode: 'roam' };
    return { gx, gy, angle: Math.PI * 0.5, speed: 0.012, phase: 'patrol', born: 0 };
  }

  // ── HUD（右下角：state → 動作；截圖模式隱藏） ──
  const hud = createHud(ctx, bench);
  bench.hud = hud;

  // ── URL 參數 ──
  const seed = params.get('seed');
  const sceneName = params.get('scene');
  const lineup = params.get('lineup');
  if (seed || sceneName) seedSim(Number(seed ?? SCENES[sceneName]?.seed ?? 1));
  if (lineup) {
    bench.sharkLift = Number(params.get('lift') ?? 0.62);
    await bench.buildLineup(lineup, params.get('pose') !== null ? Number(params.get('pose')) : null);
    if (params.get('freeze') === '1' || ctx.shot) ctx.time.paused = true;
  } else if (sceneName) {
    bench.runScene(sceneName);
    ctx.time.paused = params.get('freeze') !== '0';
  } else if (params.get('ff')) {
    bench.advance(Number(params.get('ff')) * 1000);
    if (params.get('freeze') === '1') ctx.time.paused = true;
  }
  if (params.get('focus') && params.get('focus') !== 'player') {
    if (ctx.time.paused) bench.focusOn(params.get('focus'));
    else bench.setFollow(params.get('focus'));
  }

  bench.dispose = () => {
    hud.dispose();
    capsule.dispose();
    headGeo.dispose();
    helpers.removeFromParent();
  };
  return bench;
}

// ═══════════════════════════════════════════════════════════════════════════
// GUI
// ═══════════════════════════════════════════════════════════════════════════
export function buildRiggedBenchGui(folder, bench) {
  const { sim, animals, ctx } = bench;
  const ui = {
    mode: bench.mode, follow: bench.follow, cannibal: false, sharkLift: false,
  };
  folder.add(ui, 'mode', { '狀態機模擬': 'sim', '動作展示': 'show' }).name('模式').onChange((m) => {
    bench.mode = m;
    if (m === 'show') { ctx.player.gx = 11; ctx.player.gy = 8; ctx.time.paused = false; }
  });
  folder.add(ui, 'follow', { 假玩家: 'player', 海鷗: 'seagull', 螃蟹: 'crab', 兔子: 'rabbit', 鯊魚: 'shark' })
    .name('鏡頭跟隨').onChange((v) => bench.setFollow(v));

  const fSim = folder.addFolder('狀態機模擬（v1.1 邏輯）');
  const A = {
    gullIn: () => sim.spawnSeagull(),
    gullFish: () => sim.spawnSeagull({ fishing: true }),
    gullHunt: () => { if (!sim.forceHunt()) console.info('[M7a bench] 海鷗需在 perching、且有螃蟹在 wander'); },
    gullScare: () => sim.scareSeagull(),
    gullKill: () => sim.killSeagull(),
    crabsOut: () => sim.crabsOut(),
    crabsScare: () => sim.scareCrabs(),
    crabKill: () => sim.killCrab(),
    restToggle: () => sim.setResting(!sim.playerResting),
    sharkSpawn: () => sim.spawnShark(),
    swim: () => { if (!sim.shark) sim.spawnShark(); sim.playerIntoSea(); },
    sharkScare: () => sim.scareShark(),
    resume: () => { ctx.time.paused = false; },
  };
  fSim.add(bench, 'director').name('自動劇本');
  fSim.add(bench, 'autoHunt').name('海鷗停棲時自動獵蟹').onChange((v) => { sim.autoHunt = v; });
  fSim.add(A, 'resume').name('▶ 繼續（情境快轉後會暫停）');
  fSim.add(A, 'gullIn').name('海鷗：飛入→盤旋→降落');
  fSim.add(A, 'gullFish').name('海鷗：捕魚');
  fSim.add(A, 'gullHunt').name('海鷗：俯衝抓螃蟹');
  fSim.add(A, 'gullScare').name('海鷗：驚飛');
  fSim.add(A, 'gullKill').name('海鷗：打死');
  fSim.add(A, 'crabsOut').name('螃蟹：出洞');
  fSim.add(A, 'crabsScare').name('螃蟹：驚嚇→躲回洞');
  fSim.add(A, 'crabKill').name('螃蟹：打死一隻');
  fSim.add(ui, 'cannibal').name('食人蟹（#0／展示）').onChange((v) => {
    bench.show.crabs[0].cannibal = v;
    if (sim.crabs[0]) sim.crabs[0].cannibal = v;
  });
  fSim.add(A, 'restToggle').name('玩家 休息／起身（兔子出現／逃跑）');
  fSim.add(A, 'sharkSpawn').name('鯊魚：重生（巡邏）');
  fSim.add(A, 'swim').name('玩家下水（鯊魚衝刺→拖下水）');
  fSim.add(A, 'sharkScare').name('鯊魚：驚走');

  const fShow = folder.addFolder('動作展示（每個動作一個按鈕）');
  fShow.add(ui, 'sharkLift').name('鯊魚浮出水面（看全身）').onChange((v) => { bench.sharkLift = v ? 0.62 : 0; });
  const VIEW_OF = { seagull: 'seagull', crab: 'crabs', rabbit: 'rabbit', shark: 'shark' };
  for (const kind of ['seagull', 'crab', 'rabbit', 'shark']) {
    const view = animals[VIEW_OF[kind]];
    const f = fShow.addFolder(`${LABEL[kind]}（${view.actions.length} 個動作）`);
    const play = (name) => {
      bench.mode = 'show';
      ui.mode = 'show';
      ctx.time.paused = false;
      view.playAction(name);
      bench.setFollow(kind);
      ui.follow = kind;
      folder.controllersRecursive().forEach((c) => c.updateDisplay());
    };
    const obj = { auto: () => play(null) };
    f.add(obj, 'auto').name('↺ 自動（依狀態對應）');
    for (const name of view.actions) {
      obj[name] = () => play(name);
      f.add(obj, name).name(name);
    }
    f.close();
  }
  fShow.close();
}

// ═══════════════════════════════════════════════════════════════════════════
// HUD 與動作一覽標籤（DOM）
// ═══════════════════════════════════════════════════════════════════════════
function createHud(ctx, bench) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:12px;bottom:12px;padding:8px 10px;border-radius:8px;background:rgba(20,18,16,.68);'
    + 'color:#f3ead8;font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre;pointer-events:none;z-index:5';
  if (!ctx.shot) document.body.appendChild(el);
  const labelBox = document.createElement('div');
  labelBox.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:4';
  document.body.appendChild(labelBox);
  let labels = [];
  const _p = new Vector3();
  const fmt = (n, d = 2) => (n === undefined || n === null ? '-' : Number(n).toFixed(d));

  function text() {
    const st = bench.state();
    const a = bench.animals;
    const L = [];
    L.push(`${bench.mode === 'sim' ? '狀態機模擬' : '動作展示'}  t=${fmt((bench.sim.now - bench.sim.t0) / 1000, 1)}s  `
      + `${bench.sim.playerResting ? '玩家休息中' : '玩家走動中（會驚動動物）'}`);
    const sg = st.seagull;
    L.push(`海鷗  ${sg ? `${sg.state.padEnd(22)} alt=${fmt(sg.altitude)}` : '(無)'.padEnd(31)} → ${sg ? a.seagull.currentAction : '-'}`);
    const ins = a.crabs.instances();
    (st.crabs || []).forEach((cs, i) => {
      const it = ins[i];
      L.push(`螃蟹${i} ${(cs.state + (cs.cannibal ? '(食人)' : '')).padEnd(22)} ${(it ? it.vis : '-').padEnd(9)} → ${it ? (it.vis === 'hidden' ? '(洞裡)' : it.action) : '-'}`);
    });
    const r = st.restRabbit;
    L.push(`兔子  ${r ? `${(r.mode + '/' + r.hopState).padEnd(22)} hopT=${fmt(r.hopT)}` : '(無)'.padEnd(31)} → ${r ? a.rabbit.currentAction : '-'}`);
    const s = st.shark;
    L.push(`鯊魚  ${s ? `${s.phase.padEnd(22)} v=${fmt(s.speed, 3)}` : '(無)'.padEnd(31)} → ${s ? a.shark.currentAction : '-'}`);
    return L.join('\n');
  }

  let frame = 0;
  return {
    update() {
      if (labels.length) {
        const cam = ctx.cameraRig.camera;
        const r = ctx.renderer.domElement.getBoundingClientRect();
        for (const l of labels) {
          _p.set(l.x, l.y, l.z).project(cam);
          l.el.style.left = `${r.left + ((_p.x + 1) / 2) * r.width}px`;
          l.el.style.top = `${r.top + ((1 - _p.y) / 2) * r.height}px`;
        }
      }
      if (!ctx.shot && !bench.lineup && (frame++ % 6 === 0)) el.textContent = text();
      el.style.display = bench.lineup ? 'none' : '';
    },
    labels(items, kind) {
      labelBox.textContent = '';
      labels = items.map((it) => {
        const d = document.createElement('div');
        d.textContent = it.name;
        d.style.cssText = 'position:absolute;transform:translate(-50%,0);padding:1px 7px;border-radius:9px;'
          + 'background:rgba(20,18,16,.62);color:#f3ead8;font:600 12px/1.5 system-ui,sans-serif;white-space:nowrap';
        labelBox.appendChild(d);
        const w = ctx.world.gridToWorld(it.gx, it.gy, new Vector3());
        const dy = { seagull: -0.12, crab: -0.06, rabbit: -0.08, shark: 0.05 }[kind];
        const dz = { seagull: 0.55, crab: 0.3, rabbit: 0.35, shark: 1.1 }[kind];
        return { el: d, x: w.x + dz * 0.7, y: (kind === 'shark' ? 0.22 : w.y) + dy, z: w.z + dz * 0.7 };
      });
    },
    dispose() { el.remove(); labelBox.remove(); },
  };
}
