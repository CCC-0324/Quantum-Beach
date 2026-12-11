// ████████████████████████████████████████████████████████████
// src/render/lighting.js — 太陽方向光（軟陰影）＋半球環境光＋夜晚玩家小點光源
//   白天的顏色與強度＝原型定案值；黃昏／夜晚由 daynight.js 內插後呼叫 setEnv。
//   太陽方向沿用原型（從鏡頭看是左上方、+Z 側面較亮）；與 v1.1「右側面較亮」不同，見差異表。
// ████████████████████████████████████████████████████████████
import * as THREE from 'three/webgpu';

export const SUN_OFFSET = new THREE.Vector3(-10, 15, 6.5);     // 相對鏡頭目標點
export const SUN_DIR = SUN_OFFSET.clone().normalize();          // 給水面高光等 shader 用
export const DAY_ENV = Object.freeze({
  hemiSky: 0xe6f4ff, hemiGround: 0xb59f7c, hemiIntensity: 1.65,
  sunColor: 0xfff1d8, sunIntensity: 2.05, playerLight: 0,
});

export function createLighting(scene, quality) {
  const hemi = new THREE.HemisphereLight(DAY_ENV.hemiSky, DAY_ENV.hemiGround, DAY_ENV.hemiIntensity);
  const sun = new THREE.DirectionalLight(DAY_ENV.sunColor, DAY_ENV.sunIntensity);
  sun.castShadow = quality.shadows;
  sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
  Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 60 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.025; sun.shadow.radius = quality.shadowRadius;
  // 夜晚玩家身上的暖色小點光源（強度由 daynight 控制，白天為 0）
  const playerLight = new THREE.PointLight(0xffb36b, 0, 4.5, 1.6);
  playerLight.castShadow = false;
  scene.add(hemi, sun, sun.target, playerLight);
  const _c = new THREE.Color();
  return {
    hemi, sun, playerLight,
    /** 每幀：太陽與陰影範圍跟著鏡頭目標；點光源跟著玩家（world 座標） */
    update(target, playerPos) {
      sun.position.copy(target).add(SUN_OFFSET);
      sun.target.position.copy(target);
      if (playerPos) playerLight.position.set(playerPos.x, playerPos.y + 1.1, playerPos.z);
    },
    setEnv(env) {
      hemi.color.copy(_c.set(env.hemiSky)); hemi.groundColor.copy(_c.set(env.hemiGround)); hemi.intensity = env.hemiIntensity;
      sun.color.copy(_c.set(env.sunColor)); sun.intensity = env.sunIntensity;
      playerLight.intensity = env.playerLight;
      playerLight.visible = env.playerLight > 0.001;
    },
    setQuality(q) {
      sun.castShadow = q.shadows; sun.shadow.radius = q.shadowRadius;
      if (sun.shadow.mapSize.x !== q.shadowMapSize) {
        sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
    },
    dispose() { scene.remove(hemi, sun, sun.target, playerLight); sun.shadow.map?.dispose(); },
  };
}
