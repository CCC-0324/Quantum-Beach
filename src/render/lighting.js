// ═══════════════════════════════════════════════════════════════════════════
// src/render/lighting.js — 太陽（方向光 + 軟陰影）、半球環境光、玩家夜燈
// ───────────────────────────────────────────────────────────────────────────
// ‧ 太陽從「螢幕右上方」照來：地形右側面（+X 面）較亮、左側面（+Z 面）較暗、
//   頂面最亮，與 v1.1 COLOR 表的 top/right/left 明暗關係一致。
// ‧ 陰影解析度與開關由品質分級控制（quality.settings.shadows / shadowMapSize）。
// ‧ 顏色與強度由 daynight.js 依 nightFactor 內插；本檔只建立燈光與提供預設值。
// ‧ 夜晚完全時太陽陰影強度為 0：看不見的物件不能透過影子被看見。
// ═══════════════════════════════════════════════════════════════════════════
import { DirectionalLight, HemisphereLight, PointLight, Object3D, Vector3 } from 'three/webgpu';
import { HALF_COLS, HALF_ROWS } from '../core/units.js';

/** 指向太陽的單位向量（world）。螢幕右上方 + 高仰角。 */
export const SUN_DIRECTION = new Vector3(0.35, 1.0, -0.65).normalize();

/**
 * @param {{ scene: import('three').Scene, quality: any }} opts
 */
export function createLighting({ scene, quality }) {
  const group = new Object3D();
  group.name = 'Lighting';
  scene.add(group);

  // ── 太陽 ──
  const sun = new DirectionalLight(0xfff1dc, 2.4);
  sun.name = 'Sun';
  const sunTarget = new Object3D();
  sunTarget.name = 'SunTarget';
  sun.target = sunTarget;
  group.add(sun, sunTarget);
  const SUN_DIST = 30;
  sun.position.copy(SUN_DIRECTION).multiplyScalar(SUN_DIST);

  // 陰影範圍涵蓋整張地圖（含 5u 高的椰子樹）
  const ext = Math.hypot(HALF_COLS + 1, HALF_ROWS + 1) + 1.5;
  const sc = sun.shadow.camera;
  sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
  sc.near = 1; sc.far = SUN_DIST * 2 + 10;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.045;
  sun.shadow.radius = 3;

  // ── 半球環境光（天空 / 地面反射）──
  const hemi = new HemisphereLight(0xd8ecff, 0xe6d3a8, 1.1);
  hemi.name = 'Hemisphere';
  group.add(hemi);

  // ── 玩家夜燈（暖色小點光源，夜晚才亮）──
  const playerLight = new PointLight(0xffb066, 0, 7.5, 1.2);
  playerLight.name = 'PlayerNightLight';
  playerLight.castShadow = false;
  group.add(playerLight);
  /** 點光源相對玩家腳底的高度 */
  const PLAYER_LIGHT_HEIGHT = 1.3;

  function applyQuality() {
    const s = quality.settings;
    sun.castShadow = !!s.shadows;
    if (s.shadows && sun.shadow.mapSize.x !== s.shadowMapSize) {
      sun.shadow.mapSize.set(s.shadowMapSize, s.shadowMapSize);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
  }
  applyQuality();

  return {
    group,
    sun,
    hemi,
    playerLight,
    sunDirection: SUN_DIRECTION.clone(),
    /** 把太陽的陰影中心移到 center（預設地圖中心） */
    setSunCenter(center) {
      sunTarget.position.copy(center);
      sun.position.copy(center).addScaledVector(SUN_DIRECTION, SUN_DIST);
    },
    /** 夜燈跟隨玩家（傳入玩家腳底 world 座標） */
    setPlayerPosition(v) {
      playerLight.position.set(v.x, v.y + PLAYER_LIGHT_HEIGHT, v.z);
    },
    applyQuality,
    dispose() {
      if (sun.shadow.map) sun.shadow.map.dispose();
      group.removeFromParent();
    },
  };
}
