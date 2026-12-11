#!/usr/bin/env node
// 本機開發伺服器：node tools/serve.mjs [port]   → http://127.0.0.1:8080/test/engine.html
// （任何靜態伺服器都可以，例如 python3 -m http.server；三方函式庫由 importmap 從 jsDelivr 載入。）
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStaticServer } from './lib/static-server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2]) || 8080;
const { url } = await startStaticServer({ root, port, host: '0.0.0.0', quiet: false });
console.log(`Serving ${root}\n  ${url.replace('0.0.0.0', '127.0.0.1')}index.html\n  ${url.replace('0.0.0.0', '127.0.0.1')}test/engine.html`);
