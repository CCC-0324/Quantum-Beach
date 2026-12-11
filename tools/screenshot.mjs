#!/usr/bin/env node
// ═══════════════════════════════════════════════════════════════════════════
// tools/screenshot.mjs — 用 Playwright（chromium）替任一測試台截圖，兼做 console 錯誤檢查
// ───────────────────────────────────────────────────────────────────────────
//   node tools/screenshot.mjs <頁面> [輸出.png] [選項]
//
//   node tools/screenshot.mjs test/engine.html docs/screens/m1/engine-day.png --time day
//   node tools/screenshot.mjs test/engine.html docs/screens/m1/engine-night.png --time night --zoom 1.6
//   node tools/screenshot.mjs test/engine.html --all-times        # 一次輸出 day/dusk/night
//
// 選項：
//   --time day|dusk|night|0..1   晝夜（預設 day）
//   --all-times                  依序輸出 day、dusk、night（輸出檔名自動加 -day/-dusk/-night）
//   --zoom <n>                   鏡頭縮放（0.8–2.5；不給則用測試台預設）
//   --q low|med|high             品質（預設 high）
//   --size <W>x<H>               視窗大小（預設 1280x720）
//   --dpr <n>                    deviceScaleFactor（預設 1）
//   --params "k=v&k2=v2"         額外 URL 參數（例如 player=9,9&grid=1）
//   --wait <ms>                  __ready 之後再等待的時間（預設 600）
//   --timeout <ms>               等待 __ready 的上限（預設 60000）
//   --webgpu                     走 WebGPU 後端（不加 ?webgl=1；headless 用 SwiftShader 的 WebGPU adapter，
//                                並以 ?offscreen=1 畫到 RenderTarget 後讀回像素存 PNG，只含 3D 畫面）
//   --allow-errors               有 console error 時仍以 0 結束
//
// 行為：
//   ‧ 啟動本機靜態伺服器（專案根目錄），開啟 <頁面>?webgl=1&shot=1&time=..&zoom=..&q=..
//   ‧ 等待頁面設定 window.__ready = true（harness 在 setup 完成並渲染數幀後設定）。
//   ‧ jsDelivr 上 three / lil-gui 的請求若在 node_modules 有相同檔案（npm install 後），
//     改由本機供應（離線、CI、沙箱都能跑）；版本不符時直接走網路。
//   ‧ 印出 console error / warning；有 error 或 pageerror 時以非 0 結束（除非 --allow-errors）。
//   ‧ 輸出預設為 docs/screens/<頁面名>/<頁面名>-<time>.png。
// ═══════════════════════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { startStaticServer, mimeOf } from './lib/static-server.mjs';
import { encodePNG } from './lib/png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const opts = { positional: [], time: 'day', q: 'high', size: '1280x720', dpr: 1, wait: 600, timeout: 60000, params: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case '--time': opts.time = next(); break;
      case '--all-times': opts.allTimes = true; break;
      case '--zoom': opts.zoom = next(); break;
      case '--q': opts.q = next(); break;
      case '--size': opts.size = next(); break;
      case '--dpr': opts.dpr = Number(next()); break;
      case '--params': opts.params = next(); break;
      case '--wait': opts.wait = Number(next()); break;
      case '--timeout': opts.timeout = Number(next()); break;
      case '--webgpu': opts.webgpu = true; break;
      case '--allow-errors': opts.allowErrors = true; break;
      case '-h': case '--help': opts.help = true; break;
      default:
        if (a.startsWith('--')) { console.error(`未知選項 ${a}`); process.exit(2); }
        opts.positional.push(a);
    }
  }
  return opts;
}

async function loadPlaywright() {
  try { return await import('playwright'); } catch { /* fall through */ }
  const require = createRequire(import.meta.url);
  return require('playwright'); // 走 NODE_PATH（全域安裝）
}

/** jsDelivr npm URL → node_modules 檔案（版本必須相符） */
function localCdnFile(url) {
  const m = url.match(/^https:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[^/]+\/)?[^@/]+)@([^/]+)\/(.+)$/);
  if (!m) return null;
  const [, name, version, rest] = m;
  const pkgDir = path.join(ROOT, 'node_modules', name);
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
    if (pkg.version !== version) return null;
  } catch { return null; }
  const file = path.join(pkgDir, rest.split('?')[0]);
  return file.startsWith(pkgDir) && fs.existsSync(file) ? file : null;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || opts.positional.length === 0) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).slice(1, 32).map((l) => l.slice(3)).join('\n'));
    process.exit(opts.help ? 0 : 2);
  }
  const pagePath = opts.positional[0].replace(/^\.?\//, '');
  if (!fs.existsSync(path.join(ROOT, pagePath))) { console.error(`找不到頁面 ${pagePath}`); process.exit(2); }
  const pageName = path.basename(pagePath, path.extname(pagePath));
  const times = opts.allTimes ? ['day', 'dusk', 'night'] : [opts.time];
  const outFor = (t) => {
    const given = opts.positional[1];
    if (given && !opts.allTimes) return path.resolve(ROOT, given);
    if (given) { const ext = path.extname(given) || '.png'; return path.resolve(ROOT, given.slice(0, given.length - path.extname(given).length) + `-${t}${ext}`); }
    return path.join(ROOT, 'docs', 'screens', pageName, `${pageName}-${t}.png`);
  };
  const [W, H] = opts.size.split('x').map(Number);

  const { chromium } = await loadPlaywright();
  const server = await startStaticServer({ root: ROOT });
  const args = opts.webgpu
    ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader',
      '--use-angle=swiftshader', '--ignore-gpu-blocklist']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  const browser = await chromium.launch({ args });
  let failed = false;
  try {
    for (const t of times) {
      const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: opts.dpr });
      const page = await context.newPage();
      const errors = [], warnings = [];
      page.on('console', (msg) => {
        const type = msg.type();
        if (type === 'error') errors.push(msg.text());
        else if (type === 'warning') warnings.push(msg.text());
      });
      page.on('pageerror', (err) => errors.push(`pageerror: ${err.stack || err.message}`));
      await page.route('https://cdn.jsdelivr.net/npm/**', async (route) => {
        const file = localCdnFile(route.request().url());
        if (file) await route.fulfill({ status: 200, contentType: mimeOf(file), body: fs.readFileSync(file) });
        else await route.continue();
      });

      const qs = new URLSearchParams(opts.params);
      if (!opts.webgpu) qs.set('webgl', '1');
      else qs.set('offscreen', '1'); // headless WebGPU 無法呈現到畫布：畫到 RenderTarget 再讀回
      qs.set('shot', '1');
      qs.set('time', t);
      qs.set('q', opts.q);
      if (opts.zoom) qs.set('zoom', opts.zoom);
      const url = `${server.url}${pagePath}?${qs.toString()}`;
      const t0 = Date.now();
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: opts.timeout });
      try {
        await page.waitForFunction(() => window.__ready === true || !!window.__error, null, { timeout: opts.timeout, polling: 100 });
      } catch {
        errors.push(`逾時：${opts.timeout}ms 內沒有等到 window.__ready`);
      }
      const pageError = await page.evaluate(() => window.__error || null);
      if (pageError) errors.push(`window.__error: ${pageError}`);
      await page.waitForTimeout(opts.wait);
      const backend = await page.evaluate(() => window.__harness?.rendererCtl?.backend ?? '?');
      const out = outFor(t);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const canCapture = opts.webgpu && await page.evaluate(() => typeof window.__captureFrame === 'function');
      if (canCapture) {
        const f = await page.evaluate(() => window.__captureFrame());
        const buf = Buffer.from(f.data, 'base64');
        fs.writeFileSync(out, encodePNG(buf, f.width, f.height, { rowBytes: f.rowBytes, flipY: f.flipY, opaque: true }));
      } else {
        if (opts.webgpu) errors.push('頁面沒有 window.__captureFrame（不是 harness 測試台？），改用一般截圖');
        await page.screenshot({ path: out });
      }
      const rel = path.relative(ROOT, out);
      console.log(`✔ ${rel}  [${t}, ${backend}, ${Date.now() - t0}ms]`);
      for (const w of warnings) console.log(`  ⚠ ${w}`);
      for (const e of errors) console.log(`  ✖ ${e}`);
      if (errors.length) failed = true;
      await context.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (failed && !opts.allowErrors) { console.error('有 console error（加 --allow-errors 可忽略）'); process.exit(1); }
}

main().catch((err) => { console.error(err); process.exit(1); });
