// ═══════════════════════════════════════════════════════════════════════════
// src/scene/dev/verify-mapgen.mjs — 對照 v1.1：同種子是否產生完全相同的地圖
// ───────────────────────────────────────────────────────────────────────────
//   node src/scene/dev/verify-mapgen.mjs [次數=300]
// 直接從 reference/Quantum-Beach_v1.1.html 抽出 § 17 原始碼執行（把 Math.random 取種子
// 換成固定種子），與 src/scene/mapgen.js 逐格比對：第一張地圖、四個出口方向的接續地圖、
// 每格色偏（tileNoise）與沙地鄰近色偏。任何不同都會印出並以 exit code 1 結束。
// ═══════════════════════════════════════════════════════════════════════════
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  generateMap, extractEdge, tileColorOffsets, sandProximityOffsets, EXIT_SIDES, seedFromString, parseSeed,
} from '../mapgen.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const candidates = ['reference/Quantum-Beach_v1.1.html', 'index.html'].map((p) => resolve(root, p));
const refPath = candidates.find((p) => existsSync(p) && readFileSync(p, 'utf8').includes('function generateMapWithBorder'));
if (!refPath) { console.error('找不到 v1.1 原始碼（reference/Quantum-Beach_v1.1.html）'); process.exit(2); }
const html = readFileSync(refPath, 'utf8');

function slice(startMarker, endMarker) {
  const a = html.indexOf(startMarker);
  const b = html.indexOf(endMarker, a);
  if (a < 0 || b < 0) throw new Error(`v1.1 原始碼找不到區段：${startMarker}`);
  return html.slice(a, b);
}

// § 17 全部函式（到 OPPOSITE 為止）
let sec17 = slice('function seedFromString(str)', '// ████████████████████████████████████████████████████████████\n// § 17.5');
const seedLine = 'const rndSeed = (Math.random() * 0xFFFFFFFF) | 0;';
if (!sec17.includes(seedLine)) throw new Error('v1.1 generateMapWithBorder 的種子寫法改變了，請更新本腳本');
sec17 = sec17.replace(seedLine, 'const rndSeed = __SEED | 0;');

// § 20 色偏（__tileColorOffset、沙地鄰近色偏）
const sec20 = slice('let __tcoNoiseRef = null', '// R51：_offsetHex 結果快取');

const factory = new Function(`
  const ROWS = 18, COLS = 20;
  let MAP = [], cachedMapSeedNum = 0, tileNoise = null, __SEED = 0;
  ${sec17}
  ${sec20}
  return {
    gen(seed, exitSide, edge) { __SEED = seed; MAP = generateMapWithBorder(exitSide, edge); return MAP; },
    tco(gx, gy) { return __tileColorOffset(gx, gy); },
    prox(gx, gy) { return __sandProximityOffset(gx, gy); },
    seedFromString,
    extractEdge,
    get seedNum() { return cachedMapSeedNum; },
  };
`);
const v1 = factory();

const N = Number(process.argv[2]) || 300;
let fails = 0;
const fail = (msg) => { if (fails++ < 20) console.error('✗ ' + msg); };
const sameMap = (a, b) => a.length === b.length && a.every((row, y) => row.length === b[y].length && row.every((t, x) => t === b[y][x]));

let rngState = 0x2545F491;
const nextSeed = () => { rngState = (Math.imul(rngState ^ (rngState >>> 15), 0x2c1b3c6d) + 0x9E3779B9) | 0; return rngState >>> 0; };

for (let i = 0; i < N; i++) {
  const seed = i < 4 ? [0, 1, 0xFFFFFFFF, 0x80000000][i] : nextSeed();

  // 第一張地圖
  const ref = v1.gen(seed | 0, null, null);
  if (v1.seedNum !== seed) fail(`seed ${seed}: v1.1 cachedMapSeedNum=${v1.seedNum}`);
  const mine = generateMap({ seed });
  if (!sameMap(ref, mine.map)) fail(`seed ${seed}: 第一張地圖不同`);

  // 色偏
  const tco = tileColorOffsets(seed);
  const prox = sandProximityOffsets(mine.map);
  for (let gy = 0; gy < 18; gy++) for (let gx = 0; gx < 20; gx++) {
    const a = v1.tco(gx, gy), b = tco[gy * 20 + gx];
    if (Math.abs(a - b) > 1e-4) { fail(`seed ${seed}: tileColorOffset(${gx},${gy}) ${a} ≠ ${b}`); break; }
    const pa = mine.map[gy][gx] === 1 ? v1.prox(gx, gy) : 0;
    if (pa !== prox[gy * 20 + gx]) { fail(`seed ${seed}: sandProximity(${gx},${gy}) ${pa} ≠ ${prox[gy * 20 + gx]}`); break; }
  }

  // 四個出口方向接續
  for (const side of EXIT_SIDES) {
    const nextSeedNum = (seed * 2654435761 + 12345) >>> 0;
    const edgeRef = v1.extractEdge(ref, side);
    const edgeMine = extractEdge(mine.map, side);
    if (edgeRef.join() !== edgeMine.join()) fail(`seed ${seed}: extractEdge(${side}) 不同`);
    const nRef = v1.gen(nextSeedNum | 0, side, edgeRef);
    const nMine = generateMap({ seed: nextSeedNum, exitSide: side, borderEdge: edgeMine });
    if (!sameMap(nRef, nMine.map)) fail(`seed ${seed} → ${nextSeedNum} (${side}): 接續地圖不同`);
  }
}

// seedFromString / parseSeed
for (const s of ['', 'beach', '量子沙灘', 'Quantum-Beach v1.1']) {
  if (v1.seedFromString(s) !== seedFromString(s)) fail(`seedFromString("${s}") 不同`);
}
if (parseSeed('123') !== 123 || parseSeed(-1) !== 0xFFFFFFFF || parseSeed('0x10') !== 16) fail('parseSeed 數字解析錯誤');

if (fails) { console.error(`\n${fails} 項不同（共 ${N} 個種子 × 5 張地圖）`); process.exit(1); }
console.log(`✓ mapgen 與 v1.1 完全相同：${N} 個種子 × (第一張 + 4 個方向接續)，含 tileColorOffset / sandProximity`);
console.log(`  參考檔：${refPath.replace(root + '/', '')}`);
