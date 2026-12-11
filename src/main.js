// ═══════════════════════════════════════════════════════════════════════════
// src/main.js — 主遊戲入口（index.html 載入）
// 目前只顯示引擎 demo（與 test/engine.html 相同）。整合階段（M9 邏輯 + 各 View）
// 會把這裡換成：建立 world/logic → 建立所有 View → 每幀 logic.update → view.sync。
// ═══════════════════════════════════════════════════════════════════════════
import { createHarness } from './core/harness.js';
import { setupEngineDemo } from './render/demo.js';

createHarness({
  title: 'Quantum-Beach 3D · 引擎 demo',
  zoom: 2.0,
  setup(ctx) { setupEngineDemo(ctx); },
});
