// M7a 骨架動物 測試台：
//   模式「狀態機模擬」：test/animals-rigged-sim.js（v1.1 邏輯移植）產生與 v1.1 相同欄位的 state，餵給 createRiggedAnimalsView。
//   模式「動作展示」：每種動物固定在場上，GUI 按鈕逐一播放每個動作（playAction override），可轉盤檢視。
// 另外提供晝夜、描邊、水面透明度、鏡頭跟隨；window.bench 供自動化截圖使用。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'three/addons/libs/lil-gui.module.min.js';
import { createRiggedAnimalsView, setOutline, SHARK_CONFIG } from '../src/animals/rigged/index.js';
import { toonGradient } from '../src/animals/rigged/common.js';
import { AnimalSim, COLS, ROWS, tileAt, groundHeight } from './animals-rigged-sim.js';

// ── renderer / scene ───────────────────────────────────────
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 0.05, 300);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.autoRotateSpeed = 1.5;
controls.maxPolarAngle = Math.PI * 0.49;

const OX = COLS / 2, OZ = ROWS / 2;
/** v1.1 格座標 → 世界：x = gx、z = gy（鏡頭從 +x+z 方向看，與 v1.1 等角螢幕同向）。 */
const gridToWorld = (gx, gy, out = new THREE.Vector3()) => out.set(gx - OX, 0, gy - OZ);

const hemi = new THREE.HemisphereLight(0xffffff, 0xcdb894, 1.4);
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(-4, 10, 7);
scene.add(hemi, sun);

// ── 地形（模擬 v1.1 海灘：深海、淺海、沙、草） ─────────────────
const gradientMap = toonGradient();
const SKY = { day: new THREE.Color('#9ccfe4'), night: new THREE.Color('#16203a') };
const terrain = buildTerrain();
const { water, floor } = buildSea();
const tufts = buildTufts([[22, 4], [23, 14], [20, 9]]);
scene.add(terrain, water, floor, tufts);

function buildTerrain() {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshToonMaterial({ gradientMap });
  const mesh = new THREE.InstancedMesh(geo, mat, COLS * ROWS);
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  let i = 0;
  for (let gy = 0; gy < ROWS; gy++) {
    for (let gx = 0; gx < COLS; gx++) {
      const t = tileAt(gx, gy);
      const odd = (gx + gy) % 2 ? 1 : 0.955;
      let top, bottom = -0.6;
      if (t === -1) { top = -1.8; bottom = -2.4; col.set('#6c9a92'); }
      else if (t === 0) { top = gx === 6 ? -0.95 : -0.4; bottom = -2.4; col.set('#c4b282'); }
      else if (t === 1) { top = 0.06; col.set('#efdca6'); }
      else { top = 0.2; col.set('#8fc45c'); }
      col.multiplyScalar(odd);
      const h = top - bottom;
      m4.makeScale(1, h, 1).setPosition(gx - OX, bottom + h / 2, gy - OZ);
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, col);
      i++;
    }
  }
  mesh.name = 'BenchTerrain';
  return mesh;
}

function buildSea() {
  const x0 = -12.5, x1 = 7.5, z0 = -6.5, z1 = ROWS + 5.5;
  const w = x1 - x0, d = z1 - z0;
  const cx = (x0 + x1) / 2 - OX, cz = (z0 + z1) / 2 - OZ;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({
    color: '#3a9cc4', transparent: true, opacity: 0.88, depthWrite: false,
  }));
  water.position.set(cx, 0, cz);
  water.renderOrder = 2;
  water.name = 'BenchWater';
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshToonMaterial({ color: '#5d8c86', gradientMap }));
  floor.position.set(cx, -1.82, cz);
  const foam = new THREE.Mesh(new THREE.PlaneGeometry(0.22, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false,
  }));
  foam.position.set(x1 - 0.12 - OX - cx, 0.012, 0);   // 子物件：相對 water 的位置
  foam.renderOrder = 3;
  water.add(foam);
  return { water, floor };
}

function buildTufts(clusters) {
  const g = new THREE.Group();
  const geo = new THREE.ConeGeometry(0.06, 0.34, 5);
  const mat = new THREE.MeshToonMaterial({ color: '#4f8f33', gradientMap });
  for (const [gx, gy] of clusters) {
    for (let k = 0; k < 9; k++) {
      const m = new THREE.Mesh(geo, mat);
      const a = k * 2.4, r = 0.12 + (k % 3) * 0.13;
      m.position.set(gx - OX + Math.cos(a) * r, 0.2 + 0.15, gy - OZ + Math.sin(a) * r);
      m.rotation.z = Math.cos(a) * 0.25;
      m.scale.y = 0.8 + (k % 4) * 0.15;
      g.add(m);
    }
  }
  g.name = 'BenchGrassTufts';
  return g;
}

// ── 玩家替身（角色屬其他部件；這裡只用膠囊示意位置） ─────────────
function makeDummy(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.3, 4, 10), new THREE.MeshToonMaterial({ color, gradientMap }));
  body.position.y = 0.26;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), new THREE.MeshToonMaterial({ color: '#f1c9a5', gradientMap }));
  head.position.y = 0.55;
  g.add(body, head);
  return g;
}
const playerDummy = makeDummy('#d9684a');
const swimmerDummy = makeDummy('#d9684a');
scene.add(playerDummy, swimmerDummy);

// ── 動物 ───────────────────────────────────────────────────
const animals = createRiggedAnimalsView({ scene, gridToWorld, groundHeight, waterLevel: 0 });
const sim = new AnimalSim();
sim.setResting(true);

/** 展示模式的固定 state（欄位與 v1.1 相同；物件身分固定，避免 View 重建）。 */
const SHOW_POS = { seagull: [10.6, 8.2], crab: [12.0, 8.4], rabbit: [13.4, 8.2], shark: [3.4, 8.6] };
const show = {
  seagull: { gx: SHOW_POS.seagull[0], gy: SHOW_POS.seagull[1], altitude: 0, state: 'perching', flightAngle: Math.PI * 0.75, landFacingRight: false, wingPhase: 0, feathers: [] },
  crabs: [{ bx: SHOW_POS.crab[0], by: SHOW_POS.crab[1], gx: SHOW_POS.crab[0], gy: SHOW_POS.crab[1], tx: SHOW_POS.crab[0], ty: SHOW_POS.crab[1], state: 'wander', dir: 0, frame: 0, legPhase: 0, hideTimer: 0, wanderTimer: 0 }],
  crabTrails: {},
  crabFootprintFrame: 0,
  restRabbit: { gx: SHOW_POS.rabbit[0], gy: SHOW_POS.rabbit[1], sx: SHOW_POS.rabbit[0], sy: SHOW_POS.rabbit[1], tx: SHOW_POS.rabbit[0] - 1, ty: SHOW_POS.rabbit[1] + 1, hopState: 'idle', hopT: 0, timer: 0, facingRight: false, frame: 0, mode: 'roam', vanishT: 0 },
  shark: { gx: SHOW_POS.shark[0], gy: SHOW_POS.shark[1], angle: Math.PI / 2, targetAngle: Math.PI / 2, speed: 0.012, phase: 'patrol', born: 0 },
};
const AIR_ACTIONS = new Set(['Fly_Flap', 'Fly_Glide', 'Dive', 'Carry', 'TakeOff']);

const params = {
  mode: 'sim', speed: 1, paused: false, director: true, frozen: false,
  night: 0, turntable: false, outline: true, waterOpacity: 0.88, follow: 'none',
  focus: 'seagull', cannibal: false, sharkLift: false, autoHunt: false,
};
const showOverride = { seagull: null, crabs: null, rabbit: null, shark: null };
const SWIM_DEPTH = SHARK_CONFIG.swimDepth;

function currentState() {
  if (params.mode === 'show') return show;
  return sim.state;
}

// ── 自動劇本（模擬模式）：輪流讓每種動物走過完整狀態機 ─────────────
const director = { nextGull: 1500, gullCount: 0, restToggleAt: 40000, swimAt: 14000, killAt: 26000 };
function directorStep() {
  const now = sim.now;
  if (!sim.shark) sim.spawnShark();
  if (!sim.seagull && now > director.nextGull) {
    director.gullCount++;
    sim.spawnSeagull({ fishing: director.gullCount % 3 === 0 });
    if (director.gullCount % 3 === 2) sim.perchMs = 5000, sim.autoHunt = true;
    else sim.perchMs = 9000, sim.autoHunt = params.autoHunt;
  }
  if (sim.seagull) director.nextGull = now + 2500;
  if (now > director.restToggleAt) {
    sim.setResting(!sim.playerResting);
    director.restToggleAt = now + (sim.playerResting ? 40000 : 9000);
  }
  if (now > director.swimAt && sim.shark && sim.shark.phase === 'patrol' && !sim.swimmer) {
    sim.playerIntoSea();
    director.swimAt = now + 30000;
  }
}

function simStep() {
  if (params.director) directorStep();
  sim.step();
}

// ── 每幀更新 ───────────────────────────────────────────────
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
function updateDummies(state, dt) {
  const inSim = params.mode === 'sim';
  playerDummy.visible = inSim;
  if (inSim) {
    gridToWorld(sim.player.gx, sim.player.gy, playerDummy.position);
    const g = groundHeight(sim.player.gx, sim.player.gy);
    if (sim.playerResting) { playerDummy.rotation.set(0, Math.PI / 4, Math.PI / 2); playerDummy.position.y = g + 0.11; }
    else { playerDummy.rotation.set(0, Math.PI / 4, 0); playerDummy.position.y = g; }
  }
  const sw = inSim ? sim.swimmer : null;
  swimmerDummy.visible = !!sw;
  if (sw) {
    const sh = sim.shark;
    const sock = animals.shark.getSocket();
    if (sh && sh.phase === 'sink' && sock) {
      sock.getWorldPosition(_v);
      sock.getWorldQuaternion(_q);
      swimmerDummy.position.copy(_v).add(new THREE.Vector3(0, -0.3, 0));
      swimmerDummy.rotation.set(0.6, 0, 0.3);
    } else {
      gridToWorld(sw.gx, sw.gy, swimmerDummy.position);
      swimmerDummy.position.y = -0.36 + Math.sin(sim.now * 0.005) * 0.03;
      swimmerDummy.rotation.set(0, 0, 0);
    }
  }
}

function setCannibal(v) {
  show.crabs[0].cannibal = v;
  if (sim.crabs[0]) sim.crabs[0].cannibal = v;
}

function updateFollow(dt) {
  let obj = null;
  const f = params.mode === 'show' ? params.focus : params.follow;
  if (f === 'none') return;
  if (f === 'seagull') obj = animals.seagull.object3d;
  else if (f === 'rabbit') obj = animals.rabbit.object3d;
  else if (f === 'shark') obj = animals.shark.object3d;
  else if (f === 'crab') { const ins = animals.crabs.instances(); obj = ins[0] && ins[0].root; }
  if (!obj || !obj.visible) return;
  obj.getWorldPosition(_v);
  if (f === 'shark') _v.y = Math.max(_v.y, -0.1);
  _v.y += f === 'shark' ? 0.1 : 0.15;
  const k = 1 - Math.exp(-4 * dt);
  const d = _v.sub(controls.target).multiplyScalar(k);
  controls.target.add(d);
  camera.position.add(d);
}

let lastT = performance.now();
let acc = 0;
function tick(dt, { real = true } = {}) {
  const inSim = params.mode === 'sim';
  let viewDt = dt;
  if (inSim) {
    if (params.paused) viewDt = 0;
    else {
      viewDt = dt * params.speed;
      if (real) {
        acc += viewDt;
        let n = 0;
        while (acc >= 1 / 60 && n++ < 600) { acc -= 1 / 60; simStep(); }
      } else simStep();
    }
  } else {
    show.crabFootprintFrame++;
    SHARK_CONFIG.swimDepth = params.sharkLift ? -0.55 : SWIM_DEPTH;
  }
  if (inSim) SHARK_CONFIG.swimDepth = SWIM_DEPTH;
  const state = currentState();
  animals.update(state, viewDt, inSim ? sim.now : undefined);
  updateDummies(state, viewDt);
  updateFollow(dt);
}

function frame() {
  requestAnimationFrame(frame);
  const t = performance.now();
  const dt = Math.min((t - lastT) / 1000, 0.05);
  lastT = t;
  if (!params.frozen) tick(dt);
  controls.update();
  renderer.render(scene, camera);
  hud();
}

// ── HUD：邏輯狀態 → 目前動作 ────────────────────────────────
const hudEl = document.getElementById('hud');
function fmt(n, d = 2) { return n === undefined || n === null ? '-' : Number(n).toFixed(d); }
function hudText() {
  const st = currentState();
  const L = [];
  L.push(`<b>${params.mode === 'sim' ? '狀態機模擬' : '動作展示'}</b>  ${params.mode === 'sim' ? `×${params.speed}  t=${fmt((sim.now - 1000) / 1000, 1)}s  玩家${sim.playerResting ? '休息中' : '走動中（會驚動動物）'}` : `焦點：${params.focus}`}`);
  const sg = st.seagull;
  L.push(`海鷗  ${sg ? `${sg.state.padEnd(20)} alt=${fmt(sg.altitude)}` : '(無)'.padEnd(29)} → ${animals.seagull.currentAction ?? '-'}${showOverride.seagull ? ' [override]' : ''}`);
  const ins = animals.crabs.instances();
  (st.crabs || []).forEach((cs, i) => {
    const it = ins[i];
    L.push(`螃蟹${i} ${(cs.state + (cs.cannibal ? '(食人)' : '')).padEnd(20)} vis=${(it ? it.vis : '-').padEnd(9)} → ${it ? (it.vis === 'hidden' ? '(洞裡)' : it.anim.currentName) : '-'}`);
  });
  const r = st.restRabbit;
  L.push(`兔子  ${r ? `${(r.mode + '/' + r.hopState).padEnd(20)} hopT=${fmt(r.hopT)}` : '(無)'.padEnd(29)} → ${r ? animals.rabbit.currentAction : '-'}`);
  const sh = st.shark;
  L.push(`鯊魚  ${sh ? `${sh.phase.padEnd(20)} v=${fmt(sh.speed, 3)}` : '(無)'.padEnd(29)} → ${sh ? animals.shark.currentAction : '-'}`);
  return L.join('\n');
}
function hud() { hudEl.innerHTML = hudText(); }

// ── 晝夜 ───────────────────────────────────────────────────
const _c = new THREE.Color();
function applyNight(n) {
  params.night = n;
  scene.background = _c.copy(SKY.day).lerp(SKY.night, n).clone();
  hemi.intensity = THREE.MathUtils.lerp(1.4, 0.6, n);
  hemi.color.set('#ffffff').lerp(new THREE.Color('#7f95d6'), n);
  hemi.groundColor.set('#cdb894').lerp(new THREE.Color('#2a2f45'), n);
  sun.intensity = THREE.MathUtils.lerp(2.2, 0.75, n);
  sun.color.set('#fff6e8').lerp(new THREE.Color('#9fb4ff'), n);
  water.material.color.set('#3a9cc4').lerp(new THREE.Color('#1d4a6a'), n);
  animals.setNight(n);
  if (typeof gui !== 'undefined') gui.controllersRecursive().forEach((c) => c.updateDisplay());
}

// ── 鏡頭 ───────────────────────────────────────────────────
const VIEW = { sim: { dist: 24, dir: new THREE.Vector3(1, 1.15, 1) } };
const FOCUS_DIST = { seagull: 3.4, crab: 2.4, rabbit: 2.6, shark: 7.5 };
function frameCamera(target, dist, dir = new THREE.Vector3(1, 0.85, 1)) {
  controls.target.copy(target);
  camera.position.copy(target).addScaledVector(dir.clone().normalize(), dist);
  controls.update();
}
function focusOn(name) {
  params.focus = name;
  const [gx, gy] = SHOW_POS[name];
  const p = gridToWorld(gx, gy);
  p.y = name === 'shark' ? 0 : groundHeight(gx, gy) + 0.18;
  frameCamera(p, FOCUS_DIST[name], name === 'shark' ? new THREE.Vector3(1, 1.0, 1) : undefined);
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
}
function setMode(m) {
  params.mode = m;
  if (m === 'show') focusOn(params.focus);
  else frameCamera(new THREE.Vector3(2.2, 0, 0.2), VIEW.sim.dist, VIEW.sim.dir);
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
  if (m === 'show') { fSim.close(); fShow.open(); } else { fSim.open(); fShow.close(); }
}

// ── 測試台動作 ─────────────────────────────────────────────
const simActions = {
  gullIn() { sim.spawnSeagull(); },
  gullFish() { sim.spawnSeagull({ fishing: true }); },
  gullHunt() { if (!sim.forceHunt()) console.info('[bench] 海鷗需在 perching、且有螃蟹在 wander'); },
  gullScare() { sim.scareSeagull(); },
  gullKill() { sim.killSeagull(); },
  crabsOut() { sim.crabsOut(); },
  crabsScare() { sim.scareCrabs(); },
  crabKill() { sim.killCrab(); },
  restToggle() { sim.setResting(!sim.playerResting); },
  sharkSpawn() { sim.spawnShark(); },
  swim() { if (!sim.shark) sim.spawnShark(); sim.playerIntoSea(); },
  sharkScare() { sim.scareShark(); },
  step() { simStep(); },
};

// ── GUI ────────────────────────────────────────────────────
const gui = new GUI({ title: 'M7a 骨架動物' });
gui.add(params, 'mode', { '狀態機模擬': 'sim', '動作展示': 'show' }).name('模式').onChange(setMode);

const fView = gui.addFolder('畫面');
fView.add(params, 'night', 0, 1, 0.01).name('晝 ↔ 夜').onChange(applyNight);
fView.add(params, 'turntable').name('轉盤（自動旋轉）').onChange((v) => { controls.autoRotate = v; });
fView.add(params, 'outline').name('描邊').onChange((v) => setOutline(scene, { visible: v }));
fView.add(params, 'waterOpacity', 0.15, 1, 0.01).name('水面不透明度').onChange((v) => { water.material.opacity = v; });
fView.add(params, 'follow', { 無: 'none', 海鷗: 'seagull', '螃蟹#0': 'crab', 兔子: 'rabbit', 鯊魚: 'shark' }).name('鏡頭跟隨（模擬）');

const fSim = gui.addFolder('狀態機模擬');
fSim.add(params, 'speed', 0, 4, 0.1).name('速度');
fSim.add(params, 'paused').name('暫停');
fSim.add(simActions, 'step').name('單步（1/60 s）');
fSim.add(params, 'director').name('自動劇本');
fSim.add(params, 'autoHunt').name('海鷗停棲時自動獵蟹').onChange((v) => { sim.autoHunt = v; });
fSim.add(simActions, 'gullIn').name('海鷗：飛入→盤旋→降落');
fSim.add(simActions, 'gullFish').name('海鷗：捕魚');
fSim.add(simActions, 'gullHunt').name('海鷗：俯衝抓螃蟹');
fSim.add(simActions, 'gullScare').name('海鷗：驚飛');
fSim.add(simActions, 'gullKill').name('海鷗：打死');
fSim.add(simActions, 'crabsOut').name('螃蟹：出洞');
fSim.add(simActions, 'crabsScare').name('螃蟹：驚嚇→躲回洞');
fSim.add(simActions, 'crabKill').name('螃蟹：打死一隻');
fSim.add(params, 'cannibal').name('食人蟹（#0／展示）').onChange(setCannibal);
fSim.add(simActions, 'restToggle').name('玩家 休息／起身（兔子出現／逃跑）');
fSim.add(simActions, 'sharkSpawn').name('鯊魚：重生（巡邏）');
fSim.add(simActions, 'swim').name('玩家下水（鯊魚衝刺→拖下水）');
fSim.add(simActions, 'sharkScare').name('鯊魚：驚走');

const fShow = gui.addFolder('動作展示');
fShow.add(params, 'focus', { 海鷗: 'seagull', 螃蟹: 'crab', 兔子: 'rabbit', 鯊魚: 'shark' }).name('焦點').onChange((v) => { if (params.mode === 'show') focusOn(v); });
fShow.add(params, 'sharkLift').name('鯊魚浮上水面（看全身）');
const VIEW_OF = { seagull: 'seagull', crab: 'crabs', rabbit: 'rabbit', shark: 'shark' };
const LABEL = { seagull: '海鷗', crab: '螃蟹', rabbit: '兔子', shark: '鯊魚' };

/** 展示：播放某動物的某動作（切到展示模式、鏡頭對準）。 */
function playShow(animal, action) {
  if (params.mode !== 'show') setMode('show');
  if (params.focus !== animal) focusOn(animal);
  const view = animals[VIEW_OF[animal]];
  showOverride[VIEW_OF[animal]] = action;
  if (animal === 'seagull') {
    show.seagull.altitude = action && AIR_ACTIONS.has(action) ? 0.3 : 0;
    show.seagull.state = action && AIR_ACTIONS.has(action) ? 'circling' : 'perching';
  }
  view.playAction(action);
}

animals.ready.then(() => {
  document.getElementById('loading').remove();
  for (const animal of ['seagull', 'crab', 'rabbit', 'shark']) {
    const view = animals[VIEW_OF[animal]];
    const f = fShow.addFolder(`${LABEL[animal]}（${view.actions.length} 個動作）`);
    const obj = { auto: () => playShow(animal, null) };
    f.add(obj, 'auto').name('↺ 自動（依狀態對應）');
    for (const name of view.actions) {
      obj[name] = () => playShow(animal, name);
      f.add(obj, name).name(name);
    }
    if (animal !== params.focus) f.close();
  }
}).catch((e) => {
  document.getElementById('loading').textContent = '模型載入失敗：' + e.message;
  console.error(e);
});

// ── 啟動 ───────────────────────────────────────────────────
applyNight(0);
setMode('sim');
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
frame();

// ── 自動化介面（Playwright 截圖用） ───────────────────────────
window.bench = {
  THREE, scene, camera, controls, renderer, sim, animals, show, params, gui,
  setMode, focusOn, playShow, applyNight, setCannibal, frameCamera, simActions, director, hudText,
  /** 以固定 1/60 s 推進 sec 秒（模擬＋View），完成後畫一格。 */
  advance(sec) {
    const n = Math.round(sec * 60);
    for (let i = 0; i < n; i++) tick(1 / 60, { real: false });
    controls.update();
    renderer.render(scene, camera);
    hud();
  },
  /** 推進直到 pred() 成立（最多 maxSec 秒），回傳是否成立。 */
  advanceUntil(pred, maxSec = 60) {
    for (let i = 0; i < maxSec * 60; i++) {
      tick(1 / 60, { real: false });
      if (pred()) { controls.update(); renderer.render(scene, camera); hud(); return true; }
    }
    controls.update(); renderer.render(scene, camera); hud();
    return false;
  },
  render() { controls.update(); renderer.render(scene, camera); hud(); },
  /** 鏡頭對準某動物：'seagull' | 'rabbit' | 'shark' | 'crab:<i>'。 */
  snap(kind, dist = 3, dir = [1, 0.85, 1], dy = 0.15) {
    const [k, i] = kind.split(':');
    const obj = k === 'crab' ? (animals.crabs.instances()[+(i || 0)] || {}).root : animals[k].object3d;
    if (!obj) return false;
    const p = obj.getWorldPosition(new THREE.Vector3());
    if (k === 'shark') p.y = Math.max(p.y, -0.2);
    p.y += dy;
    frameCamera(p, dist, new THREE.Vector3(...dir));
    renderer.render(scene, camera);
    hud();
    return true;
  },
};
