// ═══════════════════════════════════════════════════════════════════════════
// src/scene/index.js — M2 場景部件的公開入口
// ═══════════════════════════════════════════════════════════════════════════
export { createSceneView, FLIP_TIMING, FLIP_AXIS } from './sceneView.js';
export { mountSceneTerrain } from './testTerrain.js';
export {
  generateMap, generateNextMap, extractEdge, entryCell, firstMapSpawn, findLandSpawnNear,
  randomSeed, parseSeed, seedFromString, EXIT_SIDES, OPPOSITE, mapStats,
  tileColorOffsets, sandProximityOffsets, appliedColorOffsets,
} from './mapgen.js';
export { SCENE_COLORS, QUANTUM_TOP, V1_COLOR, V1_COLOR_QUANTUM } from './palette.js';
export { HIGHLIGHT_STYLES, HINT_TYPES } from './highlight.js';
export { RAIN_MAX } from './rain.js';
export { WHIRLPOOL_RADIUS } from './whirlpool.js';
export { WAVE_PHASE_PER_MS } from './water.js';
