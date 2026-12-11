#!/usr/bin/env node
// ████████████████████████████████████████████████████████████
// tools/screenshot.mjs — 用 Playwright（chromium）替測試頁截圖
//
//   安裝（一次）：npm install && npx playwright install chromium
//   用法：node tools/screenshot.mjs <頁面> <輸出.png> [--time day|dusk|night] [--zoom 1.0]
//                                   [--size 1280x720] [--q low|med|high] [--webgpu] [--wait 60000]
//   例：  node tools/screenshot.mjs test/engine.html docs/screens/m1/engine-day.png --time day
//         node tools/screenshot.mjs test/engine.html docs/screens/m1/engine-night.png --time night --zoom 1.4
//         node tools/screenshot.mjs index.html docs/screens/m1/game-day.png --time day --seed 12345
//
//   做法：在本機起一個靜態伺服器（網站根目錄＝repo 根目錄），以 ?webgl=1&shot=1 開啟頁面
//   （預設走 WebGL2 + SwiftShader 軟體繪製，沒有 GPU 的機器也能跑；--webgpu 改試 WebGPU），
//   等 window.__ready === true 後再多等 0.5 秒截圖。頁面的 console 錯誤會印出來，有錯誤時結束碼為 1。
//   需要網路：頁面從 jsDelivr 載入 three.js 與 lil-gui。
// ████████████████████████████████████████████████████████████
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = { time: null, zoom: null, size: '1280x720', q: null, webgpu: false, wait: 60000, seed: null };
const pos = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--webgpu') opt.webgpu = true;
  else if (a.startsWith('--')) opt[a.slice(2)] = args[++i];
  else pos.push(a);
}
if (pos.length < 2) {
  console.error('用法：node tools/screenshot.mjs <頁面> <輸出.png> [--time day|dusk|night] [--zoom 1.0] [--size 1280x720] [--q med] [--webgpu]');
  process.exit(2);
}
const [page, out] = pos;
const [W, H] = opt.size.split('x').map(Number);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.join(ROOT, u.endsWith('/') ? u + 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

let chromium;
try { ({ chromium } = await import('playwright')); }
catch { console.error('找不到 playwright：請先執行 npm install && npx playwright install chromium'); server.close(); process.exit(2); }

const launchArgs = opt.webgpu
  ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ args: launchArgs });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const tab = await ctx.newPage();
const errors = [];
tab.on('console', m => { if (m.type() === 'error') errors.push(m.text()); else if (m.type() === 'warning') console.log('[warn]', m.text()); });
tab.on('pageerror', e => errors.push(String(e)));

const q = new URLSearchParams({ shot: '1' });
if (!opt.webgpu) q.set('webgl', '1');
if (opt.time) q.set('time', opt.time);
if (opt.zoom) q.set('zoom', opt.zoom);
if (opt.q) q.set('q', opt.q);
if (opt.seed) q.set('seed', opt.seed);
const url = `http://127.0.0.1:${port}/${page.replace(/^\/+/, '')}?${q}`;
console.log('開啟', url);
let code = 0;
try {
  await tab.goto(url, { waitUntil: 'load' });
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: Number(opt.wait) });
  await tab.waitForTimeout(500);
  const backend = await tab.evaluate(() => (window.__harness && window.__harness.backend) || (window.__qb && window.__qb.backend) || '?');
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  await tab.screenshot({ path: out });
  console.log(`已存 ${out}（${W}×${H}，渲染：${backend}）`);
} catch (e) { console.error('截圖失敗：', e.message); code = 1; }
if (errors.length) { console.error('頁面錯誤：\n  ' + errors.join('\n  ')); code = 1; }
await browser.close(); server.close();
process.exit(code);
